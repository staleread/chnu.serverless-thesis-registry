# Thesis registry

## Flow

An S3 upload triggers the Lambda function, which imports thesis records from the JSON file into a DynamoDB table (`TABLE_NAME`). For each object in the event, one at a time:

1. **Claim** the event using an idempotency key (`bucket/key#versionId`, or the ETag if there is no version ID). The event is skipped as a duplicate if it is already completed, or in progress with an unexpired 45 s lease. Failed and expired claims can be taken again. Claims carry a 3-day TTL attribute.
2. **Read and parse** the file, which must be a JSON array. An invalid file is logged and nothing is imported. Invalid records are logged and skipped.
3. **Save** each valid record only if it is new or its `updatedAt` is greater than the stored one. Otherwise it is rejected as stale.
4. **Count** stale rejections with an atomic increment.
5. **Finish** by marking the event `COMPLETED` (including invalid files). On an error, it is marked `FAILED` (best effort) and the error is rethrown, so the invocation fails.

## Idempotency key

Format: `bucket/key#versionId`, falling back to `bucket/key#eTag`. Example from a test run:

```
chnu-serverless-ratushniak-s3-1/incoming/batch-1-20261129T194848Z.json#379cd629b80f809a754d8a11d967ee18
```

It is stored as `PK = IDEMP#<key>`.

| Component | Why it is needed |
| --- | --- |
| Bucket | The same object key can exist in different buckets. |
| Object key | Identical content under two keys is two separate uploads, and both must be processed. |
| Version ID or eTag | The same key can be overwritten with new content, which must be processed again. |

## Cost of processing 1 million files

TODO

## Resources

| Resource | Name | Notes |
| --- | --- | --- |
| S3 bucket | `chnu-serverless-ratushniak-s3-1` | Input prefix `incoming/` |
| Lambda function | `lab4-master-registry` | Node.js 22, arm64, 512 MB, 30 s timeout, JSON log format, `TABLE_NAME=lab4-db` |
| DynamoDB table | `lab4-db` | Key `PK` (String), provisioned 5/5, TTL on `ttl` |
| Execution role | `lab4-master-registry-role-qo3hhdo9` | |
| Managed IAM policy | See [IAM policy](#iam-policy) | S3 read and DynamoDB writes |
| CloudWatch log group | `/aws/lambda/lab4-master-registry` | |
| S3 event notification | TODO | Expected: `s3:ObjectCreated:*`, prefix `incoming/`, suffix `.json` |
| Failure destination | TODO | No dead-letter queue is set on the function |
| CloudWatch alarms | TODO | The task requires two |
| Deployment IAM user | `serverless-deployer` | Used to upload code and test files |

## IAM policy

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "S3Read",
            "Effect": "Allow",
            "Action": [
                "s3:GetObject",
                "s3:GetObjectVersion"
            ],
            "Resource": [
                "arn:aws:s3:::chnu-serverless-ratushniak-s3-1/incoming/*.json"
            ]
        },
        {
            "Sid": "DynamoUpdates",
            "Effect": "Allow",
            "Action": [
                "dynamodb:PutItem",
                "dynamodb:UpdateItem"
            ],
            "Resource": [
                "arn:aws:dynamodb:us-east-1:551162198290:table/lab4-db"
            ]
        }
    ]
}
```

## Known limitations

The rejection counter counts rejected write attempts. If processing fails partway and is retried, records saved by the earlier attempt are rejected again and counted. A failure after the counter is incremented can also count the same rejections twice.
