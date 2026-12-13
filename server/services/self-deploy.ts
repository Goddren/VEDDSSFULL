// ── Self-deploy endpoint (Dec 11, 2026, Chris's direction; hardened
// Dec 13, 2026 after the #161 endpoint hung on first real use) ─────────
// POST /api/admin/self-deploy lets the server pull the latest main and
// restart itself over HTTPS, so deploys never depend on SSH access again
// (Dec 10–11: egress proxy reset port 22 for days while 443 stayed open).
//
// Why the first version "hung" (Dec 12, deploying #162): the POST returned
// 202 immediately, then the detached script could stall or die silently —
// `git pull` had no GIT_TERMINAL_PROMPT=0 and no timeout (a credential or
// network stall waits forever), the && chain stopped before restart on any
// pull failure, systemd-run launch failures only hit console.error, and
// there was no status readback, so a failed deploy and a slow deploy
// looked identical. This version fixes each mode:
// - GIT_TERMINAL_PROMPT=0 + hard timeouts on pull / npm ci / restart.
// - deploy-status.json in DEPLOY_DIR rewritten at every step; GET
//   /api/admin/self-deploy/status (same token) returns it, with a stale
//   flag when a "running" deploy stops reporting.
// - npm ci --omit=dev only when package.json/package-lock.json changed in
//   the pull; any failure before restart rolls the tree back to the
//   pre-deploy head and does NOT restart — the old version keeps running
//   and the status file says why.
// - systemd-run gets a named unit for journal visibility; if it cannot
//   launch at all (e.g. polkit on a non-root service), we fall back to a
//   detached spawn and record that in the status file instead of failing
//   invisibly.
// - Rate limit survives the restart it causes: a fresh "running" status
//   file also blocks a second deploy, not just the in-memory timestamp.
//
// Security (unchanged):
// - Disabled unless DEPLOY_TOKEN is set in the server .env.
// - Caller must send header `x-deploy-token` matching DEPLOY_TOKEN
//   (constant-time compare). Wrong/missing token → 401, nothing runs.
// - Kill switch: SELF_DEPLOY=off (blocks POST; status stays readable with
//   the token so a stuck deploy can still be inspected).
// - Rate limited to one deploy per 2 minutes.
// - Fixed script — no caller input reaches the shell; dir/service come
//   from server env only, validated to plain path/unit characters.
// - Only ever fast-forwards to origin/main.

import type { Express, Request, Response } from 'express';
import { execFile, spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RATE_LIMIT_MS = 120_000;
export const PULL_TIMEOUT_S = 120;
export const NPM_CI_TIMEOUT_S = 300;
export const RESTART_TIMEOUT_S = 60;
export const STATUS_STALE_MS = 10 * 60_000;

export type DeployState = 'running' | 'restarting' | 'ok' | 'failed' | 'none';

export interface DeployStatus {
  state: DeployState;
  step: string;
  head: string;
  fromHead: string;
  message: string;
  updatedAt: string;
}

let lastDeployAt = 0;

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Gate shared by POST + status. Returns an HTTP error or null to proceed. */
export function selfDeployGate(opts: {
  killSwitchOff: boolean;
  expected: string;
  provided: string;
  /** Kill switch blocks starting a deploy, not reading its status. */
  forStatus?: boolean;
}): { status: number; error: string } | null {
  if (opts.killSwitchOff && !opts.forStatus) {
    return { status: 403, error: 'Self-deploy disabled' };
  }
  if (!opts.expected) {
    return { status: 503, error: 'Self-deploy not configured' };
  }
  if (!opts.provided || !tokenMatches(opts.provided, opts.expected)) {
    return { status: 401, error: 'Invalid deploy token' };
  }
  return null;
}

/**
 * One deploy per RATE_LIMIT_MS. `statusUpdatedAtMs` is the mtime-equivalent
 * from deploy-status.json when it reports a deploy still in flight — that
 * survives the service restart a deploy causes, unlike the in-memory clock.
 */
export function deployRateLimitDecision(
  lastAtMs: number,
  statusUpdatedAtMs: number | null,
  nowMs: number,
): { allowed: boolean; retryAfterMs: number } {
  const last = Math.max(lastAtMs, statusUpdatedAtMs ?? 0);
  const elapsed = nowMs - last;
  if (last > 0 && elapsed < RATE_LIMIT_MS) {
    return { allowed: false, retryAfterMs: RATE_LIMIT_MS - elapsed };
  }
  return { allowed: true, retryAfterMs: 0 };
}

export function parseDeployStatus(raw: string): DeployStatus | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DeployStatus>;
    const states: DeployState[] = ['running', 'restarting', 'ok', 'failed', 'none'];
    if (!states.includes(parsed.state as DeployState)) return null;
    return {
      state: parsed.state as DeployState,
      step: String(parsed.step ?? ''),
      head: String(parsed.head ?? ''),
      fromHead: String(parsed.fromHead ?? ''),
      message: String(parsed.message ?? ''),
      updatedAt: String(parsed.updatedAt ?? ''),
    };
  } catch {
    return null;
  }
}

/** A deploy that claims to be running but stopped reporting is stuck. */
export function withStaleness(
  status: DeployStatus,
  nowMs: number,
): DeployStatus & { stale: boolean } {
  const updatedMs = Date.parse(status.updatedAt);
  const inFlight = status.state === 'running' || status.state === 'restarting';
  const stale = inFlight && Number.isFinite(updatedMs) && nowMs - updatedMs > STATUS_STALE_MS;
  return { ...status, stale };
}

/**
 * The fixed deploy script. dir/service are env-only and regex-validated by
 * the caller before this is built; no caller input is interpolated.
 * Every outcome writes deploy-status.json; restart happens only after a
 * successful pull (and npm ci when dependencies changed). Any earlier
 * failure rolls the tree back to the pre-deploy head and exits without
 * restarting, so the old version keeps running.
 */
export function buildDeployScript(dir: string, service: string): string {
  return [
    `cd ${dir} || exit 1`,
    // One deploy at a time, even across service restarts.
    'exec 9>deploy.lock',
    'if ! flock -n 9; then echo "$(date -u +%FT%TZ) self-deploy refused: another deploy holds the lock" >> deploy.log; exit 1; fi',
    'export GIT_TERMINAL_PROMPT=0',
    'FROM_FULL=$(git rev-parse HEAD 2>/dev/null || echo unknown)',
    'FROM=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)',
    // Fixed strings + hashes + exit codes only — safe to printf as JSON.
    'status() { printf \'{"state":"%s","step":"%s","head":"%s","fromHead":"%s","message":"%s","updatedAt":"%s"}\\n\' "$1" "$2" "$(git rev-parse --short HEAD 2>/dev/null || echo unknown)" "$FROM" "$3" "$(date -u +%FT%TZ)" > deploy-status.json.tmp && mv deploy-status.json.tmp deploy-status.json; }',
    'fail() { echo "$(date -u +%FT%TZ) self-deploy FAILED at $1: $2 — rolling back to $FROM, old version still running" >> deploy.log; git reset --hard "$FROM_FULL" >> deploy.log 2>&1 || true; status failed "$1" "$2 — rolled back, old version still running"; exit 1; }',
    'echo "$(date -u +%FT%TZ) self-deploy start $FROM" >> deploy.log',
    'status running start "deploy started"',
    'git checkout -- . >> deploy.log 2>&1 || true',
    'status running pull "pulling origin/main"',
    `timeout ${PULL_TIMEOUT_S} git pull --ff-only >> deploy.log 2>&1`,
    'RC=$?',
    'echo "$(date -u +%FT%TZ) git pull exit $RC" >> deploy.log',
    '[ "$RC" -eq 0 ] || fail pull "git pull failed (exit $RC)"',
    'HEAD_NOW=$(git rev-parse --short HEAD)',
    // Dependencies only when the pull actually changed them.
    'if git diff --name-only "$FROM_FULL" HEAD | grep -qxE "package\\.json|package-lock\\.json"; then ' +
      'status running npm-ci "dependencies changed, running npm ci"; ' +
      `timeout ${NPM_CI_TIMEOUT_S} npm ci --omit=dev >> deploy.log 2>&1; RC=$?; ` +
      'echo "$(date -u +%FT%TZ) npm ci exit $RC" >> deploy.log; ' +
      '[ "$RC" -eq 0 ] || fail npm-ci "npm ci failed (exit $RC)"; fi',
    `echo "$(date -u +%FT%TZ) now at $HEAD_NOW — restarting ${service}" >> deploy.log`,
    'status restarting restart "pull ok, restarting service"',
    `timeout ${RESTART_TIMEOUT_S} systemctl restart ${service} >> deploy.log 2>&1`,
    'RC=$?',
    'if [ "$RC" -ne 0 ]; then echo "$(date -u +%FT%TZ) systemctl restart exit $RC" >> deploy.log; status failed restart "systemctl restart failed (exit $RC) — check service state"; exit 1; fi',
    'status ok done "deployed and restarted"',
    'echo "$(date -u +%FT%TZ) self-deploy ok $FROM -> $HEAD_NOW" >> deploy.log',
  ].join('\n');
}

function readStatusFile(dir: string): DeployStatus | null {
  try {
    return parseDeployStatus(readFileSync(join(dir, 'deploy-status.json'), 'utf8'));
  } catch {
    return null;
  }
}

function writeStatusFile(dir: string, status: DeployStatus): void {
  try {
    writeFileSync(join(dir, 'deploy-status.json'), JSON.stringify(status) + '\n');
  } catch (err) {
    console.error('[self-deploy] could not write deploy-status.json:', (err as Error).message);
  }
}

export function registerSelfDeploy(app: Express): void {
  const deployDir = () => process.env.DEPLOY_DIR || '/opt/vedd';
  const gate = (req: Request, forStatus = false) =>
    selfDeployGate({
      killSwitchOff: process.env.SELF_DEPLOY === 'off',
      expected: process.env.DEPLOY_TOKEN || '',
      provided: String(req.headers['x-deploy-token'] || ''),
      forStatus,
    });

  app.get('/api/admin/self-deploy/status', (req: Request, res: Response) => {
    const blocked = gate(req, true);
    if (blocked) return res.status(blocked.status).json({ error: blocked.error });
    const status = readStatusFile(deployDir());
    if (!status) {
      return res.json({
        state: 'none', step: '', head: '', fromHead: '',
        message: 'no deploy has reported yet', updatedAt: '', stale: false,
      });
    }
    return res.json(withStaleness(status, Date.now()));
  });

  app.post('/api/admin/self-deploy', (req: Request, res: Response) => {
    const blocked = gate(req);
    if (blocked) return res.status(blocked.status).json({ error: blocked.error });

    const dir = deployDir();
    const service = process.env.DEPLOY_SERVICE || 'vedd-web';
    // Fixed script — no caller input reaches the shell. dir/service come
    // from server env only, validated to plain path/unit characters.
    if (!/^\/[A-Za-z0-9/_.-]+$/.test(dir) || !/^[A-Za-z0-9_.-]+$/.test(service)) {
      return res.status(500).json({ error: 'Deploy misconfigured' });
    }

    const now = Date.now();
    const prior = readStatusFile(dir);
    const priorInFlightMs =
      prior && (prior.state === 'running' || prior.state === 'restarting')
        ? Date.parse(prior.updatedAt)
        : null;
    const decision = deployRateLimitDecision(
      lastDeployAt,
      Number.isFinite(priorInFlightMs) ? priorInFlightMs : null,
      now,
    );
    if (!decision.allowed) {
      return res.status(429).json({
        error: 'Deploy already in progress or just ran — wait 2 minutes',
        retryAfterMs: decision.retryAfterMs,
      });
    }
    lastDeployAt = now;

    const script = buildDeployScript(dir, service);
    const unit = `vedd-self-deploy-${now}`;
    execFile(
      'systemd-run',
      ['--no-block', '--collect', `--unit=${unit}`, '/bin/bash', '-c', script],
      (err) => {
        if (!err) return;
        // Launch failure used to be invisible (console.error only) — that
        // is one way the first deploy "hung". Record it, then fall back
        // to a detached spawn: restart is the script's last step, so the
        // pull cannot be interrupted by the restart it triggers.
        console.error('[self-deploy] systemd-run failed, falling back to detached spawn:', err.message);
        writeStatusFile(dir, {
          state: 'running', step: 'spawn-fallback', head: '', fromHead: '',
          message: `systemd-run unavailable (${err.message}); deploy running detached`,
          updatedAt: new Date().toISOString(),
        });
        try {
          const child = spawn('/bin/bash', ['-c', script], {
            detached: true, stdio: 'ignore',
          });
          child.on('error', (spawnErr) => {
            console.error('[self-deploy] detached spawn failed:', spawnErr.message);
            writeStatusFile(dir, {
              state: 'failed', step: 'spawn', head: '', fromHead: '',
              message: `could not start deploy script: ${spawnErr.message} — old version still running`,
              updatedAt: new Date().toISOString(),
            });
          });
          child.unref();
        } catch (spawnErr) {
          writeStatusFile(dir, {
            state: 'failed', step: 'spawn', head: '', fromHead: '',
            message: `could not start deploy script: ${(spawnErr as Error).message} — old version still running`,
            updatedAt: new Date().toISOString(),
          });
        }
      },
    );
    console.log('[self-deploy] deploy triggered via endpoint');
    return res.status(202).json({
      ok: true,
      message: 'Deploy started — poll GET /api/admin/self-deploy/status with the same token',
      startedAt: new Date(now).toISOString(),
    });
  });
}
