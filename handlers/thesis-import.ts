import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { S3Handler } from "aws-lambda";
import { JsonLogger } from "@common/logger/json.logger";
import { IdempotencyRepository } from "@common/storage/dynamodb/idempotency.repository";
import { S3EventParser } from "@common/storage/s3/s3-event.parser";
import { S3StorageService } from "@common/storage/s3/s3-storage.service";
import { loadAppConfig } from "@config/app.config";
import { ThesisImportService } from "@lib/thesis-import";
import { selectStatisticsStore } from "@lib/thesis-import/non-atomic-counter.experiment";
import { ThesisRepository } from "@lib/thesis-import/thesis.repository";

// Built once per execution environment and reused by warm invocations.
const { tableName } = loadAppConfig(process.env);
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const logger = new JsonLogger();
const eventParser = new S3EventParser();

const thesisImportService = new ThesisImportService(
  new IdempotencyRepository(documentClient, tableName),
  new ThesisRepository(documentClient, tableName),
  selectStatisticsStore(process.env, documentClient, tableName, logger),
  new S3StorageService(new S3Client({})),
  logger,
);

export const handler: S3Handler = async (event) => {
  logger.info("s3 event received", { event });

  for (const object of eventParser.parse(event)) {
    await thesisImportService.importFileOnce(object);
  }
};
