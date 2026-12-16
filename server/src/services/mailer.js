import nodemailer from 'nodemailer';
import { config } from '../config.js';

export const smtpEnabled = () => Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);

let transport = null;

/** Send through the SMTP account in .env (Gmail: smtp.gmail.com:465 + App Password). */
export async function sendMail({ to, cc, bcc, subject, text, attachments = [] }) {
  if (!smtpEnabled()) throw Object.assign(new Error('SMTP is not configured. Set SMTP_* in .env or use the mailto: button.'), { status: 400 });
  transport ||= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  const from = config.applicant.name ? `"${config.applicant.name}" <${config.smtp.from}>` : config.smtp.from;
  const list = (v) => (Array.isArray(v) ? (v.length ? v : undefined) : v || undefined);
  return transport.sendMail({ from, to: list(to), cc: list(cc), bcc: list(bcc), subject, text, attachments });
}
