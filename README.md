# For Gina

Two calm websites in one deployable repo:

- `/` — **Notes for Later + Direct Ping**: passphrase-protected shared notes board with instant phone push notifications when she leaves a note or hits **Ping me now**.
- `/lounge/` — **The First Quiet Page**: sarcasm check-in, notes from Togo/Babcock, and the quiet outing pass builder.

## Local Preview

```bash
npm start
```

Runs strictly on `http://127.0.0.1:8787`. If `PASSPHRASE_SCRYPT_HASH` is not set in `.env.local`, the server prints a one-time passphrase in your terminal for local preview.

Run the test suite:

```bash
npm test
```

## Vercel Deployment

1. Import this repo into Vercel.
2. Generate your shared passphrase hash locally:
   ```bash
   npm run hash-passphrase
   ```
3. Set these Environment Variables in Vercel:
   - `PASSPHRASE_SCRYPT_HASH` — output from `npm run hash-passphrase`
   - `SESSION_SECRET` — random 32+ char secret (`openssl rand -hex 32`)
   - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` — persistent storage on Vercel (local dev falls back to `./data/notes.json`)
   - Ping delivery (set one or more):
     - **Telegram Bot:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
     - **ntfy.sh:** `NTFY_TOPIC` (and optional `NTFY_TOKEN`)
     - **Email (Resend):** `RESEND_API_KEY`, `PING_TO_EMAIL`, `PING_FROM_EMAIL`

