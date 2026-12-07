/*
 * حارس «قصّها» على الجهاز: يشغّل الخادم والنفق، ويعيد تشغيل أي منهما إذا سقط،
 * ويكتب الرابط العام في deploy/pc/url.txt. لا يحتاج أي حزمة إضافية.
 *
 * الاستخدام:  node deploy/pc/watchdog.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

const port = String(Number(process.env.PORT) || 8787);
const healthUrl = `http://127.0.0.1:${port}/api/health`;
const cloudflared =
  process.env.CLOUDFLARED_PATH ||
  [
    path.join(root, 'bin', 'cloudflared.exe'),
    path.join(root, 'bin', 'cloudflared'),
  ].find((candidate) => fs.existsSync(candidate)) ||
  'cloudflared';

const logDir = path.join(root, 'data', 'logs');
fs.mkdirSync(logDir, { recursive: true });

const state = path.join(here, 'url.txt');
const withTunnel = process.env.QASSHA_NO_TUNNEL !== '1';

let serverChild = null;
let tunnelChild = null;
let publicUrl = '';

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(logDir, 'watchdog.log'), `${line}\n`);
  } catch {}
}

function openLog(name) {
  const full = path.join(logDir, name);
  const fd = fs.openSync(full, 'a');
  return { fd, full };
}

async function healthy() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

function startServer() {
  if (serverChild && serverChild.exitCode === null) return;
  const out = openLog('server.log');
  log(`تشغيل الخادم على ${port}`);
  serverChild = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: port,
      QASSHA_DATA: path.join(root, 'data'),
    },
    windowsHide: true,
    stdio: ['ignore', out.fd, out.fd],
  });
  serverChild.on('exit', (code) => {
    log(`توقف الخادم (${code}) — سيعاد تشغيله`);
    serverChild = null;
  });
}

function lastTunnelUrl() {
  try {
    const text = fs.readFileSync(path.join(logDir, 'tunnel.log'), 'utf8');
    const matches = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi) || [];
    return matches.length ? matches[matches.length - 1] : '';
  } catch {
    return '';
  }
}

function startTunnel() {
  if (!withTunnel) return;
  if (!fs.existsSync(cloudflared) && cloudflared !== 'cloudflared') {
    log(`ملف cloudflared غير موجود في ${cloudflared}`);
    return;
  }
  if (tunnelChild && tunnelChild.exitCode === null) return;

  // كل نفق جديد يعطي رابطًا جديدًا: نفرّغ السجل حتى لا نقرأ رابط نفق سابق.
  try {
    fs.writeFileSync(path.join(logDir, 'tunnel.log'), '');
  } catch {}
  publicUrl = '';

  const out = openLog('tunnel.log');
  log('تشغيل نفق cloudflared');
  tunnelChild = spawn(
    cloudflared,
    ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate', '--loglevel', 'info'],
    { windowsHide: true, stdio: ['ignore', out.fd, out.fd] },
  );
  tunnelChild.on('exit', (code) => {
    log(`توقف النفق (${code}) — سيعاد تشغيله`);
    tunnelChild = null;
    publicUrl = '';
  });
}

function publishUrl() {
  const found = lastTunnelUrl();
  if (!found) return;
  if (found !== publicUrl) {
    publicUrl = found;
    fs.writeFileSync(state, `${found}\n`, 'utf8');
    log(`الرابط العام: ${found}`);
  }
}

async function tick() {
  if (!(await healthy())) {
    if (serverChild && serverChild.exitCode === null) {
      // الخادم يعمل لكنه لم يجهز بعد
    } else {
      startServer();
    }
  }
  startTunnel();
  publishUrl();
}

try {
  fs.rmSync(state, { force: true });
} catch {}

log('بدأ الحارس');
await tick();
setInterval(tick, 20_000);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    for (const child of [serverChild, tunnelChild]) {
      try {
        if (child && child.exitCode === null) child.kill();
      } catch {}
    }
    process.exit(0);
  });
}
