import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { FinalEventStatus } from "@services/idempotency/idempotency.repository";
import { IdempotencyService, type IdempotencyContext } from "@services/idempotency/idempotency.service";
import { createRecordingLogger, type RecordingLogger } from "./logger.factory";

export interface IdempotencyScenario {
  claimed?: boolean;
  markError?: Error;
}

export interface IdempotencyCalls {
  claims: string[];
  statuses: [string, FinalEventStatus][];
}

export interface IdempotencyFixture {
  service: IdempotencyService;
  calls: IdempotencyCalls;
  logger: RecordingLogger;
}

export function createIdempotencyFixture({ claimed = true, markError }: IdempotencyScenario = {}): IdempotencyFixture {
  const calls: IdempotencyCalls = { claims: [], statuses: [] };
  const logger = createRecordingLogger();

  const service = new IdempotencyService(
    {
      async tryClaim(key) {
        calls.claims.push(key);
        return claimed;
      },
      async markFinished(key, status) {
        calls.statuses.push([key, status]);
        if (markError) throw markError;
      },
    },
    logger,
  );

  return { service, calls, logger };
}

export interface PassThroughIdempotency {
  service: IdempotencyService;
  guarded: S3ObjectRef[];
  context: IdempotencyContext;
}

export function createPassThroughIdempotency(
  context: IdempotencyContext = { bucket: "test-bucket", key: "incoming/batch.json", idemKey: "idem-key" },
): PassThroughIdempotency {
  const guarded: S3ObjectRef[] = [];
  const service = {
    async withIdempotency(object: S3ObjectRef, work: (context: IdempotencyContext) => Promise<void>): Promise<void> {
      guarded.push(object);
      await work(context);
    },
  } as unknown as IdempotencyService;

  return { service, guarded, context };
}
