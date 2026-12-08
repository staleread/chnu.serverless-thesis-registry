import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { IAMClient } from "@aws-sdk/client-iam";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { SQSClient } from "@aws-sdk/client-sqs";
import { STSClient } from "@aws-sdk/client-sts";
import { LambdaFunction } from "@infrastructure/compute/lambda-function.resource";
import { AwsAccount } from "@infrastructure/iam/aws-account.resource";
import { IamManagedPolicy } from "@infrastructure/iam/iam-managed-policy.resource";
import { IamRole } from "@infrastructure/iam/iam-role.resource";
import { SqsQueue } from "@infrastructure/messaging/sqs-queue.resource";
import { CloudWatchAlarm } from "@infrastructure/observability/cloudwatch-alarm.resource";
import { LogGroup } from "@infrastructure/observability/log-group.resource";
import { DynamoDbTable } from "@infrastructure/storage/dynamodb/dynamodb-table.resource";
import { S3Bucket } from "@infrastructure/storage/s3/s3-bucket.resource";
import type { LabConfig } from "@config/lab.config";

/** Handles to the deployed Lab 4 resources. Credentials come from the default chain (AWS_PROFILE). */
export class LabResources {
  readonly account: AwsAccount;
  readonly bucket: S3Bucket;
  readonly table: DynamoDbTable;
  readonly queue: SqsQueue;
  readonly alarms: CloudWatchAlarm[];
  readonly lambdaFunction: LambdaFunction;
  readonly role: IamRole;
  readonly logGroup: LogGroup;

  private readonly iam: IAMClient;

  constructor(readonly config: LabConfig) {
    const { region, account } = config;
    const cloudWatch = new CloudWatchClient({ region });

    this.iam = new IAMClient({ region });
    this.account = new AwsAccount(new STSClient({ region }), account);
    this.bucket = new S3Bucket(new S3Client({ region }), config.bucket, account);
    this.table = new DynamoDbTable(new DynamoDBClient({ region }), config.table);
    this.queue = new SqsQueue(new SQSClient({ region }), config.queue, account);
    this.alarms = config.alarms.map((name) => new CloudWatchAlarm(cloudWatch, name));
    this.lambdaFunction = new LambdaFunction(new LambdaClient({ region }), config.function);
    this.role = new IamRole(this.iam, config.role);
    this.logGroup = new LogGroup(new CloudWatchLogsClient({ region }), config.logGroup);
  }

  policy(arn: string): IamManagedPolicy {
    return new IamManagedPolicy(this.iam, arn);
  }
}
