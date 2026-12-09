import {
  buildCookieHeader,
  checkRateLimit,
  generateCsrfToken,
  getClientKey,
  getCookieNames,
  getSessionSecret,
  parseCookies,
  parseJsonBody,
  sendJson,
  signSessionToken,
  verifyCsrf,
  verifyPassphrase,
  verifySessionToken
} from './security.js';
import {
  createNote,
  deleteNote,
  getLastPingTime,
  isValidNoteId,
  listNotes,
  setLastPingTime,
  updateNoteStatus,
  validateNoteInput,
  validatePingInput
} from './store.js';
import { getConfiguredChannels, sendNotification } from './notify.js';

const SESSION_TTL_SECONDS = 86400; // 24 hours
const PING_COOLDOWN_MS = 60 * 1000;

function requireSession(req) {
  const cookies = parseCookies(req);
  const { sessionName } = getCookieNames(req);
  const token = cookies[sessionName];
  if (!token) {
    return null;
  }
  try {
    const secret = getSessionSecret();
    return verifySessionToken(token, secret);
  } catch {
    return null;
  }
}

function getActivePassphraseHash() {
  const envHash = process.env.PASSPHRASE_SCRYPT_HASH;
  if (typeof envHash === 'string' && envHash.trim()) {
    return envHash.trim();
  }
  return null;
}

export async function handleLogin(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`login:${getClientKey(req)}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many login attempts. Try again shortly.' });
  }

  let body;
  try {
    body = await parseJsonBody(req, 1024);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: 'Invalid request body' });
  }

  const storedHash = getActivePassphraseHash();
  if (!storedHash) {
    return sendJson(res, 503, { error: 'Server passphrase is not configured' });
  }

  const candidate = typeof body?.passphrase === 'string' ? body.passphrase : '';
  if (!verifyPassphrase(candidate, storedHash)) {
    return sendJson(res, 401, { error: 'Invalid passphrase' });
  }

  let secret;
  try {
    secret = getSessionSecret();
  } catch {
    return sendJson(res, 503, { error: 'Server session secret is not configured' });
  }
  const sessionToken = signSessionToken({ sub: 'gina-notes-member' }, secret, SESSION_TTL_SECONDS);
  const csrfToken = generateCsrfToken();
  const { https, sessionName, csrfName } = getCookieNames(req);

  const cookies = [
    buildCookieHeader(sessionName, sessionToken, {
      httpOnly: true,
      secure: https,
      maxAge: SESSION_TTL_SECONDS
    }),
    buildCookieHeader(csrfName, csrfToken, {
      httpOnly: false,
      secure: https,
      maxAge: SESSION_TTL_SECONDS
    })
  ];

  return sendJson(
    res,
    200,
    { ok: true, channelsConfigured: getConfiguredChannels() },
    { 'Set-Cookie': cookies }
  );
}

export async function handleLogout(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`logout:${getClientKey(req)}`, 30, 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many requests' });
  }

  const session = requireSession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  if (!verifyCsrf(req)) {
    return sendJson(res, 403, { error: 'Invalid CSRF token' });
  }

  const { https, sessionName, csrfName } = getCookieNames(req);
  const clearCookies = [
    buildCookieHeader(sessionName, '', { httpOnly: true, secure: https, maxAge: 0 }),
    buildCookieHeader(csrfName, '', { httpOnly: false, secure: https, maxAge: 0 })
  ];

  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookies });
}

export async function handleMe(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`me:${getClientKey(req)}`, 60, 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many requests' });
  }

  const session = requireSession(req);
  if (!session) {
    return sendJson(res, 401, { authenticated: false });
  }

  const cookies = parseCookies(req);
  const { https, csrfName } = getCookieNames(req);
  const extraHeaders = {};
  if (!cookies[csrfName]) {
    extraHeaders['Set-Cookie'] = buildCookieHeader(csrfName, generateCsrfToken(), {
      httpOnly: false,
      secure: https,
      maxAge: SESSION_TTL_SECONDS
    });
  }

  return sendJson(
    res,
    200,
    { authenticated: true, channelsConfigured: getConfiguredChannels() },
    extraHeaders
  );
}

export async function handleNotes(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`notes:${getClientKey(req)}`, 60, 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many requests' });
  }

  const session = requireSession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    try {
      const notes = await listNotes();
      return sendJson(res, 200, { notes });
    } catch {
      return sendJson(res, 500, { error: 'Unable to load notes' });
    }
  }

  if (!verifyCsrf(req)) {
    return sendJson(res, 403, { error: 'Invalid CSRF token' });
  }

  let body;
  try {
    body = await parseJsonBody(req, 4096);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: 'Invalid request body' });
  }

  const validated = validateNoteInput(body);
  if (!validated.ok) {
    return sendJson(res, 400, { error: validated.error });
  }

  try {
    const note = await createNote(validated.value);
    let notification = { delivered: false, mode: 'skipped', channels: [] };

    if (validated.value.notify) {
      notification = await sendNotification({
        title: `${note.author} left a note (${note.tag})`,
        body: note.text,
        urgent: false
      });
    }

    return sendJson(res, 201, { note, notification });
  } catch {
    return sendJson(res, 500, { error: 'Unable to save note' });
  }
}

export async function handleNoteById(req, res, id) {
  if (req.method !== 'PATCH' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'PATCH, DELETE');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`note-id:${getClientKey(req)}`, 60, 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many requests' });
  }

  const session = requireSession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  if (!verifyCsrf(req)) {
    return sendJson(res, 403, { error: 'Invalid CSRF token' });
  }

  if (!isValidNoteId(id)) {
    return sendJson(res, 400, { error: 'Invalid note ID' });
  }

  if (req.method === 'DELETE') {
    try {
      const removed = await deleteNote(id);
      if (!removed) {
        return sendJson(res, 404, { error: 'Note not found' });
      }
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 500, { error: 'Unable to delete note' });
    }
  }

  let body;
  try {
    body = await parseJsonBody(req, 512);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: 'Invalid request body' });
  }

  if (typeof body?.done !== 'boolean') {
    return sendJson(res, 400, { error: 'Invalid status value' });
  }

  try {
    const updated = await updateNoteStatus(id, body.done);
    if (!updated) {
      return sendJson(res, 404, { error: 'Note not found' });
    }
    return sendJson(res, 200, { note: updated });
  } catch {
    return sendJson(res, 500, { error: 'Unable to update note' });
  }
}

export async function handlePing(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rl = checkRateLimit(`ping:${getClientKey(req)}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(res, 429, { error: 'Too many pings. Wait a little bit.' });
  }

  const session = requireSession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  if (!verifyCsrf(req)) {
    return sendJson(res, 403, { error: 'Invalid CSRF token' });
  }

  let body;
  try {
    body = await parseJsonBody(req, 1024);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: 'Invalid request body' });
  }

  const validated = validatePingInput(body);
  if (!validated.ok) {
    return sendJson(res, 400, { error: validated.error });
  }

  try {
    const nowMs = Date.now();
    const lastPingMs = await getLastPingTime();
    const elapsed = nowMs - lastPingMs;
    if (lastPingMs > 0 && elapsed < PING_COOLDOWN_MS) {
      const waitSec = Math.ceil((PING_COOLDOWN_MS - elapsed) / 1000);
      res.setHeader('Retry-After', String(waitSec));
      return sendJson(res, 429, {
        error: `Ping sent recently. Try again in ${waitSec}s.`,
        retryAfterSec: waitSec
      });
    }

    await setLastPingTime(nowMs);
    const { reason, message } = validated.value;
    const notification = await sendNotification({
      title: `Gina pinged you: ${reason}`,
      body: message || 'She could not reach you directly and sent a ping from Notes for Later.',
      urgent: true
    });

    return sendJson(res, 200, {
      ok: true,
      cooldownSec: Math.floor(PING_COOLDOWN_MS / 1000),
      notification
    });
  } catch {
    return sendJson(res, 500, { error: 'Unable to send ping' });
  }
}

