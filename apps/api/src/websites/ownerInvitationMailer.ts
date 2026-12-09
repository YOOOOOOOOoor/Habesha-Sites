import { isTransactionalEmailConfigured, sendTransactionalEmail } from "../auth/transactionalEmail.js";

const htmlEscape=(value:string)=>value.replace(/[&<>"']/gu,(character)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]!);

export interface OwnerInvitationMailer { readonly configured: boolean; sendInvitation(email: string, displayName: string, websiteName: string, invitationUrl: string): Promise<void>; }

export function createOwnerInvitationMailer(): OwnerInvitationMailer {
  return {
    configured: isTransactionalEmailConfigured(),
    async sendInvitation(email, displayName, websiteName, invitationUrl) {
      const safeName=htmlEscape(displayName),safeWebsite=htmlEscape(websiteName),safeEmail=htmlEscape(email),safeUrl=htmlEscape(invitationUrl);
      await sendTransactionalEmail({
        to: email,
        subject: `You are invited to own ${websiteName} on Habesha Sites`,
        text: `Hello ${displayName},\n\nYou have been invited to become the owner of ${websiteName}. Create your customer account and password using this secure link within seven days:\n\n${invitationUrl}\n\nIf you already have a Habesha Sites account, sign in with ${email} and accept the invitation. The website will remain unpublished until it is separately made eligible and published.`,
        html: `<p>Hello ${safeName},</p><p>You have been invited to become the owner of <strong>${safeWebsite}</strong>.</p><p><a href="${safeUrl}">Review and accept your invitation</a></p><p>The secure link expires in seven days. If you already have a Habesha Sites account, sign in with ${safeEmail} before accepting.</p>`,
      });
    },
  };
}
