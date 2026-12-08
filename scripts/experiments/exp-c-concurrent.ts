// Experiment c: five parallel uploads whose records are all stale; compare the rejection
// counter with the expected value in atomic or non-atomic mode.
// Usage: AWS_PROFILE=serverless-labs pnpm exp:c atomic|non-atomic
// Environment: RECORDS_PER_FILE (default 5), LOG_WAIT_SECONDS (default 480),
//              METRICS_DELAY_SECONDS (default 180), POLL_SECONDS (default 10)
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { formatAwsOutput, quietly } from "@cli/aws/aws-call-recorder.util";
import { parseChoice } from "@cli/input/cli-args.util";
import { COUNTER_MODES, CounterBundles, type CounterMode } from "@experiments/counter-bundle/counter-bundle.util";
import { concurrentRunProblems } from "@experiments/concurrency/concurrency-check.util";
import { readIntegerEnv } from "@cli/input/env.util";
import { concurrencyStats, hasMessage } from "@experiments/logs/import-log.util";
import { correlateLogs } from "@infrastructure/observability/lambda-log.parser";
import { isoSeconds, LabSession, nowMs, nowSeconds, printLogs } from "@cli/aws/lab-session.util";
import { log, logError, print, section } from "@cli/run/output.util";
import { exitWith, fail, RunFailure } from "@cli/run/run-failure.util";
import { failureMessageOf, parseOrExit, runScript, type RunContext } from "@cli/run/run-harness.util";
import { sleep } from "@cli/run/run-signal.util";
import { seedRecords, staleRecords, toJsonFile } from "@experiments/records/test-records.util";
import { requireProcessed, waitForKeys } from "./support/import-wait.util";
import { createCounterBundleRuntime } from "./support/counter-bundle-runtime.util";

const FILES = 5;

const settings = await parseOrExit(() => ({
  mode: parseChoice(process.argv.slice(2), COUNTER_MODES, "pnpm exp:c atomic|non-atomic"),
  records: readIntegerEnv(process.env, "RECORDS_PER_FILE", 5, 1),
  logWaitSeconds: readIntegerEnv(process.env, "LOG_WAIT_SECONDS", 480),
  metricsDelaySeconds: readIntegerEnv(process.env, "METRICS_DELAY_SECONDS", 180),
}));

class ConcurrentExperiment {
  private readonly session = new LabSession();
  private bundles?: CounterBundles;
  private needRestore = false;
  private originalSha = "";
  private originalZip = "";

  constructor(private readonly mode: CounterMode) {}

  async run(run: RunContext): Promise<void> {
    const { mode } = this;
    const { session } = this;
    const { config } = session;
    const { records, logWaitSeconds, metricsDelaySeconds } = settings;
    const bundles = new CounterBundles(session.lab.lambdaFunction, run.dir, createCounterBundleRuntime());

    this.bundles = bundles;

    section(`deploy the ${mode} bundle`);
    await bundles.build();
    this.originalSha = (await bundles.readCode()).codeSha;
    log("original code:");
    bundles.describe(this.originalSha);

    if (bundles.modeOf(this.originalSha) !== mode) {
      this.originalZip = join(run.dir, "original-code.zip");
      await bundles.saveDeployedCode(this.originalZip);
      this.needRestore = true;
      await bundles.deployZip(bundles.zipOf(mode));
    }

    const deployed = await bundles.readCode();

    if (bundles.modeOf(deployed.codeSha) !== mode) fail(`deployed code does not match mode ${mode}`);
    if (deployed.table !== config.table) fail(`TABLE_NAME is not ${config.table}`);

    log(`verified: function is in ${mode} mode`);

    section(`seed: ${records} records with newer updatedAt`);

    const seedTime = nowSeconds();
    const seedFile = join(run.dir, "seed.json");
    const seedKey = `incoming/exp-c-seed-${run.id}.json`;

    await writeFile(seedFile, toJsonFile(seedRecords(records, seedTime)));
    print(await readFile(seedFile, "utf8"));

    let startMs = nowMs() - 60_000;

    await session.upload(seedFile, seedKey);

    const seedLogs = await requireProcessed(session, startMs, seedKey);

    if (!hasMessage(seedLogs, "processed", { key: seedKey, accepted: records })) {
      fail(`the seed file did not create/update all ${records} records`);
    }

    const prefix = `exp-c-${mode}-${run.id}`;
    const uploads = await Promise.all(
      Array.from({ length: FILES }, async (_, index) => {
        const file = join(run.dir, `stale-${index + 1}.json`);

        await writeFile(file, toJsonFile(staleRecords(records, index + 1, seedTime - 3600 - (index + 1))));

        return { file, key: `incoming/${prefix}-${index + 1}.json` };
      }),
    );
    const keys = uploads.map(({ key }) => key);

    // Keeps the seed invocation out of the metric minute of the parallel uploads; the wait follows
    // CloudWatch (AWS clock) minutes, not local ones.
    const skew = await session.awsClockSkew();

    log(`local clock minus AWS clock: ${skew}s`);

    const pause = 61 - ((nowSeconds() - skew) % 60);

    log(`waiting ${pause}s for the next full minute (clean 1-minute metric datapoints)`);
    await sleep(pause);

    section("stale counter before");

    const before = await session.readCounter();
    const expected = before + FILES * records;

    log(`EXPECTED counter after the uploads: ${before} + ${FILES} files * ${records} records = ${expected}`);

    section(`${FILES} parallel uploads`);

    const metricsStart = nowSeconds() - skew;

    startMs = nowMs() - 60_000;
    await this.uploadInParallel(run, uploads);

    section("wait for all invocations (failed ones are retried after about 1 and 2 minutes)");

    const { timedOut, failedKeys } = await waitForKeys(session, startMs, logWaitSeconds, keys);

    await sleep(session.pollSeconds);

    const logs = await session.fetchLogs(startMs);

    section("stale counter after");

    const after = await session.readCounter();

    section("relevant logs");

    const related = correlateLogs(logs, prefix);

    printLogs(related);
    await writeFile(join(run.dir, "logs.json"), `${JSON.stringify(related)}\n`);

    const stats = concurrencyStats(related);

    section(`result (${mode})`);
    log(`log statistics: ${JSON.stringify(stats)}`);
    log(`counter before=${before} expected=${expected} actual=${after}`);
    log(`expected minus actual (lost updates only if every file succeeded first time): ${expected - after}`);

    const check = concurrentRunProblems(mode, stats, { timedOut, failedKeys: failedKeys.length });

    for (const line of check.messages) log(line);

    let problems = check.problems;

    section("verify the code did not change during the run");

    const final = await bundles.readCode();

    bundles.describe(final.codeSha);

    if (bundles.modeOf(final.codeSha) !== mode) {
      problems = true;
      log("WARNING: mode changed during the run - results are invalid.");
    }

    if (this.needRestore && !(await this.cleanup())) fail("could not restore the original code");

    log(`waiting ${metricsDelaySeconds}s for CloudWatch metrics to arrive`);
    await sleep(metricsDelaySeconds);

    const metricsEnd = nowSeconds() - skew;

    await session.printMetrics(metricsStart, metricsEnd);
    log(`to query again later: pnpm metrics ${isoSeconds(metricsStart)} ${isoSeconds(metricsEnd)}`);

    section(`summary (${mode})`);
    log(
      `counter before=${before} expected=${expected} actual=${after} difference=${expected - after} stats=${JSON.stringify(stats)}`,
    );

    if (problems) exitWith(2);
  }

  /** The output of each upload is collected and printed after all have finished, one upload after another. */
  private async uploadInParallel(run: RunContext, uploads: { file: string; key: string }[]): Promise<void> {
    const { session } = this;
    const stamp = (): string => `[${isoSeconds(nowSeconds())}]`;
    const results = await quietly(() =>
      Promise.all(
        uploads.map(async ({ file, key }, index) => {
          const lines = [`${stamp()} start put-object ${key}\n`];
          let exitCode = 0;

          try {
            lines.push(
              formatAwsOutput(await session.lab.bucket.putObject(key, await readFile(file), "application/json")),
            );
          } catch (error) {
            exitCode = 1;
            lines.push(`${failureMessageOf(error instanceof RunFailure && error.cause ? error.cause : error)}\n`);
          }

          lines.push(`${stamp()} end put-object ${key} exit=${exitCode}\n`);
          await writeFile(join(run.dir, `put-${index}.log`), lines.join(""));

          return { lines, exitCode };
        }),
      ),
    );

    for (const { lines } of results) print(lines.join(""));

    const failures = results.filter(({ exitCode }) => exitCode !== 0).length;

    if (failures > 0) fail(`${failures} upload(s) failed (errors shown above)`);
  }

  /** Never throws, so that it can run from the exit handler; false when the original code could not be restored. */
  async cleanup(): Promise<boolean> {
    if (!this.needRestore) return true;

    try {
      await this.restoreCode();
      this.needRestore = false;
      return true;
    } catch (error) {
      const message = failureMessageOf(error);

      if (message) logError(message);
    }

    const { config } = this.session;

    log(`!!! RESTORE FAILED. The function may still run the ${this.mode} bundle.`);
    log("!!! Check: pnpm exp:counter-mode status");
    log(`!!! Original code saved in ${this.originalZip} (CodeSha256=${this.originalSha}); redeploy it with:`);
    log(
      `!!!   aws lambda update-function-code --function-name ${config.function} --zip-file fileb://${this.originalZip}`,
    );

    return false;
  }

  private async restoreCode(): Promise<void> {
    const bundles = this.bundles ?? fail("bundles were not built");

    section("restore the original function code");

    // An interrupted run may leave an update in progress; readCode refuses to act during one.
    if (!(await bundles.waitQuietlyUntilUpdated())) {
      log("waiting for the previous update failed (error above); trying to restore anyway");
    }

    const { codeSha } = await bundles.readCode();

    if (codeSha === this.originalSha) {
      log("code already equals the original");
      bundles.describe(codeSha);
    } else {
      await bundles.deployZip(this.originalZip);
    }
  }
}

const experiment = new ConcurrentExperiment(settings.mode);

await runScript(
  `exp-c-${settings.mode}`,
  (run) => experiment.run(run),
  () => experiment.cleanup(),
);
