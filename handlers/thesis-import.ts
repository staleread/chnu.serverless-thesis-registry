import { DynamoDbStaleRejectionCounter } from "@modules/thesis-import/stale-rejection.counter";
import { createThesisImportHandler } from "@modules/thesis-import/thesis-import.handler";

export const handler = createThesisImportHandler(
  ({ client, tableName }) => new DynamoDbStaleRejectionCounter(client, tableName),
);
