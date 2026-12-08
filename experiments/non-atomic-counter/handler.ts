import { epochSeconds } from "@infrastructure/storage/dynamodb/epoch-seconds.util";
import { createThesisImportHandler } from "@modules/thesis-import/thesis-import.handler";
import { NonAtomicStaleRejectionCounter } from "./non-atomic-stale-rejection.counter";

const READ_WRITE_DELAY_MS = 2000;

export const handler = createThesisImportHandler(
  ({ client, tableName, logger }) =>
    new NonAtomicStaleRejectionCounter(client, tableName, logger, epochSeconds, READ_WRITE_DELAY_MS),
);
