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

  async purge(): Promise<boolean> {
    const found = await ifExists(
      () =>
        this.client.send(new GetQueueUrlCommand({ QueueName: this.name, QueueOwnerAWSAccountId: this.ownerAccount })),
      QueueDoesNotExist,
    );

    if (!found?.QueueUrl) return false;

    const { QueueUrl } = found;
    // SQS allows one purge per 60 s; one already in progress empties the queue all the same.
    const result = await ifExists(
      () => this.client.send(new PurgeQueueCommand({ QueueUrl })).then(() => true),
      PurgeQueueInProgress,
    );

    return result ?? true;
  }
}
