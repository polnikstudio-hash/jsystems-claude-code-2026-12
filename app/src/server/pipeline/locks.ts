/** In-memory set of cases with an active pipeline run (ADR-002 §3.5). One server process only. */
const running = new Set<number>();

export function isRunning(caseId: number): boolean {
  return running.has(caseId);
}

/** Claims the lock; returns false when the case is already running. */
export function tryLock(caseId: number): boolean {
  if (running.has(caseId)) return false;
  running.add(caseId);
  return true;
}

export function unlock(caseId: number): void {
  running.delete(caseId);
}

/** Runs `fn` while holding the lock; throws if the case is already running. */
export async function runLocked<T>(caseId: number, fn: () => Promise<T>): Promise<T> {
  if (!tryLock(caseId)) throw new Error(`Case ${caseId} is already running`);
  try {
    return await fn();
  } finally {
    unlock(caseId);
  }
}
