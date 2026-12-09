import { isTransactionalEmailConfigured, sendTransactionalEmail } from "../auth/transactionalEmail.js";

export interface TeamInvitationMailer {
  readonly configured: boolean;
  sendInvitation(email: string, invitationUrl: string): Promise<void>;
}

export function createTeamInvitationMailer(): TeamInvitationMailer {
  return {
    configured: isTransactionalEmailConfigured(),
    async sendInvitation(email, invitationUrl) {
      await sendTransactionalEmail({
        to: email,
        subject: "You have a Habesha Sites website invitation",
        text: `You have been invited to collaborate on a website. Sign in or create a customer account using this email address, then open the invitation link to accept. The link expires in seven days.\n\n${invitationUrl}\n\nIf you were not expecting this invitation, you can ignore this message.`,
        html: `<p>You have been invited to collaborate on a website. Sign in or create a customer account using this email address, then open the invitation link to accept. The link expires in seven days.</p><p><a href="${invitationUrl}">Review invitation</a></p><p>If you were not expecting this invitation, you can ignore this message.</p>`,
      });
    },
  };
}
