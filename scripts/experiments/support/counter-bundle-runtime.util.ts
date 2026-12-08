import { quietly } from "@cli/aws/aws-call-recorder.util";
import { repoPaths } from "@cli/input/repo-paths.util";
import { printError } from "@cli/run/output.util";
import { runCommand } from "@cli/run/process.util";
import { fail } from "@cli/run/run-failure.util";
import { currentSignal } from "@cli/run/run-signal.util";
import type { CounterBundleRuntime } from "@experiments/counter-bundle/counter-bundle.util";
import { TextLogger } from "@infrastructure/logger/text.logger";

export function createCounterBundleRuntime(): CounterBundleRuntime {
  return {
    logger: new TextLogger(),
    root: repoPaths.root,
    bundles: { atomic: repoPaths.productionBundle, "non-atomic": repoPaths.experimentBundle },
    runCommand,
    quietly,
    signal: currentSignal,
    fail,
    printError,
  };
}
