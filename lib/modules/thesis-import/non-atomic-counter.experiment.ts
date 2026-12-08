// EXPERIMENT-ONLY: deliberately loses updates under concurrency (read-modify-write).
// To remove: delete this file and its spec, and in handlers/thesis-import.ts replace selectStatisticsRepository(...)
// with new DynamoDbStatisticsRepository(documentClient, tableName) (and fix the import).
import { setTimeout } from "node:timers/promises";
import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { epochSeconds, type Clock } from "@infrastructure/storage/dynamodb/epoch-seconds.util";
import type { Logger } from "@infrastructure/logger/json.logger";
import { DynamoDbStatisticsRepository, type StatisticsRepository } from "./statistics.repository";

export class NonAtomicStatisticsRepository implements StatisticsRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly logger: Logger,
    private readonly now: Clock = epochSeconds,
    private readonly delayMs: number = 0,
  ) {}

  async addStaleRejections(count: number): Promise<void> {
    if (count <= 0) return;

    this.logger.warn("EXPERIMENT: non-atomic rejection counter is active", { count, delayMs: this.delayMs });

    const key = { PK: "STAT#rejected_updates" };
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: key, ConsistentRead: true }),
    );

    // Widens the race window so that concurrent invocations reliably overlap.
    if (this.delayMs > 0) await setTimeout(this.delayMs);

    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: key,
        UpdateExpression: "SET rejectedCount = :value, updatedAt = :now",
        ExpressionAttributeValues: { ":value": (Item?.rejectedCount ?? 0) + count, ":now": this.now() },
      }),
    );
  }
}

export function selectStatisticsRepository(
  env: NodeJS.ProcessEnv,
  client: DynamoDBDocumentClient,
  tableName: string,
  logger: Logger,
): StatisticsRepository {
  if (env.EXPERIMENT_NON_ATOMIC_COUNTER !== "true") return new DynamoDbStatisticsRepository(client, tableName);

  const delayMs = Number(env.NON_ATOMIC_DELAY_MS ?? 0);

  if (!Number.isInteger(delayMs) || delayMs < 0) {
    throw new Error("NON_ATOMIC_DELAY_MS must be a non-negative integer");
  }

  return new NonAtomicStatisticsRepository(client, tableName, logger, epochSeconds, delayMs);
}
