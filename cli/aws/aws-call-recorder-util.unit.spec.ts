import { createMiddlewareClient } from "@tests/factory/aws-middleware.factory";
import {
  describeAwsError,
  formatAwsJson,
  formatAwsOutput,
  operationName,
  quietly,
  recordAwsCalls,
} from "./aws-call-recorder.util";
import { RunFailure } from "../run/run-failure.util";

describe(operationName, () => {
  it("should name the call by service and operation", () => {
    expect(operationName({ clientName: "DynamoDBClient", commandName: "GetItemCommand" })).toBe("DynamoDB.GetItem");
  });
});

describe(formatAwsJson, () => {
  it.each([
    { case: "a Buffer", value: { ZipFile: Buffer.from("abc") } },
    { case: "a Uint8Array", value: { ZipFile: new Uint8Array([1, 2, 3]) } },
  ])("should show only the size of $case", ({ value }) => {
    expect(formatAwsJson(value)).toBe('{"ZipFile":"<3 bytes>"}');
  });
});

describe(formatAwsOutput, () => {
  it("should indent by four spaces without the response metadata", () => {
    expect(formatAwsOutput({ $metadata: { httpStatusCode: 202 }, StatusCode: 202 })).toBe(
      '{\n    "StatusCode": 202\n}\n',
    );
  });

  it("should print nothing for an empty response", () => {
    expect(formatAwsOutput({ $metadata: {} })).toBe("");
  });
});

describe(describeAwsError, () => {
  it("should word the error like the AWS CLI", () => {
    const error = Object.assign(new Error("User is not authorized"), { name: "AccessDeniedException" });

    expect(describeAwsError("Lambda.GetFunction", error)).toBe(
      "An error occurred (AccessDeniedException) when calling the Lambda.GetFunction operation: User is not authorized",
    );
  });
});

describe(recordAwsCalls, () => {
  let written: string[];
  let echoed: string[];

  beforeEach(() => {
    written = [];
    echoed = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void echoed.push(line));
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => written.push(String(chunk)) > 0);
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => written.push(String(chunk)) > 0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should echo the call", async () => {
    const { client, call } = createMiddlewareClient();

    recordAwsCalls(client);
    await call({ input: { FunctionName: "fn" } });

    expect(echoed).toStrictEqual([
      expect.stringMatching(/\] \$ Lambda\.GetFunctionConfiguration \{"FunctionName":"fn"\}$/),
    ]);
  });

  it("should print the raw output", async () => {
    const { client, call } = createMiddlewareClient();

    recordAwsCalls(client);
    await call({ input: {}, output: { CodeSha256: "sha" } });

    expect(written).toStrictEqual(['{\n    "CodeSha256": "sha"\n}\n']);
  });

  it("should neither echo nor print a quiet call", async () => {
    const { client, call } = createMiddlewareClient();

    recordAwsCalls(client);
    await quietly(() => call({ input: { FunctionName: "fn" }, output: { CodeSha256: "sha" } }));

    expect([...echoed, ...written]).toStrictEqual([]);
  });

  it("should stop the run on a failed call", async () => {
    const { client, call } = createMiddlewareClient();

    recordAwsCalls(client);

    await expect(quietly(() => call({ input: {}, error: new Error("throttled") }))).rejects.toThrow(
      new RunFailure("AWS call 'Lambda.GetFunctionConfiguration' failed (error shown above); stopping"),
    );
  });

  it("should show the error of a quiet call", async () => {
    const { client, call } = createMiddlewareClient();

    recordAwsCalls(client);
    await quietly(() => call({ input: {}, error: new Error("throttled") })).catch(() => undefined);

    expect(written).toStrictEqual([
      "An error occurred (Error) when calling the Lambda.GetFunctionConfiguration operation: throttled\n",
    ]);
  });
});
