import {
  GetQueueUrlCommand,
  PurgeQueueCommand,
  PurgeQueueInProgress,
  QueueDoesNotExist,
  ReceiveMessageCommand,
  type ReceiveMessageCommandInput,
  type ReceiveMessageCommandOutput,
  type SQSClient,
} from "@aws-sdk/client-sqs";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export type ReceiveOptions = Omit<ReceiveMessageCommandInput, "QueueUrl">;

export class SqsQueue {
  constructor(
    private readonly client: SQSClient,
    readonly name: string,
    private readonly ownerAccount: string,
  ) {}

  /** Receives without deleting: the messages become visible again after the visibility timeout. */
  async receive(options: ReceiveOptions): Promise<ReceiveMessageCommandOutput> {
    return this.client.send(new ReceiveMessageCommand({ QueueUrl: await this.url(), ...options }));
  }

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

  // Built locally rather than with GetQueueUrl, which the deployment user may not be allowed to call.
  private async url(): Promise<string> {
    const region = await this.client.config.region();

    return `https://sqs.${region}.amazonaws.com/${this.ownerAccount}/${this.name}`;
  }
}
