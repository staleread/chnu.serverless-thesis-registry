// Experiment d: forced failure. Invoke asynchronously with an event for an object that does
// not exist, follow all attempts, then read (never delete) the failure queue message.
// Usage: AWS_PROFILE=serverless-labs pnpm exp:d
// Environment: LOG_WAIT_SECONDS (default 480), QUEUE_POLLS (default 8), POLL_SECONDS (default 10)
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Message } from "@aws-sdk/client-sqs";
import { expectNoArguments } from "@cli/input/cli-args.util";
import { readIntegerEnv } from "@cli/input/env.util";
import { correlateLogs, type LogEvent } from "@infrastructure/observability/lambda-log.parser";
import { countMessages, MAX_ATTEMPTS } from "@experiments/logs/import-log.util";
import { parseJson } from "@infrastructure/json/json.util";
import { LabSession, nowMs, printLogs } from "@cli/aws/lab-session.util";
import { log, print, section } from "@cli/run/output.util";
import { exitWith, fail } from "@cli/run/run-failure.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";
import { sleep } from "@cli/run/run-signal.util";
import { missingObjectEvent } from "@experiments/records/s3-event.util";
import { toJsonFile } from "@experiments/records/test-records.util";

const { logWaitSeconds, queuePolls } = await parseOrExit(() => {
  expectNoArguments(process.argv.slice(2), "pnpm exp:d (no arguments)");

  return {
    logWaitSeconds: readIntegerEnv(process.env, "LOG_WAIT_SECONDS", 480),
    queuePolls: readIntegerEnv(process.env, "QUEUE_POLLS", 8),
  };
});

/** Like `jq '.Body | (fromjson? // .)'`. */
function decodedBody(body: string | undefined): string {
  const parsed = parseJson(body ?? "null");

  return toJsonFile(parsed === null || parsed === false || parsed === undefined ? (body ?? null) : parsed);
}

await runScript("exp-d", async (run) => {
  const session = new LabSession();
  const { config } = session;
  const key = `incoming/exp-d-missing-${run.id}.json`;
  const eventFile = join(run.dir, "event.json");

  await writeFile(
    eventFile,
    toJsonFile(
      missingObjectEvent({
        region: config.region,
        bucket: config.bucket,
        key,
        eTag: randomBytes(16).toString("hex"),
        configurationId: config.notificationName,
        eventTime: new Date().toISOString().replace(/\.\d{3}Z$/, ".000Z"),
      }),
    ),
  );

  section("alarm states before");
  await session.showAlarms();

  section("event for a non-existing object");
  print(await readFile(eventFile, "utf8"));

  section("async invoke");

  const startMs = nowMs() - 60_000;

  await session.invokeAsync(eventFile, join(run.dir, "invoke.out"));

  section(`wait for ${MAX_ATTEMPTS} attempts (retries after about 1 and 2 minutes)`);

  const deadline = Date.now() + logWaitSeconds * 1000;
  let attempts = 0;

  for (;;) {
    await sleep(session.pollSeconds);

    const failed = countMessages(await session.fetchLogs(startMs), key, "processing failed");

    if (failed > attempts) {
      attempts = failed;
      log(`failed attempts logged: ${attempts}`);
      await session.showAlarms();
    }

    if (attempts >= MAX_ATTEMPTS) break;

    if (Date.now() >= deadline) {
      log(`WARNING: timed out with only ${attempts} failed attempt(s)`);
      break;
    }

    log(`waiting: ${attempts}/${MAX_ATTEMPTS} attempts`);
  }

  await sleep(session.pollSeconds);

  const logs: LogEvent[] = await session.fetchLogs(startMs);

  section("logs of all attempts");
  printLogs(correlateLogs(logs, key));

  if (countMessages(logs, key, "processed") > 0) fail(`unexpected: the event for ${key} was processed successfully`);

  section("failure queue (receive only; messages are NOT deleted)");

  let found: Message | undefined;

  for (let n = 1; n <= queuePolls; n++) {
    log(`receive attempt ${n}`);

    const { Messages = [] } = await session.lab.queue.receive({
      MaxNumberOfMessages: 10,
      VisibilityTimeout: 5,
      WaitTimeSeconds: 10,
      MessageSystemAttributeNames: ["All"],
      MessageAttributeNames: ["All"],
    });

    found = Messages.find(({ Body }) => Body?.includes(key));

    if (found) break;

    // Longer than the visibility timeout.
    await sleep(session.pollSeconds);
  }

  if (found) {
    section(`message for ${key} (decoded body)`);
    print(decodedBody(found.Body));
  } else {
    log(`WARNING: no message containing ${key} received`);
  }

  section("alarm states after");
  await session.showAlarms();
  log("alarms can change a few minutes later; re-check with pnpm alarms");

  if (!found || attempts < MAX_ATTEMPTS) exitWith(2);
});
