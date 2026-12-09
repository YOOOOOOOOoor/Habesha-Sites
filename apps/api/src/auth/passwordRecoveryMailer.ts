import { isTransactionalEmailConfigured, sendTransactionalEmail } from "./transactionalEmail.js";

export interface CustomerPasswordRecoveryMailer {
  readonly configured: boolean;
  sendResetLink(email: string, resetUrl: string): Promise<void>;
}

export function createCustomerPasswordRecoveryMailer(): CustomerPasswordRecoveryMailer {
  return {
    configured: isTransactionalEmailConfigured(),
    async sendResetLink(email, resetUrl) {
      await sendTransactionalEmail({
        to: email,
        subject: "Reset your Habesha Sites password",
        text: `Use this one-time link to reset your password. It expires in 20 minutes.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this message.`,
        html: `<p>Use this one-time link to reset your password. It expires in 20 minutes.</p><p><a href="${resetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this message.</p>`,
      });
    },
  };
}
