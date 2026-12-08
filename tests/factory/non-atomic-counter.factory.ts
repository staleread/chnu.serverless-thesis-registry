import { GetCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { NonAtomicStaleRejectionCounter } from "@modules/thesis-import/non-atomic-counter.experiment";
import { createRecordingLogger, type RecordingLogger } from "./logger.factory";

export interface NonAtomicCounterScenario {
  item?: Record<string, unknown>;
  readError?: Error;
}

export interface NonAtomicCounterFixture {
  client: DynamoDBDocumentClient;
  logger: RecordingLogger;
  counter: NonAtomicStaleRejectionCounter;
  commands: unknown[];
}

export function createNonAtomicCounterFixture({
  item,
  readError,
}: NonAtomicCounterScenario = {}): NonAtomicCounterFixture {
  const commands: unknown[] = [];
  const logger = createRecordingLogger();

  const client = {
    async send(command: unknown) {
      commands.push(command);
      if (!(command instanceof GetCommand)) return {};
      if (readError) throw readError;
      return { Item: item };
    },
  } as unknown as DynamoDBDocumentClient;

  const counter = new NonAtomicStaleRejectionCounter(client, "table", logger, () => 1000);

  return { client, logger, counter, commands };
}
