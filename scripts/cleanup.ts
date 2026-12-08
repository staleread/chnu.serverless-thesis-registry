// Deletes all Lab 4 resources. Run manually, with credentials that are allowed to delete
// (the deployment user is not). Shows the plan first and asks to type the bucket name.
//
// Usage: AWS_PROFILE=serverless-labs pnpm cleanup
//   POLICY_ARNS="arn:... arn:..."  delete exactly these customer-managed policies instead
//                                  of the ones discovered on the role / saved by an earlier run
import { confirmByTyping } from "@infrastructure/cli/confirm.util";
import { TextLogger } from "@infrastructure/logger/text.logger";
import { loadCleanupConfig } from "@config/cleanup.config";
import { labConfig } from "@config/lab.config";
import { LabCleanup } from "@services/lab-cleanup/lab-cleanup.service";
import { LabResources } from "@services/lab-cleanup/lab-resources";

const logger = new TextLogger();

try {
  const cleanup = new LabCleanup(new LabResources(labConfig), logger);
  const plan = await cleanup.plan(loadCleanupConfig(process.env).policyArns);

  console.log(cleanup.describe(plan));

  if (!(await confirmByTyping("\nType the exact bucket name to confirm: ", labConfig.bucket))) {
    throw new Error("confirmation does not match; nothing was deleted");
  }

  await cleanup.run(plan);
  logger.info("cleanup complete. Tomorrow: check Cost Explorer and Billing -> Free tier.");
} catch (error) {
  logger.error((error as Error).message);
  process.exitCode = 1;
}
