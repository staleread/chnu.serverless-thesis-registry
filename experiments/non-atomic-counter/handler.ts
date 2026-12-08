import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { S3Handler } from "aws-lambda";
import { loadAppConfig } from "@config/app.config";
import { JsonLogger } from "@infrastructure/logger/json.logger";
import { epochSeconds } from "@infrastructure/storage/dynamodb/epoch-seconds.util";
import { S3EventParser } from "@infrastructure/storage/s3/s3-event.parser";
import { S3StorageService } from "@infrastructure/storage/s3/s3-storage.service";
import { DynamoDbThesisRepository } from "@modules/thesis-import/thesis.repository";
import { ThesisImportService } from "@modules/thesis-import/thesis-import.service";
import { DynamoDbIdempotencyRepository } from "@services/idempotency/idempotency.repository";
import { IdempotencyService } from "@services/idempotency/idempotency.service";
import { NonAtomicStaleRejectionCounter } from "./non-atomic-stale-rejection.counter";

const READ_WRITE_DELAY_MS = 2000;

const { tableName } = loadAppConfig(process.env);
const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const logger = new JsonLogger();
const eventParser = new S3EventParser();

const thesisImportService = new ThesisImportService(
  new IdempotencyService(new DynamoDbIdempotencyRepository(client, tableName), logger),
  new DynamoDbThesisRepository(client, tableName),
  new NonAtomicStaleRejectionCounter(client, tableName, logger, epochSeconds, READ_WRITE_DELAY_MS),
  new S3StorageService(new S3Client({})),
  logger,
);

export const handler: S3Handler = async (event) => {
  logger.info("s3 event received", { event });

  for (const object of eventParser.parse(event)) {
    await thesisImportService.importFileOnce(object);
  }
};
