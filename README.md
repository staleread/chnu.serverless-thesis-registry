# Thesis registry

## Flow

An S3 upload triggers the Lambda function, which imports thesis records from the JSON file into a DynamoDB table (`TABLE_NAME`). For each object in the event, one at a time:

1. **Claim** the event using an idempotency key (`bucket/key#versionId`, or the ETag if there is no version ID). The event is skipped as a duplicate if it is already completed, or in progress with an unexpired 45 s lease. Failed and expired claims can be taken again. Claims carry a 3-day TTL attribute.
2. **Read and parse** the file, which must be a JSON array. An invalid file is logged and nothing is imported. Invalid records are logged and skipped.
3. **Save** each valid record only if it is new or its `updatedAt` is greater than the stored one. Otherwise it is rejected as stale.
4. **Count** stale rejections with an atomic increment.
5. **Finish** by marking the event `COMPLETED` (including invalid files). On an error, it is marked `FAILED` (best effort) and the error is rethrown, so the invocation fails.

## Known limitations

The rejection counter counts rejected write attempts. If processing fails partway and is retried, records saved by the earlier attempt are rejected again and counted. A failure after the counter is incremented can also count the same rejections twice.
