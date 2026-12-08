import type { LabClient } from "@services/lab-cleanup/lab-resources";

export interface RecordedCall {
  input: object;
  output?: object;
  error?: Error;
}

export type RecordedHandler = (call: RecordedCall) => Promise<{ output: object }>;

type Middleware = (
  next: (args: { input: object }) => Promise<{ output: object }>,
  context: { clientName: string; commandName: string },
) => (args: { input: object }) => Promise<{ output: object }>;

export interface MiddlewareClientFixture {
  client: LabClient;
  /** Runs the added middleware for one call of `LambdaClient` `GetFunctionConfigurationCommand`. */
  call: RecordedHandler;
}

export function createMiddlewareClient(): MiddlewareClientFixture {
  const added: Middleware[] = [];
  const client = { middlewareStack: { add: (middleware: Middleware) => void added.push(middleware) } };

  const call: RecordedHandler = ({ input, output = {}, error }) => {
    const [middleware] = added;

    if (!middleware) throw new Error("no middleware added");

    const next = async (): Promise<{ output: object }> => {
      if (error) throw error;
      return { output };
    };

    return middleware(next, { clientName: "LambdaClient", commandName: "GetFunctionConfigurationCommand" })({ input });
  };

  return { client: client as unknown as LabClient, call };
}
