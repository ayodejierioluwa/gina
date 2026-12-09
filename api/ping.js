import { handlePing } from '../lib/handlers.js';

export default async function handler(req, res) {
  return handlePing(req, res);
}

