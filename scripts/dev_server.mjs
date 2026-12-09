import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleLogin,
  handleLogout,
  handleMe,
  handleNoteById,
  handleNotes,
  handlePing
} from '../lib/handlers.js';
import { applySecurityHeaders, hashPassphrase, sendJson } from '../lib/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

const STATIC_ASSETS = new Map([
  ['/', { file: 'index.html', mime: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', mime: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', mime: 'text/css; charset=utf-8' }],
  ['/app.js', { file: 'app.js', mime: 'application/javascript; charset=utf-8' }],
  ['/signature.png', { file: 'signature.png', mime: 'image/png' }],
  ['/lounge/', { file: 'lounge/index.html', mime: 'text/html; charset=utf-8' }],
  ['/lounge/index.html', { file: 'lounge/index.html', mime: 'text/html; charset=utf-8' }],
  ['/lounge/styles.css', { file: 'lounge/styles.css', mime: 'text/css; charset=utf-8' }],
  ['/lounge/app.js', { file: 'lounge/app.js', mime: 'application/javascript; charset=utf-8' }],
  ['/lounge/signature.png', { file: 'lounge/signature.png', mime: 'image/png' }]
]);

function loadLocalEnvFile(filename) {
  const envPath = path.resolve(ROOT_DIR, filename);
  if (!envPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(envPath)) {
    return;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = val;
    }
  }
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (pathname === '/lounge') {
    applySecurityHeaders(res, false);
    res.statusCode = 302;
    res.setHeader('Location', '/lounge/');
    res.end();
    return;
  }

  const asset = STATIC_ASSETS.get(pathname);
  if (!asset) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  const resolved = path.resolve(PUBLIC_DIR, asset.file);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(resolved)) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  applySecurityHeaders(res, false);
  res.statusCode = 200;
  res.setHeader('Content-Type', asset.mime);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(fs.readFileSync(resolved));
}

export async function routeRequest(req, res) {
  let pathname = '/';
  try {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    pathname = parsed.pathname;
  } catch {
    return sendJson(res, 400, { error: 'Bad request' });
  }

  if (pathname === '/api/auth/login') {
    return handleLogin(req, res);
  }
  if (pathname === '/api/auth/logout') {
    return handleLogout(req, res);
  }
  if (pathname === '/api/auth/me') {
    return handleMe(req, res);
  }
  if (pathname === '/api/notes') {
    return handleNotes(req, res);
  }
  if (pathname.startsWith('/api/notes/')) {
    const id = pathname.slice('/api/notes/'.length);
    return handleNoteById(req, res, id);
  }
  if (pathname === '/api/ping') {
    return handlePing(req, res);
  }
  if (pathname.startsWith('/api/')) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  return serveStatic(req, res, pathname);
}

export function createAppServer() {
  return http.createServer((req, res) => {
    Promise.resolve(routeRequest(req, res)).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });
}

function startLocalServer() {
  loadLocalEnvFile('.env.local');
  loadLocalEnvFile('.env');

  let devPassphraseNotice = null;
  if (!process.env.PASSPHRASE_SCRYPT_HASH) {
    const ephemeral = crypto.randomBytes(9).toString('base64url');
    process.env.PASSPHRASE_SCRYPT_HASH = hashPassphrase(ephemeral);
    devPassphraseNotice = ephemeral;
  }

  const port = Number(process.env.PORT) || 8787;
  const server = createAppServer();
  // Strictly bind to 127.0.0.1 (never 0.0.0.0).
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`Notes for Later running at http://127.0.0.1:${port}\n`);
    if (devPassphraseNotice) {
      process.stdout.write(
        `Local dev mode (no PASSPHRASE_SCRYPT_HASH set). Ephemeral passphrase: ${devPassphraseNotice}\n`
      );
    }
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  startLocalServer();
}

