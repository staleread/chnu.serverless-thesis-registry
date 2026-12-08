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

## S3 event structure

The event of a real upload (2026-12-01), as logged by the handler. `principalId` and `sourceIPAddress` are redacted.

```jsonc
{
  "Records": [
    {
      "eventVersion": "2.7",
      "eventSource": "aws:s3",
      "awsRegion": "us-east-1",
      "eventTime": "2026-12-01T06:08:52.113Z", // USED: time
      "eventName": "ObjectCreated:Put",
      "userIdentity": {
        "principalId": "REDACTED"
      },
      "requestParameters": {
        "sourceIPAddress": "REDACTED"
      },
      "responseElements": {
        "x-amz-request-id": "2RGZSE26N2YVAEFC",
        "x-amz-id-2": "gG4sPcGz1/6rAulTa7XNHT/1E7KuPjAGl/Hege20dwc8XSEXguuVyuGK0cxXVXFT76TfxwEIJ4IZe2YbTPMk3gU+nxxQGQ0B"
      },
      "s3": {
        "s3SchemaVersion": "1.0",
        "configurationId": "94c3fac0-cb2a-475d-bfb0-9c66e96a291e",
        "bucket": {
          "name": "chnu-serverless-ratushniak-s3-1", // USED: bucket name
          "ownerIdentity": {
            "principalId": "REDACTED"
          },
          "arn": "arn:aws:s3:::chnu-serverless-ratushniak-s3-1"
        },
        "object": {
          "key": "incoming/exp-a-seed-20261201T060901Z-31188.json", // USED: object key
          "size": 178, // USED: size in bytes
          "eTag": "b5348e68368d14c5dcc562b2b289f2a5", // USED: version: used because there is no versionId
          "sequencer": "006B0E6473E7371E2B"
        }
      }
    }
  ]
}
```

| Used by the code | Path in `Records[]` | Purpose |
| --- | --- | --- |
| Bucket | `s3.bucket.name` | `GetObject` and idempotency key |
| Object key | `s3.object.key` | `GetObject` and idempotency key; URL-decoded first |
| Version | `s3.object.versionId`, else `s3.object.eTag` | Idempotency key; this event has no `versionId` |
| Size | `s3.object.size` | Written to the `processed` log line |
| Time | `eventTime` | Parsed into `eventTime`; the import logic does not use it |

The parser loops over every element of `Records`.

## Cost of processing 1 million files

An estimate. Billed duration and write units per file were measured in the lab runs (see the [experiment log](docs/experiment-log.md)); everything else is assumed. Prices are us-east-1 on-demand list prices, retrieved 2026-12-01 ([sources](#price-sources)).

### Measured values (2026-12-01, small sample)

| Value | Result | Source |
| --- | --- | --- |
| Write units per file | **8 WCU**, for a 5-record file with all records stale | `ConsumedWriteCapacityUnits` = 40 for 5 files, atomic run |
| Billed duration, warm | **197 ms** on average (141, 112, 244, 292 ms) | `REPORT` lines of 4 warm imports with 1-5 records, atomic mode |
| Billed duration, cold start | 1,159 ms on average (1,075 to 1,223 ms, including init) | `REPORT` lines of 5 cold imports with 1-5 records, atomic mode |

Duplicate deliveries (11 and 26 ms) and the runs with the artificial delay are excluded. The estimate uses the warm average, on the assumption that a steady stream of 1M files mostly reuses warm environments.

### Assumptions

None of these values was measured.

| Assumption | Value |
| --- | --- |
| Uploads | Each file is one single-part PUT, one event with one record, and one invocation |
| Records per file | 5 (matching the measured 8 WCU), all valid, each item up to 1 KB |
| Stale records | At least one in every file (one counter update per file) |
| File size | 5 KB |
| Cold starts and throttling | Cold starts are a negligible share of invocations; no DynamoDB throttling |
| Log volume per invocation | 3 KB: logged S3 event ~1.5 KB, `processed` line ~0.5 KB, Lambda platform lines ~1 KB |
| Failures, retries, duplicate deliveries | None |
| Retention | Files, logs and table data are kept for one month; log storage is counted uncompressed |
| Table size | All 5 million record IDs are unique: at most 5 GB of records plus 0.3 GB of idempotency items |
| Processing window | 24 hours, with uploads spread evenly |
| Other | No data transfer charge between S3, Lambda and DynamoDB in one region; the function runs the production bundle, not the non-atomic counter experiment |

### DynamoDB write units

| Write per file | Operation in the code | WCU |
| --- | --- | --- |
| Claim the idempotency key | `PutItem` | 1 |
| Save each record, if newer | 5 conditional `PutItem` | 5 |
| Count stale rejections | `UpdateItem` (skipped when there are none) | 1 |
| Mark the event `COMPLETED` | `UpdateItem` | 1 |
| **Total** | matches the measurement | **8** |

A conditional write that fails still consumes write capacity, so stale records cost the same as accepted ones. A file with no stale records costs 7; each extra record adds at least 1. Items larger than 1 KB cost one more unit per started KB. The code makes no reads, so it consumes no RCU, but provisioned RCU are billed anyway.

1,000,000 files x 8 = **8,000,000 WCU-seconds** = 8,000,000 / 3600 = **2,222 WCU-hours**.

### Throughput: 5 WCU is not enough for a quick run

- At 5 WCU: 8,000,000 / 5 = 1,600,000 s = **444 hours (about 18.5 days)**, or about 0.63 files per second. This ignores burst capacity and assumes uploads are paced to that rate; the pipeline does not pace them itself. Faster uploads cause throttling, longer and failed invocations, and eventually messages in the failure queue.
- Within 24 hours: 8,000,000 / 86,400 = 92.6, so **93 WCU** (2,232 WCU-hours). At a 70% target utilization it would be 133 WCU (3,192 WCU-hours, $2.07).
- Within 1 hour: 2,223 WCU.

At full utilization the write cost is about $1.44 for any window; a longer window only adds idle RCU-hours (5 RCU for 444 hours is $0.29).

### Gross cost (no free allowances)

| Item | Arithmetic | USD |
| --- | --- | --- |
| Lambda requests | 1M x $0.20 per 1M | 0.20 |
| Lambda duration (arm64) | 1M x 0.19725 s x 0.5 GB = 98,625 GB-s x $0.0000133334 | 1.32 |
| S3 PUT | 1M / 1,000 x $0.005 | 5.00 |
| S3 GET | 1M / 1,000 x $0.0004 | 0.40 |
| S3 Standard storage | 1M x 5 KB = 5 GB x $0.023 per GB-month | 0.12 |
| DynamoDB writes | 93 WCU x 24 h = 2,232 x $0.00065 | 1.45 |
| DynamoDB reads | 5 RCU x 24 h = 120 x $0.00013 | 0.02 |
| DynamoDB storage | 5.3 GB x $0.25 per GB-month | 1.33 |
| CloudWatch Logs ingestion (Standard) | 1M x 3 KB = 3 GB x $0.50 | 1.50 |
| CloudWatch Logs storage | 3 GB x $0.03 per GB-month | 0.09 |
| CloudWatch alarms | 2 standard-resolution alarm metrics x $0.10 per month | 0.20 |
| **Total** | computed before rounding the rows | **11.61** |

The capacity rows cover only the 24-hour window, not the table's 5/5 setting for the rest of the month.

If every invocation were a cold start (1,159 ms), duration would be 579,400 GB-s: $7.73 gross, or $2.39 above the free allowance.

### After always-free allowances

This assumes nothing else in the account uses the allowances that month.

| Service | Allowance per month | Remaining USD |
| --- | --- | --- |
| Lambda | 1M requests and 400,000 GB-s | 0.00 (the duration allowance covers an average of up to 0.8 s) |
| DynamoDB | 25 WCU, 25 RCU, 25 GB, per Region, per payer account | 0.00, see below |
| CloudWatch Logs | 5 GB shared by ingestion, archive storage and Logs Insights scans | 0.03 to 0.50 (3 GB + 3 GB is 1 GB over) |
| CloudWatch alarms | 10 alarm metrics | 0.00 |
| S3 | No always-free allowance counted | 5.52 |
| **Total** | | **about 5.55 to 6.02** |

The DynamoDB zero relies on the price list, which states the capacity allowance as 18,600 unit-hours per month (25 units for 744 hours), so 2,232 WCU-hours fit even though the table runs above 25 WCU for a day. This was not confirmed on a bill. If only 25 WCU were free in each hour, the writes would cost (93 - 25) x 24 x $0.00065 = $1.06.

S3 requests are the largest item. Putting more records in each file would reduce the number of S3 requests and invocations, but not the number of record writes.

### Why the lab itself stays within the free tier

Expected usage is taken from section 4.7 of [TASK.md](TASK.md).

| Service | Expected lab usage | Free per month |
| --- | --- | --- |
| Lambda | About 300 invocations | 1M requests, 400,000 GB-s |
| SQS | Tens of messages | 1M requests |
| CloudWatch Logs | Tens of MB | 5 GB |
| CloudWatch alarms | 2 | 10 alarm metrics |
| DynamoDB | Provisioned 5/5, a few MB | 25 WCU, 25 RCU, 25 GB |
| S3 | Up to 100 MB, hundreds of requests | Nothing always free |

- The DynamoDB capacity allowance is for provisioned mode, not on-demand. TASK.md calls the 25/25 limit account-wide; the pricing page says **per Region, per payer account**. Either way it is not per table: other provisioned tables in us-east-1 share it.
- S3 is the exception. The S3 FAQ describes a one-year allowance for new customers (5 GB Standard, 20,000 GET, 2,000 PUT) and, for new customers from July 15, 2025, up to $200 in credits (free plan: 6 months). Both are temporary, and no permanent S3 allowance was found. Which one applies to this account was not checked. TASK.md estimates the lab's S3 cost at about half a cent.

### Price sources

All retrieved 2026-12-01. Some pricing pages load their tables dynamically, so rates were checked against the public AWS Price List files for us-east-1.

| Service | Pricing page | Price list file |
| --- | --- | --- |
| Lambda | [Lambda pricing](https://aws.amazon.com/lambda/pricing/) | [AWSLambda](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/us-east-1/index.json) (published 2026-11-25) |
| S3 | [S3 pricing](https://aws.amazon.com/s3/pricing/), [S3 FAQs](https://aws.amazon.com/s3/faqs/) | [AmazonS3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-1/index.json) (published 2026-11-29) |
| DynamoDB | [Provisioned pricing](https://aws.amazon.com/dynamodb/pricing/provisioned/), [capacity consumption](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/read-write-operations.html) | [AmazonDynamoDB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/us-east-1/index.json) (published 2026-11-25) |
| CloudWatch | [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) | [AmazonCloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/us-east-1/index.json) (published 2026-11-25) |
| SQS (free allowance) | [SQS pricing](https://aws.amazon.com/sqs/pricing/) | |
| Free Tier plans | [AWS Free Tier](https://aws.amazon.com/free/), [Billing guide](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier.html) | |

## Resources

| Resource | Name | Notes |
| --- | --- | --- |
| S3 bucket | `chnu-serverless-ratushniak-s3-1` | Input prefix `incoming/` |
| Lambda function | `lab4-master-registry` | Node.js 22, arm64, 512 MB, 30 s timeout, JSON log format, `TABLE_NAME=lab4-db` |
| DynamoDB table | `lab4-db` | Key `PK` (String), provisioned 5/5, TTL on `ttl` |
| Execution role | `lab4-master-registry-role-qo3hhdo9` | |
| Managed IAM policy | See [IAM policy](#iam-policy) | S3 read, DynamoDB writes, send to the failure queue |
| CloudWatch log group | `/aws/lambda/lab4-master-registry` | |
| S3 event notification | `94c3fac0-cb2a-475d-bfb0-9c66e96a291e` | `s3:ObjectCreated:*`, prefix `incoming/`, suffix `.json`, destination: lab4-master-registry lambda |
| Failure destination | `lab4-failures-queue` | type: Standard, on-failure destination of the Lambda function |
| CloudWatch alarms | `lab4-lambda-errors-alarm`, `lab4-dynamodb-throttles-alarm` | The task requires two |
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
        },
        {
            "Sid": "FailureDestinationSend",
            "Effect": "Allow",
            "Action": [
                "sqs:SendMessage"
            ],
            "Resource": [
                "arn:aws:sqs:us-east-1:551162198290:lab4-failures-queue"
            ]
        }
    ]
}
```

The live policy has not been compared with this JSON.

### Permissions

| Permission | Purpose | Why this resource scope |
| --- | --- | --- |
| `s3:GetObject` | Read the uploaded file (`GetObjectCommand`). | Only `.json` objects under `incoming/` in the input bucket, matching the notification filter. No other prefix or bucket is readable. |
| `s3:GetObjectVersion` | The same call when it names a version: the code passes `VersionId` whenever the event has one. | Same objects as above. |
| `dynamodb:PutItem` | Claim the idempotency key and save records, both with condition expressions. | Only the `lab4-db` table. The code uses no other table or index. |
| `dynamodb:UpdateItem` | Mark an event `COMPLETED` or `FAILED` and increment the stale rejection counter. | Same table. |
| `sqs:SendMessage` | Deliver failed asynchronous events to the on-failure destination. The function code does not call SQS; the Lambda service sends the message using the execution role. | This policy grants `sqs:SendMessage` only on `lab4-failures-queue`, and no receive or delete on it. |

**No delete permission.** The code never deletes an object, an item or a message, so it does not need `s3:DeleteObject`, `dynamodb:DeleteItem` or `sqs:DeleteMessage`. A bug or a compromised dependency therefore cannot use these actions through this policy. Expired idempotency items are removed by DynamoDB TTL, which needs no permission on this role. This does not make the data tamper-proof: `PutItem` and `UpdateItem` can still overwrite items in the table.

**No read or list permissions.** Condition expressions are evaluated by DynamoDB as part of the write, so the normal path needs no `dynamodb:GetItem`. The non-atomic counter experiment (`experiments/non-atomic-counter`, a separate bundle that `pnpm exp:c non-atomic` (`scripts/experiments/exp-c-concurrent.ts`) deploys for the run and then replaces with the original code) does call `GetItem`, which this policy does not allow. It also waits **2000 ms** between the read and the write so that concurrent invocations overlap. The code never lists the bucket, so `s3:ListBucket` is omitted.

**Logging.** This policy contains no CloudWatch Logs permissions. According to TASK.md (section 4.6), a role generated by the console already has basic logging permissions; the other policies attached to this role were not checked.

## Known limitations

The rejection counter counts rejected write attempts. If processing fails partway and is retried, records saved by the earlier attempt are rejected again and counted. A failure after the counter is incremented can also count the same rejections twice.
