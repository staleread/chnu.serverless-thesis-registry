import { DeleteQueueCommand, GetQueueUrlCommand, QueueDoesNotExist, type SQSClient } from "@aws-sdk/client-sqs";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class SqsQueue {
  constructor(
    private readonly client: SQSClient,
    readonly name: string,
    private readonly ownerAccount: string,
  ) {}

  /** Deleting the queue also discards its messages. Returns false when it was already gone. */
  async delete(): Promise<boolean> {
    const found = await ifExists(
      () =>
        this.client.send(new GetQueueUrlCommand({ QueueName: this.name, QueueOwnerAWSAccountId: this.ownerAccount })),
      QueueDoesNotExist,
    );

    if (!found?.QueueUrl) return false;

    const { QueueUrl } = found;
    const result = await ifExists(() => this.client.send(new DeleteQueueCommand({ QueueUrl })), QueueDoesNotExist);

    return result !== undefined;
  }
}
