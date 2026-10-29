import nodemailer from 'nodemailer';
import { getLogger } from '@/lib/logger';
import { SITE_NAME } from '@/lib/site';

const log = getLogger('email/mailer');

// Login codes go out through SMTP (Gmail app password in production, see the
// devops deploy script). Without SMTP_HOST the code is logged instead, which
// is only acceptable outside production.
export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

function transport() {
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      // Gmail shows app passwords with spaces; they are not part of the secret
      pass: (process.env.SMTP_PASSWORD || '').replace(/ /g, '')
    },
    connectionTimeout: 10_000,
    socketTimeout: 20_000
  });
}

export async function sendLoginCode(to: string, code: string, expiresInMinutes: number): Promise<void> {
  const subject = `${code} is your ${SITE_NAME} sign-in code`;
  const text = [
    `Your ${SITE_NAME} sign-in code is ${code}.`,
    '',
    `It expires in ${expiresInMinutes} minutes. If you did not request it, ignore this email.`
  ].join('\n');

  if (!smtpConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SMTP is not configured; cannot send the sign-in code');
    }
    log.warn(`SMTP not configured; sign-in code for ${to} is ${code}`);
    return;
  }

  await transport().sendMail({
    from: process.env.EMAIL_FROM || `${SITE_NAME} <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html: `<!doctype html><html lang="en"><body style="font-family:system-ui,sans-serif;line-height:1.5">
<p>Your ${SITE_NAME} sign-in code is</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:700">${code}</p>
<p>It expires in ${expiresInMinutes} minutes. If you did not request it, ignore this email.</p>
</body></html>`
  });
  log.info(`Sign-in code sent to ${to}`);
}
