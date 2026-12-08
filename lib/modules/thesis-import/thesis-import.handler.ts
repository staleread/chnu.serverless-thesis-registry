import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { S3Handler } from "aws-lambda";
import { JsonLogger, type Logger } from "@infrastructure/logger/json.logger";
import { S3EventParser } from "@infrastructure/storage/s3/s3-event.parser";
import { S3StorageService } from "@infrastructure/storage/s3/s3-storage.service";
import { loadAppConfig } from "@config/app.config";
import { DynamoDbIdempotencyRepository } from "@services/idempotency/idempotency.repository";
import { IdempotencyService } from "@services/idempotency/idempotency.service";
import type { StaleRejectionCounter } from "./stale-rejection.counter";
import { DynamoDbThesisRepository } from "./thesis.repository";
import { ThesisImportService } from "./thesis-import.service";

export interface StaleRejectionCounterDependencies {
  client: DynamoDBDocumentClient;
  tableName: string;
  logger: Logger;
}

export type StaleRejectionCounterFactory = (dependencies: StaleRejectionCounterDependencies) => StaleRejectionCounter;

export function createThesisImportHandler(createCounter: StaleRejectionCounterFactory): S3Handler {
  const { tableName } = loadAppConfig(process.env);
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const logger = new JsonLogger();
  const eventParser = new S3EventParser();

  const thesisImportService = new ThesisImportService(
    new IdempotencyService(new DynamoDbIdempotencyRepository(client, tableName), logger),
    new DynamoDbThesisRepository(client, tableName),
    createCounter({ client, tableName, logger }),
    new S3StorageService(new S3Client({})),
    logger,
  );

  return async (event) => {
    logger.info("s3 event received", { event });

    for (const object of eventParser.parse(event)) {
      await thesisImportService.importFileOnce(object);
    }
  };
}
