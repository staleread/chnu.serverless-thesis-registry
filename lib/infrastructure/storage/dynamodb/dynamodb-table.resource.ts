import {
  DeleteTableCommand,
  DescribeTableCommand,
  GetItemCommand,
  ResourceNotFoundException,
  waitUntilTableNotExists,
  type AttributeValue,
  type DynamoDBClient,
  type GetItemCommandOutput,
} from "@aws-sdk/client-dynamodb";
import { ifExists } from "@infrastructure/aws/if-exists.util";

const DELETE_WAIT_SECONDS = 600;

export class DynamoDbTable {
  constructor(
    private readonly client: DynamoDBClient,
    readonly name: string,
  ) {}

  getItem(key: Record<string, AttributeValue>): Promise<GetItemCommandOutput> {
    return this.client.send(new GetItemCommand({ TableName: this.name, Key: key, ConsistentRead: true }));
  }

  async delete(): Promise<boolean> {
    const described = await ifExists(
      () => this.client.send(new DescribeTableCommand({ TableName: this.name })),
      ResourceNotFoundException,
    );

    if (!described) return false;

    if (described.Table?.TableStatus !== "DELETING") {
      await this.client.send(new DeleteTableCommand({ TableName: this.name }));
    }

    await waitUntilTableNotExists({ client: this.client, maxWaitTime: DELETE_WAIT_SECONDS }, { TableName: this.name });

    return true;
  }
}
