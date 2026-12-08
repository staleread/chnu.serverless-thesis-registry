import type { LogEvent } from "@infrastructure/observability/lambda-log.parser";
import { createLogEvent } from "./log-event.factory";

export interface S3EventScenario {
  bucket?: string;
  key?: string;
  versionId?: string | null;
  eTag?: string | null;
}

export interface S3EventFixture {
  Records: {
    s3: {
      bucket: { name: string };
      object: { key: string; versionId?: string | null; eTag?: string | null; principalId?: string };
    };
    userIdentity: { principalId: string };
    requestParameters: { sourceIPAddress: string };
  }[];
}

export function createS3Event({
  bucket = "test-bucket",
  key = "incoming/batch.json",
  versionId,
  eTag = "etag-1",
}: S3EventScenario = {}): S3EventFixture {
  return {
    Records: [
      {
        s3: {
          bucket: { name: bucket },
          object: { key, ...(versionId !== undefined && { versionId }), ...(eTag !== null && { eTag }) },
        },
        userIdentity: { principalId: "AWS:AIDAEXAMPLE" },
        requestParameters: { sourceIPAddress: "203.0.113.7" },
      },
    ],
  };
}

/** The handler's first log line, with the event as an object or JSON-encoded as a string. */
export function createS3EventReceivedLogEvent(key: string, encodeEvent = false): LogEvent {
  const event = createS3Event({ key });

  return createLogEvent({
    message: JSON.stringify({
      requestId: "r1",
      message: { msg: "s3 event received", event: encodeEvent ? JSON.stringify(event) : event },
    }),
  });
}
