import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { S3ObjectRef } from "./s3-object.interface";

export interface ObjectStorage {
  readText(object: S3ObjectRef): Promise<string>;
}

export class S3StorageService implements ObjectStorage {
  constructor(private readonly client: S3Client) {}

  async readText({ bucket, key, versionId }: S3ObjectRef): Promise<string> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId ?? undefined }),
    );

    if (!response.Body) {
      throw new Error(`Empty response body for ${bucket}/${key}`);
    }

    return response.Body.transformToString();
  }
}
