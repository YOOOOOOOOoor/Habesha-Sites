import { ConfirmationDialog } from "@/components/ConfirmationDialog";

export function CustomerSignOutDialog({ busy = false, error, onCancel, onConfirm }: { busy?: boolean; error?: string; onCancel: () => void; onConfirm: () => void }) {
  return <ConfirmationDialog title="Sign out?" description="Are you sure you want to sign out of your account?" cancelLabel="Cancel" confirmLabel="Sign Out" busy={busy} error={error} visualVariant="customer" confirmTone="destructive" onCancel={onCancel} onConfirm={onConfirm} />;
}
