const nodemailer = require('nodemailer');
const logger = require('./logger');

// Provider selection (first match wins):
//   BREVO_API_KEY  -> Brevo HTTPS API (works on hosts that block SMTP, e.g. Render free tier)
//   SMTP_HOST      -> any SMTP server via nodemailer
//   neither        -> emails are only logged (dev/test)

let smtpTransport;

function from() {
  return process.env.MAIL_FROM || 'no-reply@todoapp.local';
}

function parseFrom(value) {
  const m = value.match(/^\s*(.*?)\s*<(.+)>\s*$/);
  return m ? { name: m[1].replace(/^"|"$/g, '') || undefined, email: m[2] } : { email: value.trim() };
}

async function sendViaBrevo({ to, subject, text, html }) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json'
    },
    body: JSON.stringify({
      sender: parseFrom(from()),
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html
    })
  });
  if (!res.ok) {
    throw new Error(`Brevo API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

async function sendViaSmtp({ to, subject, text, html }) {
  if (!smtpTransport) {
    const port = Number(process.env.SMTP_PORT) || 587;
    smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
    });
  }
  return smtpTransport.sendMail({ from: from(), to, subject, text, html });
}

async function sendMail(message) {
  if (process.env.BREVO_API_KEY) {
    const info = await sendViaBrevo(message);
    logger.info(`Email sent via Brevo to ${message.to}: ${message.subject}`);
    return info;
  }
  if (process.env.SMTP_HOST) {
    const info = await sendViaSmtp(message);
    logger.info(`Email sent via SMTP to ${message.to}: ${message.subject}`);
    return info;
  }
  logger.info(`[email not configured] would send to ${message.to}: ${message.subject}`);
  return { skipped: true };
}

module.exports = { sendMail };
