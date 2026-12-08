import {
  DeleteFunctionCommand,
  GetFunctionCommand,
  GetFunctionConfigurationCommand,
  InvokeCommand,
  ResourceNotFoundException,
  UpdateFunctionCodeCommand,
  waitUntilFunctionUpdated,
  type GetFunctionCommandOutput,
  type GetFunctionConfigurationCommandOutput,
  type InvokeCommandOutput,
  type LambdaClient,
  type UpdateFunctionCodeCommandOutput,
} from "@aws-sdk/client-lambda";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class LambdaFunction {
  constructor(
    private readonly client: LambdaClient,
    readonly name: string,
  ) {}

  configuration(): Promise<GetFunctionConfigurationCommandOutput> {
    return this.client.send(new GetFunctionConfigurationCommand({ FunctionName: this.name }));
  }

  /** The output carries a presigned `Code.Location`, which must not be logged. */
  details(): Promise<GetFunctionCommandOutput> {
    return this.client.send(new GetFunctionCommand({ FunctionName: this.name }));
  }

  updateCode(zipFile: Uint8Array): Promise<UpdateFunctionCodeCommandOutput> {
    return this.client.send(new UpdateFunctionCodeCommand({ FunctionName: this.name, ZipFile: zipFile }));
  }

  async waitUntilUpdated(maxWaitSeconds: number, abortSignal?: AbortSignal): Promise<void> {
    await waitUntilFunctionUpdated(
      { client: this.client, maxWaitTime: maxWaitSeconds, abortSignal },
      { FunctionName: this.name },
    );
  }

  invokeAsync(payload: Uint8Array): Promise<InvokeCommandOutput> {
    return this.client.send(new InvokeCommand({ FunctionName: this.name, InvocationType: "Event", Payload: payload }));
  }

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
