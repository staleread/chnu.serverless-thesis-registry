import {
  DeleteAlarmsCommand,
  DescribeAlarmsCommand,
  ResourceNotFound,
  type CloudWatchClient,
} from "@aws-sdk/client-cloudwatch";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class CloudWatchAlarm {
  constructor(
    private readonly client: CloudWatchClient,
    readonly name: string,
  ) {}

  /** Returns false when the alarm was already gone. */
  async delete(): Promise<boolean> {
    const { MetricAlarms = [], CompositeAlarms = [] } = await this.client.send(
      new DescribeAlarmsCommand({ AlarmNames: [this.name], AlarmTypes: ["MetricAlarm", "CompositeAlarm"] }),
    );

    if (MetricAlarms.length + CompositeAlarms.length === 0) return false;

    const result = await ifExists(
      () => this.client.send(new DeleteAlarmsCommand({ AlarmNames: [this.name] })),
      ResourceNotFound,
    );

    return result !== undefined;
  }
}
