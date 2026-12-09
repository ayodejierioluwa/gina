import { handleLogin } from '../../lib/handlers.js';

export default async function handler(req, res) {
  return handleLogin(req, res);
}

