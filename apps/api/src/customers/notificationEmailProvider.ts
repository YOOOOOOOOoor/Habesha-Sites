import { env } from "../config/env.js";
import { isTransactionalEmailConfigured, sendTransactionalEmailWithResult } from "../auth/transactionalEmail.js";
import type { NotificationEmailProvider } from "./notificationEmailService.js";

export function createSmtpNotificationEmailProvider(): NotificationEmailProvider {
  return {
    async send(message) {
      if (!env.MAIL || !isTransactionalEmailConfigured()) throw new Error("Transactional email provider is not configured.");
      const result = await sendTransactionalEmailWithResult(message);
      return result.messageId ? { providerMessageId: result.messageId } : {};
    },
  };
}
