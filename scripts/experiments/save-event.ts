import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseSaveEventArgs, resolveUserPath } from "@cli/input/cli-args.util";
import { LabSession, nowMs, nowSeconds, printLogs } from "@cli/aws/lab-session.util";
import { log, print, section } from "@cli/run/output.util";
import { repoPaths } from "@cli/input/repo-paths.util";
import { fail } from "@cli/run/run-failure.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";
import { findReceivedS3Event, redactIdentityFields } from "@experiments/records/s3-event.util";
import { duplicateEventSeed, toJsonFile } from "@experiments/records/test-records.util";
import { requireProcessed } from "./support/import-wait.util";

const USAGE = `Saves a full S3 event from the function's logs (line with msg "s3 event received").

Usage: AWS_PROFILE=serverless-labs pnpm save-event [--upload] [--key SUBSTRING] [--minutes N] [OUTPUT.json]
  --upload   first upload a fresh one-record file and take its event
  --key      only events whose object key contains SUBSTRING
  --minutes  how far back to search (default 60)
`;

const options = await parseOrExit(() => parseSaveEventArgs(process.argv.slice(2)));

if (options.help) {
  print(USAGE);
  process.exit(0);
}

await runScript("save-event", async (run) => {
  const session = new LabSession();
  const output = options.output
    ? resolveUserPath(options.output)
    : join(repoPaths.runOutput, "events", `s3-event-${run.id}.json`);
  const startMs = nowMs() - options.minutes * 60_000;
  let keyFilter = options.keyFilter;

  await mkdir(dirname(output), { recursive: true });

  if (options.upload) {
    keyFilter = `exp-a-seed-${run.id}`;

    const key = `incoming/${keyFilter}.json`;
    const seed = join(run.dir, "seed.json");

    await writeFile(seed, toJsonFile(duplicateEventSeed(run.id, nowSeconds())));
    section(`upload ${key}`);

    const uploadMs = nowMs() - 60_000;

    await session.upload(seed, key);
    section("wait for the import");
    await requireProcessed(session, uploadMs, key);
  }

  section("search the log for 's3 event received'");

  const logs = await session.fetchLogs(startMs, '"s3 event received"');
  const match = findReceivedS3Event(logs, keyFilter);

  if (!match) {
    log("matching lines returned by the log filter:");
    printLogs(logs);
    fail(
      `no usable 's3 event received' line in the last ${options.minutes} min (is the new code deployed? try --upload)`,
    );
  }

  section("raw log line");
  printLogs([match.line]);

  const saved = toJsonFile(redactIdentityFields(match.event));

  await writeFile(output, saved);
  section(`saved event: ${output}`);
  print(`${saved}\n`);
  log(`next: pnpm exp:a ${output}`);
});
