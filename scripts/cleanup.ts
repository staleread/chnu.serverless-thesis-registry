// Needs credentials that are allowed to delete; the deployment user is not.
// Usage: AWS_PROFILE=serverless-labs pnpm cleanup
import { confirmByTyping } from "@infrastructure/cli/confirm.util";
import { TextLogger } from "@infrastructure/logger/text.logger";
import { labConfig } from "@config/lab.config";
import { LabCleanup } from "@services/lab-cleanup/lab-cleanup.service";
import { LabResources } from "@services/lab-cleanup/lab-resources";

const logger = new TextLogger();

try {
  const cleanup = new LabCleanup(new LabResources(labConfig), logger);

  await cleanup.checkCaller();
  console.log(cleanup.describe());

  if (!(await confirmByTyping("\nType the exact function name to confirm: ", labConfig.function))) {
    throw new Error("confirmation does not match; nothing was deleted");
  }

  await cleanup.run();
  logger.info("cleanup complete. Tomorrow: check Cost Explorer and Billing -> Free tier.");
} catch (error) {
  logger.error((error as Error).message);
  process.exitCode = 1;
}
