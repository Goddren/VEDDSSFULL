// ── Self-deploy endpoint (Dec 11, 2026, Chris's direction) ─────────────────
// POST /api/admin/self-deploy lets the server pull the latest main and
// restart itself over HTTPS, so deploys never depend on SSH access again
// (Dec 10–11: egress proxy reset port 22 for days while 443 stayed open).
//
// Security:
// - Disabled unless DEPLOY_TOKEN is set in the server .env.
// - Caller must send header `x-deploy-token` matching DEPLOY_TOKEN
//   (constant-time compare). Wrong/missing token → 401, nothing runs.
// - Kill switch: SELF_DEPLOY=off.
// - Rate limited to one deploy per 2 minutes.
// - The deploy itself runs as a transient systemd unit (systemd-run) so
//   restarting vedd-web doesn't kill the deploy mid-flight. It only ever
//   fast-forwards to origin/main — no arbitrary commands, no branch choice.

import type { Express, Request, Response } from 'express';
import { execFile } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';

let lastDeployAt = 0;

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function registerSelfDeploy(app: Express): void {
  app.post('/api/admin/self-deploy', (req: Request, res: Response) => {
    if (process.env.SELF_DEPLOY === 'off') {
      return res.status(403).json({ error: 'Self-deploy disabled' });
    }
    const expected = process.env.DEPLOY_TOKEN || '';
    if (!expected) {
      return res.status(503).json({ error: 'Self-deploy not configured' });
    }
    const provided = String(req.headers['x-deploy-token'] || '');
    if (!provided || !tokenMatches(provided, expected)) {
      return res.status(401).json({ error: 'Invalid deploy token' });
    }
    const now = Date.now();
    if (now - lastDeployAt < 120_000) {
      return res.status(429).json({ error: 'Deploy already in progress or just ran — wait 2 minutes' });
    }
    lastDeployAt = now;

    const dir = process.env.DEPLOY_DIR || '/opt/vedd';
    const service = process.env.DEPLOY_SERVICE || 'vedd-web';
    // Fixed script — no caller input reaches the shell. dir/service come
    // from server env only, validated to plain path/unit characters.
    if (!/^\/[A-Za-z0-9/_.-]+$/.test(dir) || !/^[A-Za-z0-9_.-]+$/.test(service)) {
      return res.status(500).json({ error: 'Deploy misconfigured' });
    }
    const script = [
      `cd ${dir}`,
      `echo "$(date -u +%FT%TZ) self-deploy start $(git rev-parse --short HEAD)" >> deploy.log`,
      'git checkout -- . 2>/dev/null || true',
      'git pull --ff-only >> deploy.log 2>&1',
      `echo "$(date -u +%FT%TZ) now at $(git rev-parse --short HEAD) — restarting ${service}" >> deploy.log`,
      `systemctl restart ${service}`,
    ].join(' && ');

    execFile('systemd-run', ['--no-block', '--collect', '/bin/bash', '-c', script],
      (err) => {
        if (err) console.error('[self-deploy] systemd-run failed:', err.message);
      });
    console.log('[self-deploy] deploy triggered via endpoint');
    return res.status(202).json({ ok: true, message: 'Deploy started — server will pull main and restart' });
  });
}
