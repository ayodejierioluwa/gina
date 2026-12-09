import { handleNoteById } from '../../lib/handlers.js';

export default async function handler(req, res) {
  let id = typeof req.query?.id === 'string' ? req.query.id : '';
  if (!id && typeof req.url === 'string') {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (pathname.startsWith('/api/notes/')) {
        id = pathname.slice('/api/notes/'.length);
      }
    } catch {
      id = '';
    }
  }
  return handleNoteById(req, res, id);
}
