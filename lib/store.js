import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DATA_DIR = path.resolve(__dirname, '..', 'data');

export const ALLOWED_AUTHORS = ['Gina', 'Me'];
export const ALLOWED_TAGS = ['Talk later', 'Random thought', 'Rant', 'Quiet outing'];
export const ALLOWED_PING_REASONS = ['Check Snap', 'Call when free', 'Just checking in'];
const MAX_NOTES = 200;
const NOTES_KEY = 'gina_notes:v1:notes';
const LAST_PING_KEY = 'gina_notes:v1:last_ping_ms';

function getDataFilePath() {
  const baseDir = process.env.GINA_NOTES_DATA_DIR
    ? path.resolve(process.env.GINA_NOTES_DATA_DIR)
    : process.env.VERCEL === '1'
      ? path.join(os.tmpdir(), 'gina-notes-data')
      : DEFAULT_DATA_DIR;
  const resolved = path.resolve(baseDir, 'notes.json');
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid data storage path.');
  }
  return { baseDir, resolved };
}

function readLocalState() {
  const { baseDir, resolved } = getDataFilePath();
  if (!fs.existsSync(resolved)) {
    return { notes: [], lastPingMs: 0 };
  }
  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      notes: Array.isArray(parsed?.notes) ? parsed.notes : [],
      lastPingMs: typeof parsed?.lastPingMs === 'number' ? parsed.lastPingMs : 0
    };
  } catch {
    fs.mkdirSync(baseDir, { recursive: true });
    return { notes: [], lastPingMs: 0 };
  }
}

function writeLocalState(state) {
  const { baseDir, resolved } = getDataFilePath();
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    return null;
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('Invalid UPSTASH_REDIS_REST_URL.');
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new Error('UPSTASH_REDIS_REST_URL must use HTTPS.');
  }
  return { url: parsedUrl.origin, token };
}

async function upstashCommand(commandArgs) {
  const cfg = getUpstashConfig();
  if (!cfg) {
    throw new Error('Upstash is not configured.');
  }
  const resp = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArgs)
  });
  if (!resp.ok) {
    throw new Error(`Upstash request failed (${resp.status})`);
  }
  const data = await resp.json();
  return data.result;
}

export function isValidNoteId(id) {
  return typeof id === 'string' && /^[a-f0-9]{16,32}$/.test(id);
}

export function validateNoteInput(input) {
  const rawText = typeof input?.text === 'string' ? input.text.trim() : '';
  if (!rawText || rawText.length > 1000) {
    return { ok: false, error: 'Note must be between 1 and 1000 characters.' };
  }
  const author = ALLOWED_AUTHORS.includes(input?.author) ? input.author : null;
  if (!author) {
    return { ok: false, error: 'Invalid author.' };
  }
  const tag = ALLOWED_TAGS.includes(input?.tag) ? input.tag : null;
  if (!tag) {
    return { ok: false, error: 'Invalid tag.' };
  }
  const notify = input?.notify === true;
  return { ok: true, value: { text: rawText, author, tag, notify } };
}

export function validatePingInput(input) {
  const reason = ALLOWED_PING_REASONS.includes(input?.reason) ? input.reason : null;
  if (!reason) {
    return { ok: false, error: 'Invalid ping reason.' };
  }
  const message = typeof input?.message === 'string' ? input.message.trim() : '';
  if (message.length > 140) {
    return { ok: false, error: 'Optional message must be 140 characters or fewer.' };
  }
  return { ok: true, value: { reason, message } };
}

export async function listNotes() {
  if (getUpstashConfig()) {
    const raw = await upstashCommand(['GET', NOTES_KEY]);
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return readLocalState().notes;
}

async function saveNotesList(notes) {
  const trimmed = notes.slice(0, MAX_NOTES);
  if (getUpstashConfig()) {
    await upstashCommand(['SET', NOTES_KEY, JSON.stringify(trimmed)]);
    return;
  }
  const state = readLocalState();
  state.notes = trimmed;
  writeLocalState(state);
}

export async function createNote({ text, author, tag }) {
  const notes = await listNotes();
  const note = {
    id: crypto.randomBytes(12).toString('hex'),
    text,
    author,
    tag,
    done: false,
    createdAt: new Date().toISOString()
  };
  await saveNotesList([note, ...notes]);
  return note;
}

export async function updateNoteStatus(id, done) {
  if (!isValidNoteId(id) || typeof done !== 'boolean') {
    return null;
  }
  const notes = await listNotes();
  let updated = null;
  const next = notes.map((item) => {
    if (item.id === id) {
      updated = {
        ...item,
        done,
        updatedAt: new Date().toISOString()
      };
      return updated;
    }
    return item;
  });
  if (!updated) {
    return null;
  }
  await saveNotesList(next);
  return updated;
}

export async function deleteNote(id) {
  if (!isValidNoteId(id)) {
    return false;
  }
  const notes = await listNotes();
  const next = notes.filter((item) => item.id !== id);
  if (next.length === notes.length) {
    return false;
  }
  await saveNotesList(next);
  return true;
}

export async function getLastPingTime() {
  if (getUpstashConfig()) {
    const raw = await upstashCommand(['GET', LAST_PING_KEY]);
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return readLocalState().lastPingMs || 0;
}

export async function setLastPingTime(timestampMs) {
  if (getUpstashConfig()) {
    await upstashCommand(['SET', LAST_PING_KEY, String(timestampMs)]);
    return;
  }
  const state = readLocalState();
  state.lastPingMs = timestampMs;
  writeLocalState(state);
}

