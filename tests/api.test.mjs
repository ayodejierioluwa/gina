import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createAppServer } from '../scripts/dev_server.mjs';
import { hashPassphrase, resetRateLimitsForTest } from '../lib/security.js';

let server;
let baseUrl;
let tempDataDir;
const testPassphrase = crypto.randomBytes(12).toString('base64url');

function extractCookies(setCookieHeader) {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const map = {};
  for (const entry of arr) {
    const first = entry.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) {
      map[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
    }
  }
  return { rawHeaders: arr, map };
}

function cookieString(cookieMap) {
  return Object.entries(cookieMap)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

before(async () => {
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gina-notes-test-'));
  process.env.GINA_NOTES_DATA_DIR = tempDataDir;
  process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.PASSPHRASE_SCRYPT_HASH = hashPassphrase(testPassphrase);
  resetRateLimitsForTest();

  server = createAppServer();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});

test('serves static index and /lounge/ with strict security headers', async () => {
  const resp = await fetch(`${baseUrl}/`);
  assert.equal(resp.status, 200);
  assert.ok(resp.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
  assert.equal(resp.headers.get('x-frame-options'), 'DENY');
  assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(resp.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(resp.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');

  const loungeResp = await fetch(`${baseUrl}/lounge/`);
  assert.equal(loungeResp.status, 200);
  assert.ok(loungeResp.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
  assert.equal(loungeResp.headers.get('x-frame-options'), 'DENY');
  assert.equal(loungeResp.headers.get('x-content-type-options'), 'nosniff');
});

test('fails closed with 401 when unauthenticated', async () => {
  const notesResp = await fetch(`${baseUrl}/api/notes`);
  assert.equal(notesResp.status, 401);
  assert.equal(notesResp.headers.get('cache-control'), 'no-store');

  const createResp = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Hello', author: 'Gina', tag: 'Talk later' })
  });
  assert.equal(createResp.status, 401);

  const pingResp = await fetch(`${baseUrl}/api/ping`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Check Snap' })
  });
  assert.equal(pingResp.status, 401);
});

test('rejects invalid passphrase with 401', async () => {
  const resp = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passphrase: 'wrong-passphrase-123' })
  });
  assert.equal(resp.status, 401);
});

test('authenticates, enforces CSRF & method allow-list, completes CRUD + ping cooldown, and logs out', async () => {
  const loginResp = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passphrase: testPassphrase })
  });
  assert.equal(loginResp.status, 200);
  assert.equal(loginResp.headers.get('cache-control'), 'no-store');

  const setCookie = loginResp.headers.getSetCookie
    ? loginResp.headers.getSetCookie()
    : loginResp.headers.get('set-cookie');
  const { rawHeaders, map: cookies } = extractCookies(setCookie);
  assert.ok(cookies.gina_session_dev);
  assert.ok(cookies.gina_csrf_dev);
  assert.ok(rawHeaders.some((h) => h.includes('HttpOnly') && h.includes('SameSite=Strict')));

  const authCookie = cookieString(cookies);
  const csrf = cookies.gina_csrf_dev;

  // Method allow-list check
  const putResp = await fetch(`${baseUrl}/api/notes`, {
    method: 'PUT',
    headers: { Cookie: authCookie, 'x-csrf-token': csrf, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(putResp.status, 405);

  // Missing CSRF header rejected on POST /api/notes
  const noCsrfPost = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: { Cookie: authCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Should fail', author: 'Gina', tag: 'Talk later' })
  });
  assert.equal(noCsrfPost.status, 403);

  // Create note
  const createResp = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text: 'Ask about Togo food spots next week',
      author: 'Gina',
      tag: 'Quiet outing',
      notify: false
    })
  });
  assert.equal(createResp.status, 201);
  const created = await createResp.json();
  assert.ok(created.note?.id);
  const noteId = created.note.id;

  // List notes
  const listResp = await fetch(`${baseUrl}/api/notes`, {
    headers: { Cookie: authCookie }
  });
  assert.equal(listResp.status, 200);
  const listed = await listResp.json();
  assert.equal(listed.notes.length, 1);
  assert.equal(listed.notes[0].text, 'Ask about Togo food spots next week');

  // Missing CSRF rejected on PATCH
  const noCsrfPatch = await fetch(`${baseUrl}/api/notes/${noteId}`, {
    method: 'PATCH',
    headers: { Cookie: authCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ done: true })
  });
  assert.equal(noCsrfPatch.status, 403);

  // Update note status
  const patchResp = await fetch(`${baseUrl}/api/notes/${noteId}`, {
    method: 'PATCH',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ done: true })
  });
  assert.equal(patchResp.status, 200);
  const patched = await patchResp.json();
  assert.equal(patched.note.done, true);

  // Ping succeeds once, then cooldown returns 429
  const ping1 = await fetch(`${baseUrl}/api/ping`, {
    method: 'POST',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ reason: 'Check Snap', message: 'Pick up!' })
  });
  assert.equal(ping1.status, 200);

  const ping2 = await fetch(`${baseUrl}/api/ping`, {
    method: 'POST',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ reason: 'Call when free' })
  });
  assert.equal(ping2.status, 429);

  // Delete note
  const delResp = await fetch(`${baseUrl}/api/notes/${noteId}`, {
    method: 'DELETE',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf
    }
  });
  assert.equal(delResp.status, 200);

  // Logout clears cookies
  const logoutResp = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: authCookie,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json'
    },
    body: '{}'
  });
  assert.equal(logoutResp.status, 200);
  const logoutCookies = logoutResp.headers.getSetCookie
    ? logoutResp.headers.getSetCookie()
    : [logoutResp.headers.get('set-cookie')];
  assert.ok(logoutCookies.some((c) => c.includes('Max-Age=0')));
});

