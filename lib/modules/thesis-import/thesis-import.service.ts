import type { Logger, LogFields } from "@infrastructure/logger/json.logger";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { ObjectStorage } from "@infrastructure/storage/s3/s3-storage.service";
import type { IdempotencyService } from "@services/idempotency/idempotency.service";
import { InvalidInputError } from "./invalid-input.error";
import type { ThesisRecord } from "./record.interface";
import { RecordsParser, type ParsedRecords } from "./records.parser";
import type { StatisticsRepository } from "./statistics.repository";
import type { ThesisRepository } from "./thesis.repository";

interface SaveResult {
  accepted: number;
  stale: number;
}

export class ThesisImportService {
  private readonly recordsParser = new RecordsParser();

  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly theses: ThesisRepository,
    private readonly statistics: StatisticsRepository,
    private readonly storage: ObjectStorage,
    private readonly logger: Logger,
  ) {}

  importFileOnce(object: S3ObjectRef): Promise<void> {
    return this.idempotency.withIdempotency(object, (logContext) => this.importFile(object, logContext));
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
}
