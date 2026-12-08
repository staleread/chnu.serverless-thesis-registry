// Prints the experiment metrics (1-minute period) for a time range.
// Usage: AWS_PROFILE=serverless-labs pnpm metrics START END    e.g. 2026-12-01T10:00:00Z 2026-12-01T10:15:00Z
import { parseUtcTime } from "@cli/input/cli-args.util";
import { LabSession } from "@cli/aws/lab-session.util";
import { fail } from "@cli/run/run-failure.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";

const { start, end } = await parseOrExit(() => {
  const args = process.argv.slice(2);

  if (args.length !== 2) fail("usage: pnpm metrics START END (UTC, ISO 8601)");

  const range = { start: parseUtcTime(args[0] ?? "", "START"), end: parseUtcTime(args[1] ?? "", "END") };

  if (range.end <= range.start) fail("END must be after START");

  return range;
});

await runScript("metrics", async () => {
  await new LabSession().printMetrics(start, end);
});
