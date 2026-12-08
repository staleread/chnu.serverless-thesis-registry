import type { S3Event } from "aws-lambda";
import type { S3ObjectRef } from "./s3-object.interface";

export class S3EventParser {
  parse(event: S3Event): S3ObjectRef[] {
    if (!Array.isArray(event?.Records)) {
      throw new Error("Not an S3 event: 'Records' array is missing");
    }

    return event.Records.map((record, index) => {
      const s3 = record?.s3;

      if (!s3?.bucket?.name || !s3?.object?.key) {
        throw new Error(`Malformed S3 record at index ${index}: bucket name or object key missing`);
      }

      return {
        bucket: s3.bucket.name,
        key: this.decodeKey(s3.object.key),
        eTag: s3.object.eTag ?? null,
        versionId: s3.object.versionId ?? null,
        size: s3.object.size ?? null,
        eventTime: record.eventTime ?? null,
      };
    });
  }

  private decodeKey(rawKey: string): string {
    return decodeURIComponent(rawKey.replace(/\+/g, " "));
  }
}
