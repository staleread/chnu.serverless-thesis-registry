import type { Logger, LogFields } from "@infrastructure/logger/json.logger";
import type { S3ObjectRef } from "@infrastructure/storage/s3/s3-object.interface";
import type { ObjectStorage } from "@infrastructure/storage/s3/s3-storage.service";
import type { IdempotencyService } from "@services/idempotency/idempotency.service";
import { InvalidInputError } from "./invalid-input.error";
import type { ThesisRecord } from "./record.interface";
import { RecordsParser } from "./records.parser";
import type { StaleRejectionCounter } from "./stale-rejection.counter";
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
    private readonly staleRejections: StaleRejectionCounter,
    private readonly storage: ObjectStorage,
    private readonly logger: Logger,
  ) {}

  importFileOnce(object: S3ObjectRef): Promise<void> {
    return this.idempotency.withIdempotency(object, async (logContext) => {
      const theses = this.parseValidTheses(await this.storage.readText(object), logContext);

      if (!theses) return;

      const { accepted, stale } = await this.saveTheses(theses);

      this.logger.info("processed", { ...logContext, size: object.size, accepted, rejectedStale: stale });
    });
  }

  /** Logs invalid records and returns the valid ones; returns null when the file itself is invalid. */
  private parseValidTheses(text: string, logContext: LogFields): ThesisRecord[] | null {
    try {
      const { valid, invalid } = this.recordsParser.parse(text);

      if (invalid.length) {
        this.logger.warn("invalid records skipped", {
          ...logContext,
          count: invalid.length,
          examples: invalid.slice(0, 20),
        });
      }

      return valid;
    } catch (error) {
      if (!(error instanceof InvalidInputError)) {
        throw error;
      }

      this.logger.warn("invalid input file, nothing processed", { ...logContext, reason: error.message });

      return null;
    }
  }

  /** Saves each record unless a newer version is stored, and counts the stale ones. */
  private async saveTheses(theses: ThesisRecord[]): Promise<SaveResult> {
    const result: SaveResult = { accepted: 0, stale: 0 };

    for (const thesis of theses) {
      if (await this.theses.putIfNewer(thesis)) {
        result.accepted++;
      } else {
        result.stale++;
      }
    }

    await this.staleRejections.increment(result.stale);

    return result;
  }
}
