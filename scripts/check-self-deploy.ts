/**
 * Self-deploy endpoint hardening (Dec 13, 2026) — verification.
 * Run: node --import tsx/esm scripts/check-self-deploy.ts
 * Pure logic + source pins only; nothing is deployed, no shell runs.
 * The failure modes under test are the Dec 12 silent stall: pull with no
 * prompt-off/timeout, && chain dying before restart, invisible spawn
 * failure, and no status readback.
 */
import { readFileSync } from 'fs';
import {
  RATE_LIMIT_MS, PULL_TIMEOUT_S, NPM_CI_TIMEOUT_S, RESTART_TIMEOUT_S,
  STATUS_STALE_MS, selfDeployGate, deployRateLimitDecision,
  parseDeployStatus, withStaleness, buildDeployScript,
} from '../server/services/self-deploy';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

// ── Gate: kill switch, configured, token ───────────────────────────────────
ok('kill switch blocks POST', selfDeployGate({ killSwitchOff: true, expected: 't', provided: 't' })?.status === 403);
ok('kill switch still allows status read', selfDeployGate({ killSwitchOff: true, expected: 't', provided: 't', forStatus: true }) === null);
ok('unconfigured → 503', selfDeployGate({ killSwitchOff: false, expected: '', provided: 't' })?.status === 503);
ok('wrong token → 401', selfDeployGate({ killSwitchOff: false, expected: 'secret', provided: 'nope' })?.status === 401);
ok('missing token → 401', selfDeployGate({ killSwitchOff: false, expected: 'secret', provided: '' })?.status === 401);
ok('right token passes', selfDeployGate({ killSwitchOff: false, expected: 'secret', provided: 'secret' }) === null);

// ── Rate limit: 2 min, survives restart via in-flight status ──────────────
const now = Date.UTC(2026, 11, 13);
ok('first deploy allowed', deployRateLimitDecision(0, null, now).allowed);
ok('second within 2 min blocked', !deployRateLimitDecision(now - 30_000, null, now).allowed);
ok('retryAfter counts down', deployRateLimitDecision(now - 30_000, null, now).retryAfterMs === RATE_LIMIT_MS - 30_000);
ok('allowed again after 2 min', deployRateLimitDecision(now - RATE_LIMIT_MS, null, now).allowed);
ok('in-flight status blocks even with reset memory', !deployRateLimitDecision(0, now - 10_000, now).allowed);
ok('old in-flight status does not block forever', deployRateLimitDecision(0, now - RATE_LIMIT_MS - 1, now).allowed);

// ── Status parsing + staleness ─────────────────────────────────────────────
const good = parseDeployStatus('{"state":"ok","step":"done","head":"abc1234","fromHead":"def5678","message":"deployed and restarted","updatedAt":"2026-12-13T07:00:00Z"}');
ok('valid status parses', good?.state === 'ok' && good.head === 'abc1234');
ok('garbage status rejected', parseDeployStatus('not json') === null);
ok('unknown state rejected', parseDeployStatus('{"state":"exploded"}') === null);
const running = { state: 'running' as const, step: 'pull', head: '', fromHead: 'abc', message: '', updatedAt: new Date(now - STATUS_STALE_MS - 1).toISOString() };
ok('stuck running deploy flagged stale', withStaleness(running, now).stale);
ok('fresh running deploy not stale', !withStaleness({ ...running, updatedAt: new Date(now - 5_000).toISOString() }, now).stale);
ok('finished deploy never stale', !withStaleness({ ...running, state: 'ok' as const }, now).stale);

// ── Script: timeouts, prompt-off, status every step, safe failure ─────────
const script = buildDeployScript('/opt/vedd', 'vedd-web');
ok('GIT_TERMINAL_PROMPT=0', script.includes('export GIT_TERMINAL_PROMPT=0'));
ok('pull is ff-only with timeout', script.includes(`timeout ${PULL_TIMEOUT_S} git pull --ff-only`));
ok('pull exit code logged', script.includes('git pull exit $RC'));
ok('npm ci conditional on package change', script.includes('git diff --name-only "$FROM_FULL" HEAD') && script.includes('package\\.json|package-lock\\.json'));
ok('npm ci has timeout + omit dev', script.includes(`timeout ${NPM_CI_TIMEOUT_S} npm ci --omit=dev`));
ok('restart has timeout', script.includes(`timeout ${RESTART_TIMEOUT_S} systemctl restart vedd-web`));
ok('status written at start/pull/restart/done',
  ['status running start', 'status running pull', 'status restarting restart', 'status ok done'].every((s) => script.includes(s)));
ok('status file written atomically', script.includes('deploy-status.json.tmp') && script.includes('mv deploy-status.json.tmp deploy-status.json'));
ok('failure rolls back, no restart', script.includes('git reset --hard "$FROM_FULL"') && script.includes('old version still running'));
ok('one deploy at a time (flock)', script.includes('flock -n 9'));
const pullIdx = script.indexOf('git pull --ff-only');
const failIdx = script.indexOf('fail pull');
const restartIdx = script.indexOf('systemctl restart');
ok('restart only after pull success check', pullIdx < failIdx && failIdx < restartIdx);
ok('npm ci before restart', script.indexOf('npm ci') < restartIdx);

// ── Source pins: endpoint wiring + security kept ───────────────────────────
const src = readFileSync(new URL('../server/services/self-deploy.ts', import.meta.url), 'utf8');
ok('status endpoint registered', src.includes("app.get('/api/admin/self-deploy/status'"));
ok('deploy endpoint registered', src.includes("app.post('/api/admin/self-deploy'"));
ok('constant-time token compare kept', src.includes('timingSafeEqual'));
ok('SELF_DEPLOY kill switch kept', src.includes("process.env.SELF_DEPLOY === 'off'"));
ok('named systemd unit for journal', src.includes('--unit=${unit}'));
ok('spawn failure recorded + detached fallback', src.includes('spawn-fallback') && src.includes('detached: true'));
ok('no caller input in script builder', !/buildDeployScript\([^)]*req/.test(src));

console.log(`check-self-deploy: ${pass}/${pass + fail} passed`);
if (fail > 0) process.exit(1);
