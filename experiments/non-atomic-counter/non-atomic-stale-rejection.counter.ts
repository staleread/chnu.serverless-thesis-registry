// Deliberately loses updates under concurrency: an unconditional read-modify-write.
import { setTimeout } from "node:timers/promises";
import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { epochSeconds, type Clock } from "@infrastructure/storage/dynamodb/epoch-seconds.util";
import type { Logger } from "@infrastructure/logger/json.logger";
import type { StaleRejectionCounter } from "@modules/thesis-import/stale-rejection.counter";

export class NonAtomicStaleRejectionCounter implements StaleRejectionCounter {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly logger: Logger,
    private readonly now: Clock = epochSeconds,
    private readonly delayMs: number = 0,
  ) {}

  async increment(by: number): Promise<void> {
    if (by <= 0) return;

    this.logger.warn("EXPERIMENT: non-atomic rejection counter is active", { count: by, delayMs: this.delayMs });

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
        ExpressionAttributeValues: { ":value": (Item?.rejectedCount ?? 0) + by, ":now": this.now() },
      }),
    );
  }
}
