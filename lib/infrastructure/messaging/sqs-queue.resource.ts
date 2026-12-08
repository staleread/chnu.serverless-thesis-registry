import {
  GetQueueUrlCommand,
  PurgeQueueCommand,
  PurgeQueueInProgress,
  QueueDoesNotExist,
  type SQSClient,
} from "@aws-sdk/client-sqs";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class SqsQueue {
  constructor(
    private readonly client: SQSClient,
    readonly name: string,
    private readonly ownerAccount: string,
  ) {}

  /**
   * Deletes all messages and keeps the queue. Returns false when the queue does not exist.
   * SQS allows one purge per 60 s; a purge already in progress counts as done.
   */
  async purge(): Promise<boolean> {
    const found = await ifExists(
      () =>
        this.client.send(new GetQueueUrlCommand({ QueueName: this.name, QueueOwnerAWSAccountId: this.ownerAccount })),
      QueueDoesNotExist,
    );

    if (!found?.QueueUrl) return false;

    const { QueueUrl } = found;
    const result = await ifExists(
      () => this.client.send(new PurgeQueueCommand({ QueueUrl })).then(() => true),
      PurgeQueueInProgress,
    );

    return result ?? true;
  }
}
