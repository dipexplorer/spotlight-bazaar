import nodemailer, { type Transporter } from "nodemailer";

const gmailUser = (process.env.GMAIL_USER || "").trim();
const gmailAppPassword = (process.env.GMAIL_APP_PASSWORD || "").trim();

export const isGmailConfigured = Boolean(gmailUser && gmailAppPassword);

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!isGmailConfigured) {
    throw new Error("Gmail SMTP is not configured (missing GMAIL_USER or GMAIL_APP_PASSWORD).");
  }
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: gmailUser,
        pass: gmailAppPassword,
      },
    });
  }
  return cachedTransporter;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

/**
 * Send a transactional email via configured Gmail SMTP.
 */
export async function sendEmail({ to, subject, html, text, replyTo }: SendEmailInput) {
  const transporter = getTransporter();
  return transporter.sendMail({
    from: `Spotlight Bazaar <${gmailUser}>`,
    to,
    replyTo: replyTo || gmailUser,
    subject,
    html,
    text,
  });
}
