import { isObject } from "@infrastructure/json/json.util";
import { type LogEvent } from "@infrastructure/observability/lambda-log.parser";

export interface S3EventRecordLike {
  s3: { bucket: { name: string }; object: { key: string; versionId?: string | null; eTag?: string | null } };
}

export interface S3EventLike {
  Records: S3EventRecordLike[];
}

function objectVersion(record: S3EventRecordLike): string | null | undefined {
  return record.s3.object.versionId ?? record.s3.object.eTag;
}

export function isS3EventForBucket(value: unknown, bucket: string): value is S3EventLike {
  if (!isObject(value) || !Array.isArray(value.Records) || value.Records.length === 0) return false;

  return value.Records.every((record: unknown) => {
    const s3 = isObject(record) && isObject(record.s3) ? record.s3 : {};
    const object = isObject(s3.object) ? s3.object : {};

    return (
      isObject(s3.bucket) &&
      s3.bucket.name === bucket &&
      typeof object.key === "string" &&
      (object.versionId ?? object.eTag) != null
    );
  });
}

/** S3 event keys are form-encoded: `+` is a space, `%XX` a UTF-8 byte. */
export function decodeS3Key(raw: string): string {
  return raw
    .replaceAll("+", " ")
    .replaceAll(/(?:%[0-9a-f]{2})+/gi, (bytes) => Buffer.from(bytes.replaceAll("%", ""), "hex").toString("utf8"));
}

/** Matches buildIdempotencyKey in the function: the configured bucket, the decoded key, versionId or eTag. */
export function idempotencyKeysOf(event: S3EventLike, bucket: string): string[] {
  return event.Records.map((record) => `${bucket}/${decodeS3Key(record.s3.object.key)}#${objectVersion(record)}`);
}

/** Parses JSON, or the first `{...}` span of text with a prefix; anything else is returned unchanged. */
export function tryJson(value: unknown): unknown {
  if (typeof value !== "string") return value;

  for (const candidate of [value, /\{[\s\S]*\}/.exec(value)?.[0]]) {
    if (candidate === undefined) continue;

    try {
      const parsed: unknown = JSON.parse(candidate);

      if (parsed !== null && parsed !== false) return parsed;
    } catch {
      continue;
    }
  }

  return value;
}

export interface ReceivedS3Event {
  line: LogEvent;
  event: Record<string, unknown>;
}

function receivedEvent(line: LogEvent, keyFilter: string): ReceivedS3Event | undefined {
  const outer = tryJson(line.message);

  if (!isObject(outer)) return undefined;

  const inner = tryJson(outer.message);
  const payload = isObject(inner) ? inner : outer;

  if (payload.msg !== "s3 event received") return undefined;

  const event = tryJson(payload.event);

  if (!isObject(event) || !Array.isArray(event.Records)) return undefined;

  const [first] = event.Records as unknown[];
  const s3 = isObject(first) && isObject(first.s3) ? first.s3 : {};
  const key = isObject(s3.object) ? s3.object.key : undefined;

  return typeof key === "string" && key.includes(keyFilter) ? { line, event } : undefined;
}

/**
 * The last "s3 event received" line whose first object key contains the filter. Robust to the payload being
 * nested under .message (JSON log format), at top level, JSON-encoded as a string, or prefixed by text.
 */
export function findReceivedS3Event(lines: LogEvent[], keyFilter: string): ReceivedS3Event | undefined {
  return lines
    .map((line) => receivedEvent(line, keyFilter))
    .filter((match) => match !== undefined)
    .at(-1);
}

const IDENTITY_FIELDS = new Set(["principalId", "sourceIPAddress"]);

/** Saved events are redacted, so that replays do not log the identities again. */
export function redactIdentityFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactIdentityFields);
  if (!isObject(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name,
      IDENTITY_FIELDS.has(name) ? "REDACTED" : redactIdentityFields(field),
    ]),
  );
}

export interface MissingObjectEvent {
  region: string;
  bucket: string;
  key: string;
  eTag: string;
  configurationId: string;
  eventTime: string;
}

export function missingObjectEvent({ region, bucket, key, eTag, configurationId, eventTime }: MissingObjectEvent) {
  return {
    Records: [
      {
        eventVersion: "2.1",
        eventSource: "aws:s3",
        awsRegion: region,
        eventTime,
        eventName: "ObjectCreated:Put",
        s3: {
          s3SchemaVersion: "1.0",
          configurationId,
          bucket: { name: bucket, arn: `arn:aws:s3:::${bucket}` },
          object: { key, size: 1, eTag },
        },
      },
    ],
  };
}
