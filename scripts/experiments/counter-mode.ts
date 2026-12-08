// Shows or sets the rejection counter mode by deploying the matching bundle. pnpm exp:c does
// this itself; use this helper to inspect the state, or to recover if that script was killed
// before it could restore the original code.
// Usage: AWS_PROFILE=serverless-labs pnpm exp:counter-mode status|atomic|non-atomic
import { join } from "node:path";
import { parseChoice } from "@cli/input/cli-args.util";
import { COUNTER_MODES, CounterBundles } from "@experiments/counter-bundle/counter-bundle.util";
import { LabSession } from "@cli/aws/lab-session.util";
import { log } from "@cli/run/output.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";
import { createCounterBundleRuntime } from "./support/counter-bundle-runtime.util";

const mode = await parseOrExit(() =>
  parseChoice(
    process.argv.slice(2),
    ["status", ...COUNTER_MODES] as const,
    "pnpm exp:counter-mode status|atomic|non-atomic",
  ),
);

await runScript("counter-mode", async (run) => {
  const bundles = new CounterBundles(new LabSession().lab.lambdaFunction, run.dir, createCounterBundleRuntime());

  await bundles.build();

  const { codeSha } = await bundles.readCode();

  bundles.describe(codeSha);

  if (mode === "status") return;

  if (bundles.modeOf(codeSha) === mode) {
    log(`already in ${mode} mode; nothing to change`);
    return;
  }

  await bundles.saveDeployedCode(join(run.dir, "previous-code.zip"));
  await bundles.deployZip(bundles.zipOf(mode));
});
