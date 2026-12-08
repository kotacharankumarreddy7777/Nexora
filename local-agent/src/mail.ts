import nodemailer from 'nodemailer';
import { audit } from './audit.js';

/** Gmail relay sender — runs on YOUR PC (the agent), so Render-deployed
 *  NEXORA can send OTP mail even though Render blocks outbound SMTP. */
export function gmailRelayConfigured(): boolean {
  return Boolean((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim());
}

export function gmailFrom(): string {
  const raw = (process.env.MAIL_FROM || '').trim();
  if (raw) return raw;
  const user = (process.env.SMTP_USER || '').trim();
  return user ? `NEXORA <${user}>` : '';
}

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter {
  if (transporter) return transporter;
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

export async function sendGmailRelay(to: string, subject: string, body: string, device?: string): Promise<{ ok: boolean; via: string }> {
  if (!gmailRelayConfigured()) {
    throw new Error('Gmail relay is not configured on the agent (set SMTP_USER/SMTP_PASS in local-agent/.env).');
  }
  const info = await getTransporter().sendMail({
    from: gmailFrom(),
    to,
    subject,
    text: body,
  });
  audit('mail.relay.send', `to=${to} subject=${subject.slice(0, 60)} id=${info.messageId || ''}`, device);
  return { ok: true, via: 'gmail-smtp' };
}
