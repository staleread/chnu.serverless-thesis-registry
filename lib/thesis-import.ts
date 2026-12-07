import type { Logger, LogFields } from "@common/logger/json.logger";
import { buildIdempotencyKey } from "@common/storage/s3/idempotency-key.util";
import type { IdempotencyStore } from "@common/storage/dynamodb/idempotency.repository";
import type { S3ObjectRef } from "@common/storage/s3/s3-object.interface";
import type { ObjectStorage } from "@common/storage/s3/s3-storage.service";
import type { StatisticsStore } from "@lib/thesis-import/statistics.repository";
import { InvalidInputError } from "@lib/thesis-import/invalid-input.error";
import type { ThesisRecord } from "@lib/thesis-import/record.interface";
import { RecordsParser, type ParsedRecords } from "@lib/thesis-import/records.parser";
import type { ThesisStore } from "@lib/thesis-import/thesis.repository";

interface SaveResult {
  accepted: number;
  stale: number;
}

export class ThesisImportService {
  private readonly recordsParser = new RecordsParser();

  constructor(
    private readonly idempotency: IdempotencyStore,
    private readonly theses: ThesisStore,
    private readonly statistics: StatisticsStore,
    private readonly storage: ObjectStorage,
    private readonly logger: Logger,
  ) {}

  async importFileOnce(object: S3ObjectRef): Promise<void> {
    const idempotencyKey = buildIdempotencyKey(object);
    const logContext = { bucket: object.bucket, key: object.key, idemKey: idempotencyKey };

    if (!(await this.idempotency.tryClaim(idempotencyKey))) {
      this.logger.info("duplicate, skipped", logContext);
      return;
    }

    try {
      await this.importFile(object, logContext);
      await this.idempotency.markFinished(idempotencyKey, "COMPLETED");
    } catch (error) {
      await this.markFailed(idempotencyKey, error as Error, logContext);
      throw error;
    }
  }

  private async importFile(object: S3ObjectRef, logContext: LogFields): Promise<void> {
    const text = await this.storage.readText(object);
    const parsed = this.parseOrReportInvalidFile(text, logContext);

    if (!parsed) return;

    if (parsed.invalid.length > 0) {
      this.logger.warn("invalid records skipped", {
        ...logContext,
        count: parsed.invalid.length,
        examples: parsed.invalid.slice(0, 20),
      });
    }

    const { accepted, stale } = await this.saveTheses(parsed.valid);

    await this.statistics.addStaleRejections(stale);

    this.logger.info("processed", {
      ...logContext,
      size: object.size,
      accepted,
      rejectedStale: stale,
      invalid: parsed.invalid.length,
    });
  }

  private parseOrReportInvalidFile(text: string, logContext: LogFields): ParsedRecords | null {
    try {
      return this.recordsParser.parse(text);
    } catch (error) {
      if (!(error instanceof InvalidInputError)) {
        throw error;
      }

      this.logger.warn("invalid input file, nothing processed", { ...logContext, reason: error.message });

      return null;
    }
  }

  private async saveTheses(theses: ThesisRecord[]): Promise<SaveResult> {
    const result: SaveResult = { accepted: 0, stale: 0 };

    for (const thesis of theses) {
      if (await this.theses.putIfNewer(thesis)) {
        result.accepted++;
      } else {
        result.stale++;
      }
    }

    return result;
  }

  private async markFailed(idempotencyKey: string, error: Error, logContext: LogFields): Promise<void> {
    this.logger.error("processing failed", { ...logContext, error: error.name, reason: error.message });

    try {
      await this.idempotency.markFinished(idempotencyKey, "FAILED");
    } catch (statusError) {
      this.logger.warn("could not mark event as FAILED", {
        ...logContext,
        reason: (statusError as Error).message,
      });
    }
  }
}
