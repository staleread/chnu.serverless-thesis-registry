import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { S3Handler } from "aws-lambda";
import { JsonLogger } from "@infrastructure/logger/json.logger";
import { S3EventParser } from "@infrastructure/storage/s3/s3-event.parser";
import { S3StorageService } from "@infrastructure/storage/s3/s3-storage.service";
import { loadAppConfig } from "@config/app.config";
import { ThesisImportService } from "@modules/thesis-import/thesis-import.service";
import { selectStaleRejectionCounter } from "@modules/thesis-import/non-atomic-counter.experiment";
import { DynamoDbThesisRepository } from "@modules/thesis-import/thesis.repository";
import { DynamoDbIdempotencyRepository } from "@services/idempotency/idempotency.repository";
import { IdempotencyService } from "@services/idempotency/idempotency.service";

// Built once per execution environment and reused by warm invocations.
const { tableName } = loadAppConfig(process.env);
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const logger = new JsonLogger();
const eventParser = new S3EventParser();

const thesisImportService = new ThesisImportService(
  new IdempotencyService(new DynamoDbIdempotencyRepository(documentClient, tableName), logger),
  new DynamoDbThesisRepository(documentClient, tableName),
  selectStaleRejectionCounter(process.env, documentClient, tableName, logger),
  new S3StorageService(new S3Client({})),
  logger,
);

export const handler: S3Handler = async (event) => {
  logger.info("s3 event received", { event });

  for (const object of eventParser.parse(event)) {
    await thesisImportService.importFileOnce(object);
  }
};
