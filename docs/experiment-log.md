# Experiment log - Lab 4, Variant 4 ("newest wins")

All commands run from the repository root, one at a time. Each script prints UTC timestamps
and raw AWS output, and saves a transcript to `scripts/.out/<run>/transcript.log`.
That directory is not committed: paste the relevant output into this file.

Prerequisites: the current code is built and deployed; `pnpm install` done; `mise`, `jq`,
GNU `date` available.

## 0. After deployment (before the experiments)

### SCREENSHOT NOW

- [ ] S3 bucket notification configuration (event type, prefix `incoming/`, suffix `.json`, destination function)
- [ ] Alarm `lab4-lambda-errors-alarm` (configuration and state)
- [ ] Alarm `lab4-dynamodb-throttles-alarm` (configuration and state)

## Environment notes

- Code deployed 2026-12-01T06:08:40Z, `CodeSha256` `wT8ylwEM2qSMDoDexF5NHOSOnjz643gnO+nZ8aj7KuM=`.
- The local clock is about 10-11 s ahead of AWS. `[...]` script timestamps are local; log, event and metric times are AWS times. CLI output shows metric timestamps in UTC+02:00.
- `principalId` and `sourceIPAddress` are redacted in script output.

## a. Same event processed twice

### Goal

Show that a repeated delivery of one S3 event is detected by the idempotency key and has no second effect.

### Exact command

```bash
scripts/save-event.sh --upload scripts/.out/events/duplicate.json
scripts/exp-a-duplicate.sh scripts/.out/events/duplicate.json
```

### Raw output

Verbatim excerpts (other lines omitted). Full transcript (not committed): `scripts/.out/save-event-20261201T060901Z-31188/transcript.log`, `scripts/.out/exp-a-20261201T060916Z-17629/transcript.log`.

```text
2026-12-01T06:08:54Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:08:54.641Z","level":"INFO","requestId":"dd58503b-e0cc-4006-b1d4-154618be26e6","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-a-seed-20261201T060901Z-31188.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-a-seed-20261201T060901Z-31188.json#b5348e68368d14c5dcc562b2b289f2a5","size":178,"accepted":1,"rejectedStale":0,"invalid":0}}
[2026-12-01T06:09:22Z] $ mise exec -- aws --region us-east-1 --output json lambda invoke --function-name lab4-master-registry --invocation-type Event --payload fileb:///home/mykola/edu/chnu/cloud/lab-04/repo/scripts/.out/exp-a-20261201T060916Z-17629/event.json /home/mykola/edu/chnu/cloud/lab-04/repo/scripts/.out/exp-a-20261201T060916Z-17629/invoke-1.out 
    "StatusCode": 202
[2026-12-01T06:09:34Z] $ mise exec -- aws --region us-east-1 --output json lambda invoke --function-name lab4-master-registry --invocation-type Event --payload fileb:///home/mykola/edu/chnu/cloud/lab-04/repo/scripts/.out/exp-a-20261201T060916Z-17629/event.json /home/mykola/edu/chnu/cloud/lab-04/repo/scripts/.out/exp-a-20261201T060916Z-17629/invoke-2.out 
    "StatusCode": 202
2026-12-01T06:09:12Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:09:12.765Z","level":"INFO","requestId":"be5ab25f-8ae3-42a2-a198-f3e54af35650","message":{"msg":"duplicate, skipped","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-a-seed-20261201T060901Z-31188.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-a-seed-20261201T060901Z-31188.json#b5348e68368d14c5dcc562b2b289f2a5"}}
2026-12-01T06:09:25Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:09:25.118Z","level":"INFO","requestId":"11d7a363-a80a-4565-84f3-5026a1b12771","message":{"msg":"duplicate, skipped","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-a-seed-20261201T060901Z-31188.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-a-seed-20261201T060901Z-31188.json#b5348e68368d14c5dcc562b2b289f2a5"}}
2026-12-01T06:09:12Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"time":"2026-12-01T06:09:12.781Z","type":"platform.report","record":{"requestId":"be5ab25f-8ae3-42a2-a198-f3e54af35650","metrics":{"durationMs":25.982,"billedDurationMs":26,"memorySizeMB":512,"maxMemoryUsedMB":115},"status":"success"}}
2026-12-01T06:09:25Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"time":"2026-12-01T06:09:25.121Z","type":"platform.report","record":{"requestId":"11d7a363-a80a-4565-84f3-5026a1b12771","metrics":{"durationMs":10.606,"billedDurationMs":11,"memorySizeMB":512,"maxMemoryUsedMB":115},"status":"success"}}
--- IDEMP item after both replays ---
[2026-12-01T06:09:49Z] $ mise exec -- aws --region us-east-1 --output json dynamodb get-item --table-name lab4-db --consistent-read --key \{\"PK\":\{\"S\":\"IDEMP#chnu-serverless-ratushniak-s3-1/incoming/exp-a-seed-20261201T060901Z-31188.json#b5348e68368d14c5dcc562b2b289f2a5\"\}\} 
{
    "Item": {
        "PK": {
            "S": "IDEMP#chnu-serverless-ratushniak-s3-1/incoming/exp-a-seed-20261201T060901Z-31188.json#b5348e68368d14c5dcc562b2b289f2a5"
        },
        "finishedAt": {
            "N": "1796105334"
        },
        "leaseUntil": {
            "N": "1796105379"
        },
        "startedAt": {
            "N": "1796105334"
        },
        "status": {
            "S": "COMPLETED"
        },
        "ttl": {
            "N": "1796364534"
        }
    }
}
```

### Observation

The upload was processed once at 06:08:54Z (`accepted: 1`). Both replays of the saved event (06:09:12Z and 06:09:25Z) logged `duplicate, skipped`, billed 26 ms and 11 ms. The idempotency item stayed `COMPLETED`; `startedAt` and `finishedAt` are the same before and after.

### Explanation

The idempotency key is built from bucket, object key and eTag (the event has no `versionId`), so a replay produces the same key. The conditional `PutItem` of the claim fails for a `COMPLETED` item, and the handler returns before reading the file. `principalId` and `sourceIPAddress` are redacted in the saved event; the code does not use them.

### SCREENSHOT NOW

Nothing for this experiment (screenshots from section 0 only).

## b. Newer file, then older file

### Goal

Show that an older record does not overwrite a newer one and that the rejection is counted.

### Exact command

```bash
scripts/exp-b-newest-wins.sh
```

### Raw output

Verbatim excerpts (other lines omitted). Full transcript (not committed): `scripts/.out/exp-b-20261201T061000Z-23449/transcript.log`.

```text
2026-12-01T06:09:55Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:09:55.939Z","level":"INFO","requestId":"b2bcab0e-4897-41f5-9b59-10937dabf63f","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-b-newer-20261201T061000Z-23449.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-b-newer-20261201T061000Z-23449.json#86ef05b18b6a4d74fc5b2f2bd81568b9","size":382,"accepted":2,"rejectedStale":0,"invalid":0}}
2026-12-01T06:10:13Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:10:13.871Z","level":"INFO","requestId":"3ce95d93-701a-483b-8d06-7772b62adc3d","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-b-older-20261201T061000Z-23449.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-b-older-20261201T061000Z-23449.json#88749b950e8a7536aa44970039a3a580","size":382,"accepted":1,"rejectedStale":1,"invalid":0}}
[2026-12-01T06:10:04Z] rejectedCount = 25
[2026-12-01T06:10:04Z] ===== upload newer.json as incoming/exp-b-newer-20261201T061000Z-23449.json (expected stale rejections: 0) =====
[2026-12-01T06:10:21Z] rejectedCount = 25
[2026-12-01T06:10:21Z] ===== upload older.json as incoming/exp-b-older-20261201T061000Z-23449.json (expected stale rejections: 1) =====
[2026-12-01T06:10:39Z] rejectedCount = 26
[2026-12-01T06:10:39Z] ===== result =====
[2026-12-01T06:10:39Z] stale counter: before=25 after=26 difference=1 expected difference=1
[2026-12-01T06:10:39Z] REC#100 expected to keep updatedAt=1796105400 (newer.json); stored: 1796105400
--- REC#100 after older.json ---
[2026-12-01T06:10:35Z] $ mise exec -- aws --region us-east-1 --output json dynamodb get-item --table-name lab4-db --consistent-read --key \{\"PK\":\{\"S\":\"REC#100\"\}\} 
{
    "Item": {
        "supervisor": {
            "S": "Dr. Bondar"
        },
        "updatedAt": {
            "N": "1796105400"
        },
        "PK": {
            "S": "REC#100"
        },
        "id": {
            "S": "100"
        },
        "abstract": {
            "S": "Abstract for NEWER version"
        },
        "author": {
            "S": "Author 100"
        },
        "title": {
            "S": "NEWER version"
        }
    }
}
```

### Observation

`newer.json`: 2 accepted, 0 stale. `older.json`: 1 accepted (`REC#102`), 1 stale (`REC#100`). `REC#100` still has the title `NEWER version` and `updatedAt` 1796105400. The counter went from 25 to 26, as expected. `REC#102` already existed from an earlier run with a still older `updatedAt` (1795978810), so it was updated.

### Explanation

Each record is written with the condition `attribute_not_exists(PK) OR updatedAt < :new_updatedAt`, evaluated by DynamoDB as part of the write. The older `REC#100` fails the condition and is added to the counter with `ADD`.

### SCREENSHOT NOW

Nothing required by TASK.md section 7 for this experiment.

## c1. Five concurrent uploads, atomic ADD

### Goal

Show that the rejection counter is exact under concurrent invocations when updated with `ADD`.

### Exact command

```bash
scripts/exp-c-concurrent.sh atomic
```

### Raw output

Verbatim excerpts (other lines omitted). Full transcript (not committed): `scripts/.out/exp-c-atomic-20261201T061050Z-17027/transcript.log`.

```text
[2026-12-01T06:11:13Z] rejectedCount = 26
[2026-12-01T06:11:13Z] EXPECTED counter after the uploads: 26 + 5 files * 5 records = 51
[2026-12-01T06:11:40Z] rejectedCount = 51
[2026-12-01T06:11:40Z] log statistics: {"processed":5,"rejectedStaleLogged":25,"failedAttempts":0,"nonAtomicWarnings":0,"accessDenied":0,"getItemDenied":0}
[2026-12-01T06:11:40Z] counter before=26 expected=51 actual=51
[2026-12-01T06:14:51Z] counter before=26 expected=51 actual=51 difference=0 stats={"processed":5,"rejectedStaleLogged":25,"failedAttempts":0,"nonAtomicWarnings":0,"accessDenied":0,"getItemDenied":0}
[2026-12-01T06:11:13Z] start put-object incoming/exp-c-atomic-20261201T061050Z-17027-1.json
[2026-12-01T06:11:13Z] start put-object incoming/exp-c-atomic-20261201T061050Z-17027-2.json
[2026-12-01T06:11:13Z] start put-object incoming/exp-c-atomic-20261201T061050Z-17027-3.json
[2026-12-01T06:11:13Z] start put-object incoming/exp-c-atomic-20261201T061050Z-17027-4.json
[2026-12-01T06:11:13Z] start put-object incoming/exp-c-atomic-20261201T061050Z-17027-5.json
2026-12-01T06:11:05Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"timestamp":"2026-12-01T06:11:05.237Z","level":"INFO","requestId":"d51cc4d7-1256-4c73-978f-f7a77d33e17d","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-atomic-20261201T061050Z-17027-2.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-atomic-20261201T061050Z-17027-2.json#0675bbbef48c0bc09f4689fda5bb9674","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]9c0626ba8683417db9a7981f0ffe6ec8 {"timestamp":"2026-12-01T06:11:06.114Z","level":"INFO","requestId":"47e59795-7f60-4906-b794-0823366aac3c","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-atomic-20261201T061050Z-17027-4.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-atomic-20261201T061050Z-17027-4.json#5ec21dd0ccff345b02a3bf580faee0c7","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]54f1289af5fe42f3925109d0f5e25e9b {"timestamp":"2026-12-01T06:11:06.245Z","level":"INFO","requestId":"ba7c4746-b4ad-412e-9935-2cf9ba2469fd","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-atomic-20261201T061050Z-17027-5.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-atomic-20261201T061050Z-17027-5.json#50a436ee7aa5746a284be23856394749","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]19edbcb4db4743c1a9d48dc2669b62a3 {"timestamp":"2026-12-01T06:11:06.247Z","level":"INFO","requestId":"170920fb-0d72-42b0-8f20-ccd1c11a3abd","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-atomic-20261201T061050Z-17027-1.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-atomic-20261201T061050Z-17027-1.json#5dc480352709672148754685e5831be2","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]c557fec557344a23b7e4adaea01c7444 {"timestamp":"2026-12-01T06:11:06.298Z","level":"INFO","requestId":"eeaaab5b-977a-481a-9cfa-a6bd14e29139","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-atomic-20261201T061050Z-17027-3.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-atomic-20261201T061050Z-17027-3.json#6d051d4d33e9f11187651bf6cf803765","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:10:43Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"time":"2026-12-01T06:10:43.841Z","type":"platform.report","record":{"requestId":"b4c4f8c0-e78d-4297-87b4-c26b882f3ec3","metrics":{"durationMs":243.951,"billedDurationMs":244,"memorySizeMB":512,"maxMemoryUsedMB":118},"status":"success"}}
2026-12-01T06:11:05Z 2026/12/01/lab4-master-registry[$LATEST]adf3e9cf24ec40359c2378c7ae9a1a56 {"time":"2026-12-01T06:11:05.245Z","type":"platform.report","record":{"requestId":"d51cc4d7-1256-4c73-978f-f7a77d33e17d","metrics":{"durationMs":291.679,"billedDurationMs":292,"memorySizeMB":512,"maxMemoryUsedMB":118},"status":"success"}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]9c0626ba8683417db9a7981f0ffe6ec8 {"time":"2026-12-01T06:11:06.155Z","type":"platform.report","record":{"requestId":"47e59795-7f60-4906-b794-0823366aac3c","metrics":{"durationMs":643.013,"billedDurationMs":1075,"memorySizeMB":512,"maxMemoryUsedMB":116,"initDurationMs":431.333},"status":"success"}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]19edbcb4db4743c1a9d48dc2669b62a3 {"time":"2026-12-01T06:11:06.288Z","type":"platform.report","record":{"requestId":"170920fb-0d72-42b0-8f20-ccd1c11a3abd","metrics":{"durationMs":678.067,"billedDurationMs":1184,"memorySizeMB":512,"maxMemoryUsedMB":119,"initDurationMs":505.83},"status":"success"}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]54f1289af5fe42f3925109d0f5e25e9b {"time":"2026-12-01T06:11:06.290Z","type":"platform.report","record":{"requestId":"ba7c4746-b4ad-412e-9935-2cf9ba2469fd","metrics":{"durationMs":695.431,"billedDurationMs":1212,"memorySizeMB":512,"maxMemoryUsedMB":110,"initDurationMs":515.829},"status":"success"}}
2026-12-01T06:11:06Z 2026/12/01/lab4-master-registry[$LATEST]c557fec557344a23b7e4adaea01c7444 {"time":"2026-12-01T06:11:06.339Z","type":"platform.report","record":{"requestId":"eeaaab5b-977a-481a-9cfa-a6bd14e29139","metrics":{"durationMs":697.899,"billedDurationMs":1223,"memorySizeMB":512,"maxMemoryUsedMB":112,"initDurationMs":525.048},"status":"success"}}
--- CloudWatch, period 60 s ---
ConsumedWriteCapacityUnits  2026-12-01T08:11:00+02:00  Sum=40.0
Invocations  2026-12-01T08:11:00+02:00  Sum=5.0
ConcurrentExecutions  2026-12-01T08:11:00+02:00  Maximum=5.0
Errors  2026-12-01T08:11:00+02:00  Sum=0.0
Throttles  2026-12-01T08:11:00+02:00  Sum=0.0
WriteThrottleEvents  Datapoints: []
ReadThrottleEvents  Datapoints: []
ThrottledRequests (PutItem)  Datapoints: []
ThrottledRequests (UpdateItem)  Datapoints: []
ThrottledRequests (GetItem)  Datapoints: []
```

### Observation

| Counter before | Expected | Actual | Difference | Failed attempts | Throttles |
| --- | --- | --- | --- | --- | --- |
| 26 | 51 | 51 | 0 | 0 | 0 |

All five files were processed on the first attempt, each with `rejectedStale: 5`. `ConcurrentExecutions` reached 5; four of the five parallel invocations were cold starts. The table consumed 40 WCU in the 06:11 UTC minute (8 per file). No errors, no Lambda throttles, and no throttle datapoints for the table. (The report lines above include the seed invocation.)

### Explanation

`ADD` performs the increment inside DynamoDB, so concurrent updates of the same item are applied one after another and none is lost. 8 WCU per file = claim 1 + 5 conditional writes (rejected writes also consume capacity) + counter 1 + completion 1.

### SCREENSHOT NOW

Note the UTC time range printed by the script (the `scripts/metrics.sh` line).

- [ ] Graph of `ConsumedWriteCapacityUnits` (table `lab4-db`), period 1 minute, statistic Sum
- [ ] Graph of `Invocations` (function `lab4-master-registry`), period 1 minute, statistic Sum
- [ ] Graph of `ConcurrentExecutions` (function `lab4-master-registry`), period 1 minute, statistic Max

## c2. Five concurrent uploads, non-atomic read-modify-write

### Goal

Show what happens to the same counter when it is read, incremented in code and written back.

**Artificial delay:** the non-atomic counter waits `NON_ATOMIC_DELAY_MS=2000` ms between the read
and the write, so that the invocations overlap. The code default is 0; the atomic path has no delay.
`dynamodb:GetItem` on `lab4-db` was added to the role temporarily for this experiment and removed afterwards (reported by the account owner; not checked by the scripts).

### Exact command

```bash
scripts/exp-c-concurrent.sh non-atomic
# Afterwards the variables were removed in the console and checked with get-function-configuration (06:58:45Z: only TABLE_NAME).
```

### Raw output

**First attempt**, 2026-12-01 06:14:57Z: blocked before any upload.

```text
[2026-12-01T06:14:58Z] original configuration:
[2026-12-01T06:14:58Z] TABLE_NAME=lab4-db EXPERIMENT_NON_ATOMIC_COUNTER=<absent> NON_ATOMIC_DELAY_MS=<absent> (other variables, not shown: 0) => counter mode: atomic
[2026-12-01T06:14:58Z] $ aws lambda update-function-configuration --function-name lab4-master-registry --environment file://<temp file>
aws: [ERROR]: An error occurred (AccessDeniedException) when calling the UpdateFunctionConfiguration operation: User: arn:aws:iam::551162198290:user/serverless-deployer is not authorized to perform: lambda:UpdateFunctionConfiguration on resource: arn:aws:lambda:us-east-1:551162198290:function:lab4-master-registry because no identity-based policy allows the lambda:UpdateFunctionConfiguration action
[2026-12-01T06:14:59Z] ERROR: update-function-configuration failed (error shown above)
[2026-12-01T06:14:59Z] ===== restore the original Lambda environment =====
[2026-12-01T06:15:01Z] environment already equals the original
[2026-12-01T06:15:01Z] TABLE_NAME=lab4-db EXPERIMENT_NON_ATOMIC_COUNTER=<absent> NON_ATOMIC_DELAY_MS=<absent> (other variables, not shown: 0) => counter mode: atomic
[2026-12-01T06:15:01Z] finished with exit code 1; transcript: /home/mykola/edu/chnu/cloud/lab-04/repo/scripts/.out/exp-c-non-atomic-20261201T061457Z-2818/transcript.log
```

**Second attempt**, 2026-12-01 06:26:12Z. Both variables were set in the console, so the script changed no configuration. Verbatim excerpts; full transcript (not committed): `scripts/.out/exp-c-non-atomic-20261201T062612Z-3807/transcript.log`.

```text
[2026-12-01T06:26:13Z] TABLE_NAME=lab4-db EXPERIMENT_NON_ATOMIC_COUNTER=true NON_ATOMIC_DELAY_MS=2000 (other variables, not shown: 0) => counter mode: non-atomic
[2026-12-01T06:26:14Z] verified: function is in non-atomic mode
[2026-12-01T06:27:13Z] rejectedCount = 51
[2026-12-01T06:27:13Z] EXPECTED counter after the uploads: 51 + 5 files * 5 records = 76
[2026-12-01T06:27:39Z] rejectedCount = 56
[2026-12-01T06:27:39Z] log statistics: {"processed":5,"rejectedStaleLogged":25,"failedAttempts":0,"nonAtomicWarnings":5,"accessDenied":0,"getItemDenied":0}
[2026-12-01T06:27:39Z] counter before=51 expected=76 actual=56
[2026-12-01T06:27:40Z] TABLE_NAME=lab4-db EXPERIMENT_NON_ATOMIC_COUNTER=true NON_ATOMIC_DELAY_MS=2000 (other variables, not shown: 0) => counter mode: non-atomic
[2026-12-01T06:30:49Z] counter before=51 expected=76 actual=56 difference=20 stats={"processed":5,"rejectedStaleLogged":25,"failedAttempts":0,"nonAtomicWarnings":5,"accessDenied":0,"getItemDenied":0}
[2026-12-01T06:27:13Z] start put-object incoming/exp-c-non-atomic-20261201T062612Z-3807-1.json
[2026-12-01T06:27:13Z] start put-object incoming/exp-c-non-atomic-20261201T062612Z-3807-2.json
[2026-12-01T06:27:13Z] start put-object incoming/exp-c-non-atomic-20261201T062612Z-3807-3.json
[2026-12-01T06:27:13Z] start put-object incoming/exp-c-non-atomic-20261201T062612Z-3807-4.json
[2026-12-01T06:27:13Z] start put-object incoming/exp-c-non-atomic-20261201T062612Z-3807-5.json
2026-12-01T06:27:05Z 2026/12/01/lab4-master-registry[$LATEST]7c082d6ff47e4507b3f889fbac1d411c {"timestamp":"2026-12-01T06:27:05.047Z","level":"WARN","requestId":"4347ad87-8fac-4b9d-a9bf-e9882bd3e198","message":{"msg":"EXPERIMENT: non-atomic rejection counter is active","count":5,"delayMs":2000}}
2026-12-01T06:27:06Z 2026/12/01/lab4-master-registry[$LATEST]15bbfc10e9ec466ea895c8813e7c48b6 {"timestamp":"2026-12-01T06:27:06.029Z","level":"WARN","requestId":"7e274dc5-d659-4346-9a18-9e73b41e14ea","message":{"msg":"EXPERIMENT: non-atomic rejection counter is active","count":5,"delayMs":2000}}
2026-12-01T06:27:06Z 2026/12/01/lab4-master-registry[$LATEST]810e800f33df4d7895df1a795aa21a68 {"timestamp":"2026-12-01T06:27:06.069Z","level":"WARN","requestId":"4292c129-f431-42e1-8c5d-3d78b359d728","message":{"msg":"EXPERIMENT: non-atomic rejection counter is active","count":5,"delayMs":2000}}
2026-12-01T06:27:06Z 2026/12/01/lab4-master-registry[$LATEST]172e0c9534b14549a50321ed30c3d153 {"timestamp":"2026-12-01T06:27:06.158Z","level":"WARN","requestId":"343e7378-e200-485e-a97e-7c218d03ef85","message":{"msg":"EXPERIMENT: non-atomic rejection counter is active","count":5,"delayMs":2000}}
2026-12-01T06:27:06Z 2026/12/01/lab4-master-registry[$LATEST]5b693ebcb99a4a548566f60dddc526bb {"timestamp":"2026-12-01T06:27:06.166Z","level":"WARN","requestId":"e8d93075-9dad-420e-b46b-075c14235f63","message":{"msg":"EXPERIMENT: non-atomic rejection counter is active","count":5,"delayMs":2000}}
2026-12-01T06:27:07Z 2026/12/01/lab4-master-registry[$LATEST]7c082d6ff47e4507b3f889fbac1d411c {"timestamp":"2026-12-01T06:27:07.071Z","level":"INFO","requestId":"4347ad87-8fac-4b9d-a9bf-e9882bd3e198","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-non-atomic-20261201T062612Z-3807-4.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-non-atomic-20261201T062612Z-3807-4.json#0f5c47839b86086a2a4cec4e376e2108","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]15bbfc10e9ec466ea895c8813e7c48b6 {"timestamp":"2026-12-01T06:27:08.065Z","level":"INFO","requestId":"7e274dc5-d659-4346-9a18-9e73b41e14ea","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-non-atomic-20261201T062612Z-3807-1.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-non-atomic-20261201T062612Z-3807-1.json#b1461ea9fe67e5e37f3037cbd5869814","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]810e800f33df4d7895df1a795aa21a68 {"timestamp":"2026-12-01T06:27:08.110Z","level":"INFO","requestId":"4292c129-f431-42e1-8c5d-3d78b359d728","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-non-atomic-20261201T062612Z-3807-3.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-non-atomic-20261201T062612Z-3807-3.json#e01f80bdf924a5072109fa12f66cf648","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]172e0c9534b14549a50321ed30c3d153 {"timestamp":"2026-12-01T06:27:08.200Z","level":"INFO","requestId":"343e7378-e200-485e-a97e-7c218d03ef85","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-non-atomic-20261201T062612Z-3807-5.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-non-atomic-20261201T062612Z-3807-5.json#be85265fb73c9e4da5365a3d3e356cd2","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]5b693ebcb99a4a548566f60dddc526bb {"timestamp":"2026-12-01T06:27:08.220Z","level":"INFO","requestId":"e8d93075-9dad-420e-b46b-075c14235f63","message":{"msg":"processed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-c-non-atomic-20261201T062612Z-3807-2.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-c-non-atomic-20261201T062612Z-3807-2.json#790762c9dc7758e74c1044e63918daa9","size":778,"accepted":0,"rejectedStale":5,"invalid":0}}
2026-12-01T06:26:06Z 2026/12/01/lab4-master-registry[$LATEST]7c082d6ff47e4507b3f889fbac1d411c {"time":"2026-12-01T06:26:06.983Z","type":"platform.report","record":{"requestId":"7804ce3e-485c-44df-b97e-919bb723f317","metrics":{"durationMs":633.328,"billedDurationMs":1155,"memorySizeMB":512,"maxMemoryUsedMB":114,"initDurationMs":520.968},"status":"success"}}
2026-12-01T06:27:07Z 2026/12/01/lab4-master-registry[$LATEST]7c082d6ff47e4507b3f889fbac1d411c {"time":"2026-12-01T06:27:07.084Z","type":"platform.report","record":{"requestId":"4347ad87-8fac-4b9d-a9bf-e9882bd3e198","metrics":{"durationMs":2286.015,"billedDurationMs":2287,"memorySizeMB":512,"maxMemoryUsedMB":116},"status":"success"}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]15bbfc10e9ec466ea895c8813e7c48b6 {"time":"2026-12-01T06:27:08.104Z","type":"platform.report","record":{"requestId":"7e274dc5-d659-4346-9a18-9e73b41e14ea","metrics":{"durationMs":2632.032,"billedDurationMs":3174,"memorySizeMB":512,"maxMemoryUsedMB":115,"initDurationMs":541.891},"status":"success"}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]810e800f33df4d7895df1a795aa21a68 {"time":"2026-12-01T06:27:08.132Z","type":"platform.report","record":{"requestId":"4292c129-f431-42e1-8c5d-3d78b359d728","metrics":{"durationMs":2679.684,"billedDurationMs":3168,"memorySizeMB":512,"maxMemoryUsedMB":119,"initDurationMs":487.607},"status":"success"}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]172e0c9534b14549a50321ed30c3d153 {"time":"2026-12-01T06:27:08.222Z","type":"platform.report","record":{"requestId":"343e7378-e200-485e-a97e-7c218d03ef85","metrics":{"durationMs":2712.193,"billedDurationMs":3290,"memorySizeMB":512,"maxMemoryUsedMB":121,"initDurationMs":577.328},"status":"success"}}
2026-12-01T06:27:08Z 2026/12/01/lab4-master-registry[$LATEST]5b693ebcb99a4a548566f60dddc526bb {"time":"2026-12-01T06:27:08.259Z","type":"platform.report","record":{"requestId":"e8d93075-9dad-420e-b46b-075c14235f63","metrics":{"durationMs":2698.516,"billedDurationMs":3281,"memorySizeMB":512,"maxMemoryUsedMB":125,"initDurationMs":582.343},"status":"success"}}
--- CloudWatch, period 60 s ---
ConsumedWriteCapacityUnits  2026-12-01T08:27:00+02:00  Sum=40.0
Invocations  2026-12-01T08:27:00+02:00  Sum=5.0
ConcurrentExecutions  2026-12-01T08:27:00+02:00  Maximum=5.0
Errors  2026-12-01T08:27:00+02:00  Sum=0.0
Throttles  2026-12-01T08:27:00+02:00  Sum=0.0
WriteThrottleEvents  Datapoints: []
ReadThrottleEvents  Datapoints: []
ThrottledRequests (PutItem)  Datapoints: []
ThrottledRequests (UpdateItem)  Datapoints: []
ThrottledRequests (GetItem)  Datapoints: []
```

### Observation

| Counter before | Expected | Actual | Difference | Failed attempts | Throttles |
| --- | --- | --- | --- | --- | --- |
| 51 | 76 | 56 | 20 | 0 | 0 |

The first attempt failed because the deployment user is not allowed `lambda:UpdateFunctionConfiguration`. In the second attempt all five files were processed on the first try, each logged `rejectedStale: 5` and the non-atomic warning, but the counter grew by only 5 (51 to 56) instead of 25: **20 rejections (four of five updates) were lost**. `ConcurrentExecutions` reached 5, the table consumed 40 WCU in the 06:27 UTC minute, with no errors and no throttle datapoints. The result differed from the expected value, so no rerun was needed.

### Explanation

All five invocations reached the counter between 06:27:05.047Z and 06:27:06.166Z, a spread of about 1.1 s, which is shorter than the 2000 ms wait between read and write. So each read the same old value (51) and wrote 51 + 5, overwriting the others. Every write succeeded and nothing was logged as an error, so the loss is visible only by comparing the counter with the expected value. The delay is artificial and makes the race reliable; without it the same race exists but may not show.

### SCREENSHOT NOW

- [ ] Graph of `ConsumedWriteCapacityUnits`, period 1 minute, statistic Sum
- [ ] Graph of `Invocations`, period 1 minute, statistic Sum
- [ ] Graph of `ConcurrentExecutions`, period 1 minute, statistic Max
- [ ] Failure queue and alarm state, only if this run produced failures (take these before running d)

## d. Forced failure and the failure destination

### Goal

Show that an event which keeps failing is retried and then ends up in `lab4-failures-queue`.

### Exact command

```bash
scripts/exp-d-failure.sh
scripts/alarms.sh   # a few minutes later
```

### Raw output

Verbatim excerpts (other lines omitted). Full transcript (not committed): `scripts/.out/exp-d-20261201T065856Z-17619/transcript.log`.

```text
[2026-12-01T06:58:57Z] ===== async invoke =====
    "StatusCode": 202
[2026-12-01T06:59:09Z] failed attempts logged: 1
[2026-12-01T07:00:09Z] failed attempts logged: 2
[2026-12-01T07:02:17Z] failed attempts logged: 3
2026-12-01T06:58:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"timestamp":"2026-12-01T06:58:48.506Z","level":"ERROR","requestId":"9601c1d9-319d-4d00-b84e-df892433c810","message":{"msg":"processing failed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-d-missing-20261201T065856Z-17619.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-d-missing-20261201T065856Z-17619.json#0cfa7abba80ac086787a4cb56a55c987","error":"AccessDenied","reason":"User: arn:aws:sts::551162198290:assumed-role/lab4-master-registry-role-qo3hhdo9/lab4-master-registry is not authorized to perform: s3:ListBucket on resource: \"arn:aws:s3:::chnu-serverless-ratushniak-s3-1\" because no identity-based policy allows the s3:ListBucket action"}}
2026-12-01T06:59:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"timestamp":"2026-12-01T06:59:48.902Z","level":"ERROR","requestId":"9601c1d9-319d-4d00-b84e-df892433c810","message":{"msg":"processing failed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-d-missing-20261201T065856Z-17619.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-d-missing-20261201T065856Z-17619.json#0cfa7abba80ac086787a4cb56a55c987","error":"AccessDenied","reason":"User: arn:aws:sts::551162198290:assumed-role/lab4-master-registry-role-qo3hhdo9/lab4-master-registry is not authorized to perform: s3:ListBucket on resource: \"arn:aws:s3:::chnu-serverless-ratushniak-s3-1\" because no identity-based policy allows the s3:ListBucket action"}}
2026-12-01T07:01:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"timestamp":"2026-12-01T07:01:48.260Z","level":"ERROR","requestId":"9601c1d9-319d-4d00-b84e-df892433c810","message":{"msg":"processing failed","bucket":"chnu-serverless-ratushniak-s3-1","key":"incoming/exp-d-missing-20261201T065856Z-17619.json","idemKey":"chnu-serverless-ratushniak-s3-1/incoming/exp-d-missing-20261201T065856Z-17619.json#0cfa7abba80ac086787a4cb56a55c987","error":"AccessDenied","reason":"User: arn:aws:sts::551162198290:assumed-role/lab4-master-registry-role-qo3hhdo9/lab4-master-registry is not authorized to perform: s3:ListBucket on resource: \"arn:aws:s3:::chnu-serverless-ratushniak-s3-1\" because no identity-based policy allows the s3:ListBucket action"}}
2026-12-01T06:58:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"time":"2026-12-01T06:58:48.563Z","type":"platform.report","record":{"requestId":"9601c1d9-319d-4d00-b84e-df892433c810","metrics":{"durationMs":439.142,"billedDurationMs":892,"memorySizeMB":512,"maxMemoryUsedMB":119,"initDurationMs":451.977},"status":"success"}}
2026-12-01T06:59:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"time":"2026-12-01T06:59:48.920Z","type":"platform.report","record":{"requestId":"9601c1d9-319d-4d00-b84e-df892433c810","metrics":{"durationMs":174.168,"billedDurationMs":175,"memorySizeMB":512,"maxMemoryUsedMB":122},"status":"success"}}
2026-12-01T07:01:48Z 2026/12/01/lab4-master-registry[$LATEST]1704a091d7aa48c89cbac8f815b82fac {"time":"2026-12-01T07:01:48.280Z","type":"platform.report","record":{"requestId":"9601c1d9-319d-4d00-b84e-df892433c810","metrics":{"durationMs":203.093,"billedDurationMs":204,"memorySizeMB":512,"maxMemoryUsedMB":122},"status":"success"}}
--- alarm states before / after ---
  lab4-dynamodb-throttles-alarm: OK (since 2026-12-01T00:52:49.558000+02:00)
  lab4-lambda-errors-alarm: OK (since 2026-11-30T23:52:28.258000+02:00)
  lab4-dynamodb-throttles-alarm: OK (since 2026-12-01T00:52:49.558000+02:00)
  lab4-lambda-errors-alarm: ALARM (since 2026-12-01T08:59:28.260000+02:00)
--- message received from lab4-failures-queue (decoded body, stack trace removed) ---
{
  "version": "1.0",
  "timestamp": "2026-12-01T07:01:48.409Z",
  "requestContext": {
    "requestId": "9601c1d9-319d-4d00-b84e-df892433c810",
    "functionArn": "arn:aws:lambda:us-east-1:551162198290:function:lab4-master-registry:$LATEST",
    "condition": "RetriesExhausted",
    "approximateInvokeCount": 3
  },
  "requestPayload": {
    "Records": [
      {
        "eventVersion": "2.1",
        "eventSource": "aws:s3",
        "awsRegion": "us-east-1",
        "eventTime": "2026-12-01T06:58:56.000Z",
        "eventName": "ObjectCreated:Put",
        "s3": {
          "s3SchemaVersion": "1.0",
          "configurationId": "94c3fac0-cb2a-475d-bfb0-9c66e96a291e",
          "bucket": {
            "name": "chnu-serverless-ratushniak-s3-1",
            "arn": "arn:aws:s3:::chnu-serverless-ratushniak-s3-1"
          },
          "object": {
            "key": "incoming/exp-d-missing-20261201T065856Z-17619.json",
            "size": 1,
            "eTag": "0cfa7abba80ac086787a4cb56a55c987"
          }
        }
      }
    ]
  },
  "responseContext": {
    "statusCode": 200,
    "executedVersion": "$LATEST",
    "functionError": "Unhandled"
  },
  "responsePayload": {
    "errorType": "AccessDenied",
    "errorMessage": "User: arn:aws:sts::551162198290:assumed-role/lab4-master-registry-role-qo3hhdo9/lab4-master-registry is not authorized to perform: s3:ListBucket on resource: \"arn:aws:s3:::chnu-serverless-ratushniak-s3-1\" because no identity-based policy allows the s3:ListBucket action"
  }
}
--- alarm history (describe-alarm-history, 07:02:47Z) ---
2026-12-01T08:59:28.260000+02:00 lab4-lambda-errors-alarm: Alarm updated from OK to ALARM
--- later, seen by polling describe-alarms every 15 s ---
2026-12-01T09:08:28.261000+02:00 lab4-lambda-errors-alarm: state OK
```

### Observation

- Three attempts with one request ID: 06:58:48Z, 06:59:48Z and 07:01:48Z (about 1 and 2 minutes apart).
- Each failed with **`AccessDenied`** (not `NoSuchKey`) for `s3:ListBucket`.
- One message arrived in `lab4-failures-queue` with `condition: RetriesExhausted`, `approximateInvokeCount: 3`, the original event in `requestPayload` and the error in `responsePayload`.
- `lab4-lambda-errors-alarm` went from OK to ALARM at 06:59:28Z. It returned to OK at 07:08:28Z. `lab4-dynamodb-throttles-alarm` stayed OK.
- The idempotency item ended as `FAILED`; the stale counter stayed at 56.
- The `platform.report` lines show `"status":"success"` although the function logged an error and the queue record says `functionError: Unhandled`. The cause was not investigated.

### Explanation

S3 answers `GetObject` on a missing key with `NoSuchKey` only if the caller may list the bucket; otherwise it answers `AccessDenied`, so as not to reveal whether the key exists. The role deliberately has no `s3:ListBucket`.

The handler marks the claim `FAILED` and rethrows, so the asynchronous invocation fails. Because the claim is `FAILED`, each retry can take it again instead of being skipped as a duplicate. After 2 retries Lambda sends the invocation record to the on-failure destination.

### SCREENSHOT NOW

- [ ] Contents of `lab4-failures-queue` (message body with request context and original event).
      Polling in the console is fine; do not delete the message.
- [ ] State of `lab4-lambda-errors-alarm` if it changed (graph or history showing the transition)
- [ ] State of `lab4-dynamodb-throttles-alarm` if it changed
