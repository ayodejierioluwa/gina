export function getConfiguredChannels() {
  const channels = [];
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
    channels.push('telegram');
  }
  if (process.env.NTFY_TOPIC) {
    channels.push('ntfy');
  }
  if (process.env.RESEND_API_KEY && process.env.PING_TO_EMAIL && process.env.PING_FROM_EMAIL) {
    channels.push('email');
  }
  return channels;
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return false;
  }
  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text
    })
  });
  return resp.ok;
}

async function sendNtfy(title, body, urgent) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) {
    return false;
  }
  const headers = {
    Title: title,
    Priority: urgent ? 'high' : 'default'
  };
  if (process.env.NTFY_TOKEN) {
    headers.Authorization = `Bearer ${process.env.NTFY_TOKEN}`;
  }
  const endpoint = `https://ntfy.sh/${encodeURIComponent(topic)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body
  });
  return resp.ok;
}

async function sendResendEmail(subject, text) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.PING_TO_EMAIL;
  const from = process.env.PING_FROM_EMAIL;
  if (!apiKey || !to || !from) {
    return false;
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text
    })
  });
  return resp.ok;
}

export async function sendNotification({ title, body, urgent = false }) {
  const configured = getConfiguredChannels();
  if (configured.length === 0) {
    return { delivered: false, mode: 'local-only', channels: [] };
  }

  const deliveredChannels = [];
  const fullText = `${title}\n\n${body}`;

  const tasks = [];
  if (configured.includes('telegram')) {
    tasks.push(
      sendTelegram(fullText)
        .then((ok) => {
          if (ok) deliveredChannels.push('telegram');
        })
        .catch(() => {})
    );
  }
  if (configured.includes('ntfy')) {
    tasks.push(
      sendNtfy(title, body, urgent)
        .then((ok) => {
          if (ok) deliveredChannels.push('ntfy');
        })
        .catch(() => {})
    );
  }
  if (configured.includes('email')) {
    tasks.push(
      sendResendEmail(title, body)
        .then((ok) => {
          if (ok) deliveredChannels.push('email');
        })
        .catch(() => {})
    );
  }

  await Promise.all(tasks);

  return {
    delivered: deliveredChannels.length > 0,
    mode: deliveredChannels.length > 0 ? 'pushed' : 'delivery-failed',
    channels: deliveredChannels
  };
}

