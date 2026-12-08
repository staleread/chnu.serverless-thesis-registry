import {
  DeleteLogGroupCommand,
  FilterLogEventsCommand,
  ResourceNotFoundException,
  type CloudWatchLogsClient,
  type FilteredLogEvent,
} from "@aws-sdk/client-cloudwatch-logs";
import { ifExists } from "@infrastructure/aws/if-exists.util";

export class LogGroup {
  constructor(
    private readonly client: CloudWatchLogsClient,
    readonly name: string,
  ) {}

  async filterEvents(startTime: number, filterPattern?: string): Promise<FilteredLogEvent[]> {
    const events: FilteredLogEvent[] = [];
    let nextToken: string | undefined;

    do {
      const page = await this.client.send(
        new FilterLogEventsCommand({ logGroupName: this.name, startTime, filterPattern, nextToken }),
      );

      events.push(...(page.events ?? []));
      nextToken = page.nextToken;
    } while (nextToken);

    return events;
  }

  async delete(): Promise<boolean> {
    const result = await ifExists(
      () => this.client.send(new DeleteLogGroupCommand({ logGroupName: this.name })),
      ResourceNotFoundException,
    );

    return result !== undefined;
  }
}
