import { handleNoteById } from '../../lib/handlers.js';

export default async function handler(req, res) {
  const id = typeof req.query?.id === 'string' ? req.query.id : '';
  return handleNoteById(req, res, id);
}

