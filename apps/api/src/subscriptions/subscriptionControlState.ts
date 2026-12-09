export function hasPendingScheduledDowngrade(
  planKey: string | null | undefined,
  appliedAt: Date | string | null | undefined,
): boolean {
  return planKey !== null && planKey !== undefined && (appliedAt === null || appliedAt === undefined);
}
