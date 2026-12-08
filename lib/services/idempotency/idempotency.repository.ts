import { PutCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { tryConditionalWrite } from "@infrastructure/storage/dynamodb/try-conditional-write.util";
import { epochSeconds, type Clock } from "@infrastructure/storage/dynamodb/epoch-seconds.util";

const LEASE_SECONDS = 45;
const TTL_SECONDS = 3 * 24 * 3600;

export type EventStatus = "IN_PROGRESS" | "COMPLETED" | "FAILED";
export type FinalEventStatus = Exclude<EventStatus, "IN_PROGRESS">;

export interface IdempotencyRepository {
  tryClaim(idempotencyKey: string): Promise<boolean>;
  markFinished(idempotencyKey: string, status: FinalEventStatus): Promise<void>;
}

export class DynamoDbIdempotencyRepository implements IdempotencyRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly now: Clock = epochSeconds,
  ) {}

  tryClaim(idempotencyKey: string): Promise<boolean> {
    const now = this.now();

    return tryConditionalWrite(() =>
      this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: `IDEMP#${idempotencyKey}`,
            status: "IN_PROGRESS" satisfies EventStatus,
            startedAt: now,
            leaseUntil: now + LEASE_SECONDS,
            ttl: now + TTL_SECONDS,
          },
          ConditionExpression: "attribute_not_exists(PK) OR #s = :failed OR (#s = :inprogress AND leaseUntil < :now)",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: { ":failed": "FAILED", ":inprogress": "IN_PROGRESS", ":now": now },
        }),
      ),
    );
  }

  async markFinished(idempotencyKey: string, status: FinalEventStatus): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `IDEMP#${idempotencyKey}` },
        UpdateExpression: "SET #s = :s, finishedAt = :t",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":s": status, ":t": this.now() },
      }),
    );
  }
}
