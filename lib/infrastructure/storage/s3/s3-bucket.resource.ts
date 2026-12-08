import {
  AbortMultipartUploadCommand,
  DeleteObjectsCommand,
  HeadBucketCommand,
  ListMultipartUploadsCommand,
  ListObjectVersionsCommand,
  NoSuchBucket,
  NoSuchUpload,
  NotFound,
  PutObjectCommand,
  type ObjectIdentifier,
  type PutObjectCommandOutput,
  type S3Client,
} from "@aws-sdk/client-s3";
import { ifExists } from "@infrastructure/aws/if-exists.util";

const PAGE_SIZE = 1000;

export interface EmptiedBucket {
  deletedVersions: number;
  abortedUploads: number;
}

/** Every call passes ExpectedBucketOwner, so a same-named bucket of another account is never touched. */
export class S3Bucket {
  constructor(
    private readonly client: S3Client,
    readonly name: string,
    private readonly expectedOwner: string,
  ) {}

  async exists(): Promise<boolean> {
    const result = await ifExists(() => this.client.send(new HeadBucketCommand(this.target())), NotFound, NoSuchBucket);

    return result !== undefined;
  }

  putObject(key: string, body: Uint8Array, contentType: string): Promise<PutObjectCommandOutput> {
    return this.client.send(new PutObjectCommand({ ...this.target(), Key: key, Body: body, ContentType: contentType }));
  }

  async emptyPrefix(prefix: string): Promise<EmptiedBucket> {
    return {
      deletedVersions: await this.deleteAllVersions(prefix),
      abortedUploads: await this.abortMultipartUploads(prefix),
    };
  }

  private async deleteAllVersions(prefix: string): Promise<number> {
    let total = 0;

    for (;;) {
      // One page at a time, always from the beginning: deleted entries drop out of the listing.
      const page = await this.client.send(
        new ListObjectVersionsCommand({ ...this.target(), Prefix: prefix, MaxKeys: PAGE_SIZE }),
      );
      const objects: ObjectIdentifier[] = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]
        .flatMap(({ Key, VersionId }) => (Key ? [{ Key, VersionId }] : []))
        .slice(0, PAGE_SIZE);

      if (objects.length === 0) return total;

      const result = await this.client.send(
        new DeleteObjectsCommand({ ...this.target(), Delete: { Quiet: true, Objects: objects } }),
      );

      // DeleteObjects succeeds even when individual deletions fail.
      if (result.Errors?.length) {
        throw new Error(`some objects could not be deleted: ${JSON.stringify(result.Errors)}`);
      }

      total += objects.length;
    }
  }

  private async abortMultipartUploads(prefix: string): Promise<number> {
    let aborted = 0;
    let keyMarker: string | undefined;
    let uploadIdMarker: string | undefined;

    for (;;) {
      const page = await this.client.send(
        new ListMultipartUploadsCommand({
          ...this.target(),
          Prefix: prefix,
          KeyMarker: keyMarker,
          UploadIdMarker: uploadIdMarker,
        }),
      );

      for (const { Key, UploadId } of page.Uploads ?? []) {
        if (!Key || !UploadId) continue;

        const result = await ifExists(
          () => this.client.send(new AbortMultipartUploadCommand({ ...this.target(), Key, UploadId })),
          NoSuchUpload,
        );

        if (result) aborted++;
      }

      if (!page.IsTruncated) return aborted;

      keyMarker = page.NextKeyMarker;
      uploadIdMarker = page.NextUploadIdMarker;
    }
  }

  private target() {
    return { Bucket: this.name, ExpectedBucketOwner: this.expectedOwner };
  }
}
