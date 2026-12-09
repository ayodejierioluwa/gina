import { handleNotes } from '../lib/handlers.js';

export default async function handler(req, res) {
  return handleNotes(req, res);
}

