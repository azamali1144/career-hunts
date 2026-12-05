import nodemailer from 'nodemailer';
import { config } from '../config.js';

export const smtpEnabled = () => Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);

let transport = null;

/** Send through the SMTP account in .env (Gmail: smtp.gmail.com:465 + App Password). */
export async function sendMail({ to, subject, text, attachments = [] }) {
  if (!smtpEnabled()) throw Object.assign(new Error('SMTP is not configured. Set SMTP_* in .env or use the mailto: button.'), { status: 400 });
  transport ||= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  const from = config.applicant.name ? `"${config.applicant.name}" <${config.smtp.from}>` : config.smtp.from;
  return transport.sendMail({ from, to, subject, text, attachments });
}
