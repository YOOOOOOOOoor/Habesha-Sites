import { createRequire } from "node:module";
import { env } from "../config/env.js";

interface MailTransport {
  sendMail(message: { from: string; to: string; subject: string; text: string; html: string }): Promise<{ messageId?: string }>;
}
interface NodemailerModule {
  createTransport(options: { host: string; port: number; secure: boolean; requireTLS: boolean; connectionTimeout: number; greetingTimeout: number; socketTimeout: number; auth: { user: string; pass: string } }): MailTransport;
}

const nodemailer = createRequire(import.meta.url)("nodemailer") as NodemailerModule;
const settings = env.MAIL;
const transport = settings ? nodemailer.createTransport({
  host: settings.host, port: settings.port, secure: settings.secure, requireTLS: !settings.secure,
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  auth: { user: settings.user, pass: settings.password },
}) : undefined;

export function isTransactionalEmailConfigured(): boolean { return Boolean(settings && transport); }

export async function sendTransactionalEmailWithResult(message: { to: string; subject: string; text: string; html: string }): Promise<{ messageId?: string }> {
  if (!settings || !transport) throw new Error("Transactional email is not configured.");
  const result = await transport.sendMail({ from: settings.from, ...message });
  return result.messageId ? { messageId: result.messageId } : {};
}

export async function sendTransactionalEmail(message: { to: string; subject: string; text: string; html: string }): Promise<void> {
  await sendTransactionalEmailWithResult(message);
}
