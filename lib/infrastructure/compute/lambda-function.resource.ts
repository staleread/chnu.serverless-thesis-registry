import {
  DeleteFunctionCommand,
  GetFunctionConfigurationCommand,
  ResourceNotFoundException,
  type LambdaClient,
} from "@aws-sdk/client-lambda";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class LambdaFunction {
  constructor(
    private readonly client: LambdaClient,
    readonly name: string,
  ) {}

  /** Returns false when the function was already gone. */
  async delete(): Promise<boolean> {
    const found = await ifExists(
      () => this.client.send(new GetFunctionConfigurationCommand({ FunctionName: this.name })),
      ResourceNotFoundException,
    );

    if (!found) return false;

    await this.client.send(new DeleteFunctionCommand({ FunctionName: this.name }));

    return true;
  }
}
