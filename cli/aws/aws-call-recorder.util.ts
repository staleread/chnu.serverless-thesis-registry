import { AsyncLocalStorage } from "node:async_hooks";
import type { LabClient } from "@services/lab-cleanup/lab-resources";
import { log, print, printError } from "../run/output.util";
import { RunFailure } from "../run/run-failure.util";
import { currentSignal, raceAbort } from "../run/run-signal.util";

interface CommandArgs {
  input: object;
}

interface CommandResult {
  output: object;
}

interface CommandContext {
  clientName?: string;
  commandName?: string;
}

type Handler = (args: CommandArgs) => Promise<CommandResult>;
type Middleware = (next: Handler, context: CommandContext) => Handler;

interface InitializeStack {
  add(middleware: Middleware, options: { step: "initialize"; name: string; priority: "high" }): void;
}

const quietScope = new AsyncLocalStorage<boolean>();

/** AWS calls made inside are neither echoed nor printed; errors are still shown. */
export function quietly<T>(work: () => Promise<T>): Promise<T> {
  return quietScope.run(true, work);
}

export function operationName({ clientName = "", commandName = "" }: CommandContext): string {
  return `${clientName.replace(/Client$/, "")}.${commandName.replace(/Command$/, "")}`;
}

export function formatAwsJson(value: unknown, indent?: number): string {
  return JSON.stringify(
    value,
    function (this: Record<string, unknown>, key: string, converted: unknown) {
      const raw = this[key];

      return raw instanceof Uint8Array ? `<${raw.byteLength} bytes>` : converted;
    },
    indent,
  );
}

/** Like the AWS CLI: indented JSON without the response metadata, nothing for an empty response. */
export function formatAwsOutput(output: object): string {
  const { $metadata: _metadata, ...rest } = output as Record<string, unknown>;

  return Object.keys(rest).length > 0 ? `${formatAwsJson(rest, 4)}\n` : "";
}

export function describeAwsError(operation: string, error: unknown): string {
  const { name, message } = error instanceof Error ? error : { name: "Error", message: String(error) };

  return `An error occurred (${name}) when calling the ${operation} operation: ${message}`;
}

/** Echoes every call as `$ Service.Operation {input}` and prints its raw output, like `aws_call` in the bash scripts. */
export function recordAwsCalls(client: LabClient): void {
  (client.middlewareStack as unknown as InitializeStack).add(recordingMiddleware, {
    step: "initialize",
    name: "runTranscriptRecorder",
    priority: "high",
  });
}

const recordingMiddleware: Middleware = (next, context) => async (args) => {
  const operation = operationName(context);
  const shown = !quietScope.getStore();

  if (shown) log(`$ ${operation} ${formatAwsJson(args.input)}`);

  try {
    const result = await raceAbort(next(args));

    if (shown) print(formatAwsOutput(result.output));

    return result;
  } catch (error) {
    if (currentSignal()?.aborted) throw error;

    printError(describeAwsError(operation, error));
    throw new RunFailure(`AWS call '${operation}' failed (error shown above); stopping`, { cause: error });
  }
};
