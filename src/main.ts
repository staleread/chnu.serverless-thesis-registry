import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { S3Handler } from "aws-lambda";
import { JsonLogger } from "./common/logger/json.logger";
import { loadAppConfig } from "./config/app.config";
import { IdempotencyRepository } from "./idempotency/idempotency.repository";
import { ThesisRepository } from "./records/thesis.repository";
import { ThesisImportService } from "./records/thesis-import.service";
import { parseS3Event } from "./s3/s3-event.parser";
import { S3StorageService } from "./s3/s3-storage.service";
import { StatisticsRepository } from "./statistics/statistics.repository";

const { tableName } = loadAppConfig(process.env);
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const thesisImportService = new ThesisImportService(
  new IdempotencyRepository(documentClient, tableName),
  new ThesisRepository(documentClient, tableName),
  new StatisticsRepository(documentClient, tableName),
  new S3StorageService(new S3Client({})),
  new JsonLogger(),
);

export const handler: S3Handler = async (event) => {
  for (const object of parseS3Event(event)) {
    await thesisImportService.importFileOnce(object);
  }
};
