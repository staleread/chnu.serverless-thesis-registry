import {
  DeleteTableCommand,
  DescribeTableCommand,
  ResourceNotFoundException,
  waitUntilTableNotExists,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { ifExists } from "@common/aws/if-exists.util";

const DELETE_WAIT_SECONDS = 600;

export class DynamoDbTable {
  constructor(
    private readonly client: DynamoDBClient,
    readonly name: string,
  ) {}

  /** Deletes the table and waits until it is gone. Returns false when it was already gone. */
  async delete(): Promise<boolean> {
    const described = await ifExists(
      () => this.client.send(new DescribeTableCommand({ TableName: this.name })),
      ResourceNotFoundException,
    );

    if (!described) return false;

    if (described.Table?.TableStatus !== "DELETING") {
      await this.client.send(new DeleteTableCommand({ TableName: this.name }));
    }

    await waitUntilTableNotExists(
      { client: this.client, maxWaitTime: DELETE_WAIT_SECONDS },
      { TableName: this.name },
    );

    return true;
  }
}
