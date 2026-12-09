/** Runs at most one concurrent invocation for a caller-owned mutable lock. */
export async function runSingleFlight<T>(lock: { current: boolean }, operation: () => Promise<T>): Promise<{ executed: false } | { executed: true; value: T }> {
  if (lock.current) return { executed: false };
  lock.current = true;
  try {
    return { executed: true, value: await operation() };
  } finally {
    lock.current = false;
  }
}
