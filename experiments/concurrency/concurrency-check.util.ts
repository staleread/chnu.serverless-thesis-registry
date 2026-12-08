import type { CounterMode } from "../counter-bundle/counter-bundle.util";
import type { ConcurrencyStats } from "../logs/import-log.util";

export interface WaitResult {
  timedOut: boolean;
  failedKeys: number;
}

export interface ConcurrencyCheck {
  problems: boolean;
  messages: string[];
}

/** Problems make the counter difference meaningless as a count of lost updates. */
export function concurrentRunProblems(mode: CounterMode, stats: ConcurrencyStats, wait: WaitResult): ConcurrencyCheck {
  const check: ConcurrencyCheck = { problems: false, messages: [] };
  const problem = (...messages: string[]): void => {
    check.problems = true;
    check.messages.push(...messages);
  };

  if (stats.failedAttempts > 0 || wait.timedOut) {
    problem(
      `WARNING: ${stats.failedAttempts} failed attempt(s), ${wait.failedKeys} file(s) never succeeded, timed_out=${wait.timedOut ? 1 : 0}.`,
      "Retries and failures change the counter and the failure queue: do not read the difference as lost updates.",
    );
  }

  if (stats.getItemDenied > 0) {
    check.messages.push(
      "DETECTED: AccessDenied for dynamodb:GetItem - the execution role does not allow the read of the non-atomic counter.",
      "The raw error lines are above. No workaround applied; permissions are left unchanged.",
    );
  } else if (stats.accessDenied > 0) {
    check.messages.push("DETECTED: AccessDenied in the function logs (raw lines above).");
  }

  if (mode === "atomic" && stats.nonAtomicWarnings > 0) {
    problem("WARNING: the non-atomic counter ran during an atomic run - results are invalid.");
  }

  if (mode === "non-atomic" && stats.nonAtomicWarnings === 0) {
    problem(
      "WARNING: no 'non-atomic rejection counter is active' log line - the experiment bundle may not be running.",
    );
  }

  return check;
}
