import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { JsonLogger } from "./common/logger/json.logger";
import { loadAppConfig } from "./config/app.config";
import { createHandler } from "./handler";
import { IdempotencyRepository } from "./idempotency/idempotency.repository";
import { ThesisRepository } from "./records/thesis.repository";
import { ThesisImportService } from "./records/thesis-import.service";
import { S3StorageService } from "./s3/s3-storage.service";
import { selectStatisticsStore } from "./statistics/non-atomic-counter.experiment";

const { tableName } = loadAppConfig(process.env);
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const logger = new JsonLogger();

const thesisImportService = new ThesisImportService(
  new IdempotencyRepository(documentClient, tableName),
  new ThesisRepository(documentClient, tableName),
  selectStatisticsStore(process.env, documentClient, tableName, logger),
  new S3StorageService(new S3Client({})),
  logger,
);

export const handler = createHandler(thesisImportService, logger);
