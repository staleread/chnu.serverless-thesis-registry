import type { Logger } from "@infrastructure/logger/json.logger";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import { buildIdempotencyKey } from "./idempotency-key.util";
import type { IdempotencyRepository } from "./idempotency.repository";

/** Log fields that identify the object; the experiment scripts correlate log lines by `idemKey`. */
export type IdempotencyContext = { bucket: string; key: string; idemKey: string };

export class IdempotencyService {
  constructor(
    private readonly repository: IdempotencyRepository,
    private readonly logger: Logger,
  ) {}

  /**
   * Runs `work` at most once per object version: skips it when another invocation has completed
   * or is still processing the object, and marks the entry COMPLETED or FAILED afterwards.
   * An error from `work` is rethrown, so the invocation fails and is retried.
   */
  async withIdempotency(object: S3ObjectRef, work: (context: IdempotencyContext) => Promise<void>): Promise<void> {
    const idemKey = buildIdempotencyKey(object);
    const context: IdempotencyContext = { bucket: object.bucket, key: object.key, idemKey };

    if (!(await this.repository.tryClaim(idemKey))) {
      this.logger.info("duplicate, skipped", context);
      return;
    }

    try {
      await work(context);
      await this.repository.markFinished(idemKey, "COMPLETED");
    } catch (error) {
      await this.markFailed(context, error as Error);
      throw error;
    }
  }

  private async markFailed(context: IdempotencyContext, error: Error): Promise<void> {
    this.logger.error("processing failed", { ...context, error: error.name, reason: error.message });

    try {
      await this.repository.markFinished(context.idemKey, "FAILED");
    } catch (statusError) {
      this.logger.warn("could not mark event as FAILED", { ...context, reason: (statusError as Error).message });
    }
  }
}
