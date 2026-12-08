import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { ThesisRecord } from "@modules/thesis-import/record.interface";
import { ThesisImportService } from "@modules/thesis-import/thesis-import.service";
import type { IdempotencyContext } from "@services/idempotency/idempotency.service";
import { createPassThroughIdempotency } from "./idempotency.factory";
import { createRecordingLogger, type RecordingLogger } from "./logger.factory";
import { createThesisRecord } from "./thesis-record.factory";

export interface ThesisImportScenario {
  content?: string;
  staleIds?: string[];
  readError?: Error;
  saveError?: Error;
}

export interface ThesisImportCalls {
  guarded: S3ObjectRef[];
  reads: S3ObjectRef[];
  saves: ThesisRecord[];
  increments: number[];
}

export interface ThesisImportFixture {
  service: ThesisImportService;
  calls: ThesisImportCalls;
  logger: RecordingLogger;
  context: IdempotencyContext;
}

export function createThesisImportFixture({
  content = JSON.stringify([createThesisRecord({ id: "a" }), createThesisRecord({ id: "b" })]),
  staleIds = [],
  readError,
  saveError,
}: ThesisImportScenario = {}): ThesisImportFixture {
  const idempotency = createPassThroughIdempotency();
  const logger = createRecordingLogger();
  const calls: ThesisImportCalls = { guarded: idempotency.guarded, reads: [], saves: [], increments: [] };

  const service = new ThesisImportService(
    idempotency.service,
    {
      async putIfNewer(record) {
        if (saveError) throw saveError;
        calls.saves.push(record);
        return !staleIds.includes(record.id);
      },
    },
    {
      async increment(by) {
        calls.increments.push(by);
      },
    },
    {
      async readText(object) {
        calls.reads.push(object);
        if (readError) throw readError;
        return content;
      },
    },
    logger,
  );

  return { service, calls, logger, context: idempotency.context };
}
