import { UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { epochSeconds, type Clock } from "@infrastructure/storage/dynamodb/epoch-seconds.util";

export interface StaleRejectionCounter {
  increment(by: number): Promise<void>;
}

export class DynamoDbStaleRejectionCounter implements StaleRejectionCounter {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly now: Clock = epochSeconds,
  ) {}

  async increment(by: number): Promise<void> {
    if (by <= 0) return;

    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: "STAT#rejected_updates" },
        UpdateExpression: "ADD rejectedCount :n SET updatedAt = :now",
        ExpressionAttributeValues: { ":n": by, ":now": this.now() },
      }),
    );
  }
}
