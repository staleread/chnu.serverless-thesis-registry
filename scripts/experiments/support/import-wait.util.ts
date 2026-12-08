import { readIntegerEnv } from "@cli/input/env.util";
import { log } from "@cli/run/output.util";
import { fail } from "@cli/run/run-failure.util";
import { sleep } from "@cli/run/run-signal.util";
import { type LabSession, printLogs } from "@cli/aws/lab-session.util";
import { countMessages, keyProgress, MAX_ATTEMPTS } from "@experiments/logs/import-log.util";
import { correlateLogs, type LogEvent } from "@infrastructure/observability/lambda-log.parser";

export interface KeysOutcome {
  timedOut: boolean;
  failedKeys: string[];
  logs: LogEvent[];
}

export async function waitForKeys(
  session: LabSession,
  startMs: number,
  timeoutSeconds: number,
  keys: string[],
): Promise<KeysOutcome> {
  const deadline = Date.now() + timeoutSeconds * 1000;

  for (;;) {
    const logs = await session.fetchLogs(startMs);
    const { pending, failedKeys, retrying } = keyProgress(logs, keys, MAX_ATTEMPTS);

    for (const { key, failed } of retrying) log(`${key}: ${failed} failed attempt(s), waiting for retry`);

    if (pending === 0) return { timedOut: false, failedKeys, logs };

    if (Date.now() >= deadline) {
      log(`timed out after ${timeoutSeconds}s with ${pending} file(s) without a final outcome`);
      return { timedOut: true, failedKeys, logs };
    }

    log(`waiting for logs: ${pending} of ${keys.length} file(s) pending`);
    await sleep(session.pollSeconds);
  }
}

/** Waits for one uploaded file to be processed successfully, prints its logs, and returns the last fetch. */
export async function requireProcessed(session: LabSession, startMs: number, key: string): Promise<LogEvent[]> {
  const timeout = readIntegerEnv(process.env, "LOG_WAIT_SECONDS", 480);
  const { timedOut, failedKeys, logs } = await waitForKeys(session, startMs, timeout, [key]);

  printLogs(correlateLogs(logs, key));

  if (timedOut || failedKeys.length > 0) fail(`${key} was not processed; see the log lines above`);
  if (countMessages(logs, key, "processed") === 0) fail(`${key} was not imported (no 'processed' log line)`);

  return logs;
}
