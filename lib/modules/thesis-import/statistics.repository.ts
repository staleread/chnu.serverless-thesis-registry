import { UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { epochSeconds, type Clock } from "@infrastructure/storage/dynamodb/epoch-seconds.util";

export interface StatisticsRepository {
  addStaleRejections(count: number): Promise<void>;
}

export class DynamoDbStatisticsRepository implements StatisticsRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly now: Clock = epochSeconds,
  ) {}

  async addStaleRejections(count: number): Promise<void> {
    if (count <= 0) return;

    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: "STAT#rejected_updates" },
        UpdateExpression: "ADD rejectedCount :n SET updatedAt = :now",
        ExpressionAttributeValues: { ":n": count, ":now": this.now() },
      }),
    );
  }
}
