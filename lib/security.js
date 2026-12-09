import crypto from 'node:crypto';

// TODO(security): OAuth 2.0 / OpenID Connect, MFA, and leaked-password detection
// are intentionally omitted because this is a private 2-person shared notebook
// protected by a high-entropy shared passphrase hashed with scrypt.
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const SCRYPT_KEYLEN = 64;
const DEFAULT_TTL_SECONDS = 86400; // 24 hours; no infinite sessions.

let cachedDevSecret = null;

// TODO(security): In-memory rate limiting is single-instance only. For multi-region
// horizontal scale on Vercel, back checkRateLimit with Upstash Redis INCR/EXPIRE.
const rateLimitBuckets = new Map();

export function isProductionEnv() {
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export function isHttpsRequest(req) {
  const protoHeader = req?.headers?.['x-forwarded-proto'];
  if (typeof protoHeader === 'string' && protoHeader.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  if (req?.socket?.encrypted === true) {
    return true;
  }
  return isProductionEnv();
}

export function hashPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 8 || passphrase.length > 128) {
    throw new Error('Passphrase must be 8 to 128 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passphrase, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassphrase(passphrase, storedHash) {
  if (typeof passphrase !== 'string' || passphrase.length < 8 || passphrase.length > 128) {
    return false;
  }
  if (typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [saltHex, keyHex] = parts;
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(keyHex)) {
    return false;
  }
  const expectedBuf = Buffer.from(keyHex, 'hex');
  const actualBuf = crypto.scryptSync(passphrase, saltHex, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function getSessionSecret() {
  const envSecret = process.env.SESSION_SECRET;
  if (typeof envSecret === 'string' && envSecret.trim().length >= 32) {
    return envSecret.trim();
  }
  if (isProductionEnv()) {
    throw new Error('SESSION_SECRET environment variable must be set (min 32 characters) in production.');
  }
  if (!cachedDevSecret) {
    console.warn('Generating ephemeral SESSION_SECRET for local non-production instance.');
    cachedDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedDevSecret;
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function signSessionToken(payload, secret, ttlSeconds = DEFAULT_TTL_SECONDS) {
  if (!secret || secret.length < 32) {
    throw new Error('Invalid signing secret.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const bodyB64 = toBase64Url(
    JSON.stringify({
      ...payload,
      iat: nowSec,
      exp: nowSec + ttlSeconds
    })
  );
  const signingInput = `${headerB64}.${bodyB64}`;
  const sigB64 = toBase64Url(crypto.createHmac('sha256', secret).update(signingInput).digest());
  return `${signingInput}.${sigB64}`;
}

export function verifySessionToken(token, secret) {
  if (typeof token !== 'string' || typeof secret !== 'string' || secret.length < 32) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, bodyB64, sigB64] = parts;
  if (!headerB64 || !bodyB64 || !sigB64) {
    return null;
  }

  let header;
  try {
    header = JSON.parse(fromBase64Url(headerB64).toString('utf8'));
  } catch {
    return null;
  }
  // Reject 'none' or mismatched algorithms; strictly require HS256.
  if (!header || header.alg !== 'HS256') {
    return null;
  }

  const signingInput = `${headerB64}.${bodyB64}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  let actualSig;
  try {
    actualSig = fromBase64Url(sigB64);
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(fromBase64Url(bodyB64).toString('utf8'));
  } catch {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return null;
  }
  return payload;
}

export function parseCookies(req) {
  const header = req?.headers?.cookie;
  const result = Object.create(null);
  if (typeof header !== 'string' || !header) {
    return result;
  }
  const pairs = header.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) {
      continue;
    }
    const name = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!name) {
      continue;
    }
    try {
      result[name] = decodeURIComponent(rawVal);
    } catch {
      result[name] = rawVal;
    }
  }
  return result;
}

export function getCookieNames(req) {
  const https = isHttpsRequest(req);
  // TODO(security): Safari rejects Secure / __Host- cookies over plain http://127.0.0.1
  // during local development. On HTTPS (Vercel production), strict __Host- Secure cookies are used.
  return {
    https,
    sessionName: https ? '__Host-gina_session' : 'gina_session_dev',
    csrfName: https ? '__Host-gina_csrf' : 'gina_csrf_dev'
  };
}

export function buildCookieHeader(name, value, { httpOnly, secure, maxAge }) {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`
  ];
  if (httpOnly) {
    attrs.push('HttpOnly');
  }
  if (secure) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function verifyCsrf(req) {
  const cookies = parseCookies(req);
  const { csrfName } = getCookieNames(req);
  const cookieToken = cookies[csrfName];
  const headerToken = req?.headers?.['x-csrf-token'];

  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string') {
    return false;
  }
  if (!/^[a-f0-9]{64}$/.test(cookieToken) || !/^[a-f0-9]{64}$/.test(headerToken)) {
    return false;
  }
  const bufA = Buffer.from(cookieToken, 'utf8');
  const bufB = Buffer.from(headerToken, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function getClientKey(req) {
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req?.socket?.remoteAddress || '127.0.0.1';
}

export function checkRateLimit(bucketKey, maxRequests, windowMs) {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = rateLimitBuckets.get(bucketKey) || [];
  const recent = existing.filter((ts) => ts > windowStart);

  if (recent.length >= maxRequests) {
    rateLimitBuckets.set(bucketKey, recent);
    const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  rateLimitBuckets.set(bucketKey, recent);
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimitsForTest() {
  rateLimitBuckets.clear();
}

export function applySecurityHeaders(res, isApi = false) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"
  );
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isApi) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  applySecurityHeaders(res, true);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

export function parseJsonBody(req, maxBytes = 8192) {
  // Support Vercel/pre-parsed body safely if already an object, else read stream.
  if (req && typeof req.body === 'object' && req.body !== null && !Buffer.isBuffer(req.body)) {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    return Promise.resolve(req.body);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) {
        return;
      }
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Invalid JSON object');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      if (settled) {
        return;
      }
      settled = true;
      const err = new Error('Bad request');
      err.statusCode = 400;
      reject(err);
    });
  });
}

