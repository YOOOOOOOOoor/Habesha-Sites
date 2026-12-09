export function invitationCountdown(expiresAt: string, now = Date.now()) {
  const milliseconds = Date.parse(expiresAt) - now;
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return { expired: true, label: "Expired" };
  const totalSeconds = Math.ceil(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  if (days > 0) return { expired: false, label: `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s` };
  if (hours > 0) return { expired: false, label: `${hours}h ${pad(minutes)}m ${pad(seconds)}s` };
  return { expired: false, label: `${minutes}m ${pad(seconds)}s` };
}

export async function copyTeamInvitationLink(url: string, writeText: (value: string) => Promise<void>): Promise<boolean> {
  try { await writeText(url); return true; }
  catch { return false; }
}
