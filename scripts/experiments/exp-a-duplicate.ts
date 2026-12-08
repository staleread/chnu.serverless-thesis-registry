// Experiment a: deliver the same S3 event twice with asynchronous invocations.
// Usage: AWS_PROFILE=serverless-labs pnpm exp:a EVENT.json
// Environment: LOG_WAIT_SECONDS (default 180), POLL_SECONDS (default 10)
import { copyFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { labConfig } from "@config/lab.config";
import { resolveUserPath } from "@cli/input/cli-args.util";
import { readIntegerEnv } from "@cli/input/env.util";
import {
  jqText,
  linesOfRequests,
  logBody,
  logTime,
  requestIdOf,
  type LogEvent,
} from "@infrastructure/observability/lambda-log.parser";
import { newOutcomes } from "@experiments/logs/import-log.util";
import { parseJson } from "@infrastructure/json/json.util";
import { LabSession, nowMs, printLogs } from "@cli/aws/lab-session.util";
import { log, print, section } from "@cli/run/output.util";
import { fail } from "@cli/run/run-failure.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";
import { sleep } from "@cli/run/run-signal.util";
import { idempotencyKeysOf, isS3EventForBucket } from "@experiments/records/s3-event.util";

const HISTORY_DAYS = 3;
const INVOCATIONS = 2;

const { source, idemKeys, logWaitSeconds } = await parseOrExit(async () => {
  const args = process.argv.slice(2);

  if (args.length !== 1) fail("usage: pnpm exp:a EVENT.json");

  const source = resolveUserPath(args[0] ?? "");
  const event = parseJson(await readFile(source, "utf8").catch(() => fail(`cannot read ${args[0]}`)));

  if (!isS3EventForBucket(event, labConfig.bucket)) {
    fail(`${args[0]} is not an S3 event for bucket ${labConfig.bucket}`);
  }

  return {
    source,
    idemKeys: idempotencyKeysOf(event, labConfig.bucket),
    logWaitSeconds: readIntegerEnv(process.env, "LOG_WAIT_SECONDS", 180),
  };
});

await runScript("exp-a", async (run) => {
  const session = new LabSession();
  const event = join(run.dir, "event.json");

  await copyFile(source, event);

  section(`event used for both invocations (${source})`);
  print(await readFile(event, "utf8"));
  print(`\nidempotency keys: ${JSON.stringify(idemKeys)}\n`);

  section(`log history of these idempotency keys (last ${HISTORY_DAYS} days), before the experiment`);

  const historyStart = nowMs() - HISTORY_DAYS * 24 * 3600 * 1000;
  const seen = new Set<string>();

  for (const idemKey of idemKeys) {
    const history = await session.fetchLogs(historyStart, `{ $.message.idemKey = "${idemKey}" }`);

    printLogs(history);
    for (const { eventId } of history) seen.add(eventId);
  }

  section("IDEMP item(s) before");
  for (const idemKey of idemKeys) await session.getItem(`IDEMP#${idemKey}`);

  const startMs = nowMs() - 120_000;

  // Anything already logged in the polling window is not an outcome of this run.
  for (const { eventId } of await session.fetchLogs(startMs)) seen.add(eventId);

  let found: LogEvent[] = [];

  for (let n = 1; n <= INVOCATIONS; n++) {
    section(`invocation ${n} of ${INVOCATIONS}`);
    await session.invokeAsync(event, join(run.dir, `invoke-${n}.out`));

    const deadline = Date.now() + logWaitSeconds * 1000;

    for (;;) {
      await sleep(session.pollSeconds);
      found = newOutcomes(await session.fetchLogs(startMs), idemKeys, seen);

      if (found.length >= n * idemKeys.length) break;
      if (Date.now() >= deadline) fail(`no outcome log for invocation ${n}; check the log group`);

      log(`waiting for the outcome of invocation ${n}`);
    }

    log("outcome lines so far:");
    printLogs(found);
  }

  section("all log lines of this run's invocations");

  const logs = await session.fetchLogs(startMs);

  found = newOutcomes(logs, idemKeys, seen);
  printLogs(linesOfRequests(logs, found));

  section("summary of outcome messages in this run");
  print(
    found
      .map((line) => {
        const body = logBody(line);

        return `${logTime(line)} ${requestIdOf(line)} ${jqText(body.msg)} ${jqText(body.idemKey)}\n`;
      })
      .join(""),
  );

  section("IDEMP item(s) after");
  for (const idemKey of idemKeys) await session.getItem(`IDEMP#${idemKey}`);
});
