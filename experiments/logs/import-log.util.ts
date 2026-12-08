import { logBody, type LogBody, type LogEvent } from "@infrastructure/observability/lambda-log.parser";

export const MAX_ATTEMPTS = 3;

export const NON_ATOMIC_WARNING = "EXPERIMENT: non-atomic rejection counter is active";

const OUTCOME_MESSAGES = [
  "processed",
  "duplicate, skipped",
  "processing failed",
  "invalid input file, nothing processed",
];

export function isOutcome(event: LogEvent): boolean {
  return OUTCOME_MESSAGES.includes(logBody(event).msg as string);
}

export function countMessages(events: LogEvent[], key: string, msg: string): number {
  return events.filter((event) => {
    const body = logBody(event);

    return body.key === key && body.msg === msg;
  }).length;
}

export function hasMessage(events: LogEvent[], msg: string, fields: LogBody): boolean {
  return events.some((event) => {
    const body = logBody(event);

    return body.msg === msg && Object.entries(fields).every(([name, value]) => body[name] === value);
  });
}

export interface KeyProgress {
  pending: number;
  failedKeys: string[];
  retrying: { key: string; failed: number }[];
}

/** A key is done once processed (or rejected as invalid), or failed when it has failed every attempt. */
export function keyProgress(events: LogEvent[], keys: string[], maxAttempts = MAX_ATTEMPTS): KeyProgress {
  const progress: KeyProgress = { pending: 0, failedKeys: [], retrying: [] };

  for (const key of keys) {
    const done =
      countMessages(events, key, "processed") + countMessages(events, key, "invalid input file, nothing processed");
    const failed = countMessages(events, key, "processing failed");

    if (done > 0) continue;

    if (failed >= maxAttempts) {
      progress.failedKeys.push(key);
    } else {
      progress.pending++;
      if (failed > 0) progress.retrying.push({ key, failed });
    }
  }

  return progress;
}

export function newOutcomes(events: LogEvent[], idemKeys: string[], seen: Set<string>): LogEvent[] {
  return events.filter(
    (event) => isOutcome(event) && idemKeys.includes(logBody(event).idemKey as string) && !seen.has(event.eventId),
  );
}

export interface ConcurrencyStats {
  processed: number;
  rejectedStaleLogged: number;
  failedAttempts: number;
  nonAtomicWarnings: number;
  accessDenied: number;
  getItemDenied: number;
}

export function concurrencyStats(events: LogEvent[]): ConcurrencyStats {
  const withMsg = (msg: string): LogEvent[] => events.filter((event) => logBody(event).msg === msg);
  const processed = withMsg("processed");

  return {
    processed: processed.length,
    rejectedStaleLogged: processed
      .map((event) => logBody(event).rejectedStale)
      .reduce<number>((sum, value) => sum + (typeof value === "number" ? value : 0), 0),
    failedAttempts: withMsg("processing failed").length,
    nonAtomicWarnings: withMsg(NON_ATOMIC_WARNING).length,
    accessDenied: events.filter((event) => event.message.includes("AccessDenied")).length,
    getItemDenied: events.filter((event) => event.message.includes("not authorized to perform: dynamodb:GetItem"))
      .length,
  };
}
