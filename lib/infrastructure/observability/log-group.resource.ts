import {
  DeleteLogGroupCommand,
  ResourceNotFoundException,
  type CloudWatchLogsClient,
} from "@aws-sdk/client-cloudwatch-logs";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class LogGroup {
  constructor(
    private readonly client: CloudWatchLogsClient,
    readonly name: string,
  ) {}

  /** Returns false when the log group was already gone. */
  async delete(): Promise<boolean> {
    const result = await ifExists(
      () => this.client.send(new DeleteLogGroupCommand({ logGroupName: this.name })),
      ResourceNotFoundException,
    );

    return result !== undefined;
  }
}
