import type { Logger } from "@infrastructure/logger/json.logger";
import type { LabResources } from "./lab-resources";

/**
 * Removes what the lab costs money for, in a fixed order: the function first, so that no invocation
 * writes to the other resources while they are cleaned; then the bucket's input prefix, the failure
 * queue's messages, the table and the log group. IAM, alarms, the bucket and the queue are kept:
 * they cost nothing while idle. Safe to re-run: what is already gone is skipped. Any other error
 * (AccessDenied included) stops the cleanup.
 */
export class LabCleanup {
  constructor(
    private readonly lab: LabResources,
    private readonly logger: Logger,
  ) {}

  /** Read-only: fails unless the credentials belong to the lab's account. */
  async checkCaller(): Promise<void> {
    this.logger.info(`caller: ${await this.lab.account.assertCaller()}`);
  }

  describe(): string {
    const { config } = this.lab;

    return [
      "",
      `The following will be PERMANENTLY DELETED in account ${config.account}, region ${config.region}:`,
      `  Lambda function: ${config.function}`,
      `  S3 objects (all versions, delete markers, incomplete uploads) under: s3://${config.bucket}/${config.inputPrefix}`,
      `  SQS queue messages (the queue is kept): ${config.queue}`,
      `  DynamoDB table: ${config.table}`,
      `  CloudWatch log group: ${config.logGroup}`,
    ].join("\n");
  }

  /** Destructive. Call only after the description has been shown and confirmed. */
  async run(): Promise<void> {
    await this.deleteFunction();
    await this.emptyInputPrefix();
    await this.purgeQueue();
    await this.deleteTable();
    await this.deleteLogGroup();
  }

  private async deleteFunction(): Promise<void> {
    this.logger.info(`1/5 Lambda function ${this.lab.lambdaFunction.name}`);
    this.logger.info((await this.lab.lambdaFunction.delete()) ? "function deleted" : "function already gone");
  }

  private async emptyInputPrefix(): Promise<void> {
    const { bucket, config } = this.lab;

    this.logger.info(`2/5 S3 objects under s3://${bucket.name}/${config.inputPrefix}`);

    if (!(await bucket.exists())) {
      this.logger.info("bucket already gone");
      return;
    }

    const { deletedVersions, abortedUploads } = await bucket.emptyPrefix(config.inputPrefix);

    this.logger.info(
      `deleted ${deletedVersions} object versions / delete markers, aborted ${abortedUploads} multipart uploads`,
    );
  }

  private async purgeQueue(): Promise<void> {
    this.logger.info(`3/5 SQS queue messages ${this.lab.queue.name}`);
    this.logger.info((await this.lab.queue.purge()) ? "queue purged" : "queue does not exist");
  }

  private async deleteTable(): Promise<void> {
    this.logger.info(`4/5 DynamoDB table ${this.lab.table.name}`);
    this.logger.info((await this.lab.table.delete()) ? "table deleted" : "table already gone");
  }

  private async deleteLogGroup(): Promise<void> {
    this.logger.info(`5/5 log group ${this.lab.logGroup.name}`);
    this.logger.info((await this.lab.logGroup.delete()) ? "log group deleted" : "log group already gone");
  }
}
