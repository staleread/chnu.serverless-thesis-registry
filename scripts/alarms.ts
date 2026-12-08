// Prints the current state of the two lab alarms.
// Usage: AWS_PROFILE=serverless-labs pnpm alarms
import { expectNoArguments } from "@cli/input/cli-args.util";
import { LabSession } from "@cli/aws/lab-session.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";

await parseOrExit(() => expectNoArguments(process.argv.slice(2), "pnpm alarms (no arguments)"));

await runScript("alarms", async () => {
  await new LabSession().showAlarms();
});
