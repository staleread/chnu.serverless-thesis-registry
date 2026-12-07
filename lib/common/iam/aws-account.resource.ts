import { GetCallerIdentityCommand, type STSClient } from "@aws-sdk/client-sts";

export class AwsAccount {
  constructor(
    private readonly client: STSClient,
    readonly id: string,
  ) {}

  /** Fails unless the current credentials belong to this account; returns the caller ARN. */
  async assertCaller(): Promise<string> {
    const { Account, Arn } = await this.client.send(new GetCallerIdentityCommand({}));

    if (Account !== this.id) {
      throw new Error(`credentials belong to account ${Account}, expected ${this.id}`);
    }

    return Arn ?? "unknown";
  }
}
