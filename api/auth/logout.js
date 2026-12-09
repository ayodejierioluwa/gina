import { handleLogout } from '../../lib/handlers.js';

export default async function handler(req, res) {
  return handleLogout(req, res);
}

