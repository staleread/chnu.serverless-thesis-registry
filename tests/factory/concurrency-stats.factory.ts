import type { ConcurrencyStats } from "../../experiments/logs/import-log.util";

/** A clean non-atomic run: every file processed first time, the experiment warning logged. */
export function createConcurrencyStats(overrides: Partial<ConcurrencyStats> = {}): ConcurrencyStats {
  return {
    processed: 5,
    rejectedStaleLogged: 25,
    failedAttempts: 0,
    nonAtomicWarnings: 5,
    accessDenied: 0,
    getItemDenied: 0,
    ...overrides,
  };
}
