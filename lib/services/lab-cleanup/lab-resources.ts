import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { SQSClient } from "@aws-sdk/client-sqs";
import { STSClient } from "@aws-sdk/client-sts";
import { LambdaFunction } from "@infrastructure/compute/lambda-function.resource";
import { AwsAccount } from "@infrastructure/iam/aws-account.resource";
import { SqsQueue } from "@infrastructure/messaging/sqs-queue.resource";
import { CloudWatchMetrics } from "@infrastructure/observability/cloudwatch-metrics.resource";
import { LogGroup } from "@infrastructure/observability/log-group.resource";
import { DynamoDbTable } from "@infrastructure/storage/dynamodb/dynamodb-table.resource";
import { S3Bucket } from "@infrastructure/storage/s3/s3-bucket.resource";
import type { LabConfig } from "@config/lab.config";

export type LabClient =
  | CloudWatchClient
  | CloudWatchLogsClient
  | DynamoDBClient
  | LambdaClient
  | S3Client
  | SQSClient
  | STSClient;

export type ClientInstrumentation = (client: LabClient) => void;

export class LabResources {
  readonly account: AwsAccount;
  readonly bucket: S3Bucket;
  readonly table: DynamoDbTable;
  readonly queue: SqsQueue;
  readonly lambdaFunction: LambdaFunction;
  readonly logGroup: LogGroup;
  readonly metrics: CloudWatchMetrics;

  constructor(
    readonly config: LabConfig,
    instrument: ClientInstrumentation = () => {},
  ) {
    const { region, account } = config;
    const client = <T extends LabClient>(created: T): T => {
      instrument(created);
      return created;
    };

    this.account = new AwsAccount(client(new STSClient({ region })), account);
    this.bucket = new S3Bucket(client(new S3Client({ region })), config.bucket, account);
    this.table = new DynamoDbTable(client(new DynamoDBClient({ region })), config.table);
    this.queue = new SqsQueue(client(new SQSClient({ region })), config.queue, account);
    this.lambdaFunction = new LambdaFunction(client(new LambdaClient({ region })), config.function);
    this.logGroup = new LogGroup(client(new CloudWatchLogsClient({ region })), config.logGroup);
    this.metrics = new CloudWatchMetrics(client(new CloudWatchClient({ region })));
  }
}
