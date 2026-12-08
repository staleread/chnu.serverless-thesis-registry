import { PutCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { tryConditionalWrite } from "@infrastructure/storage/dynamodb/try-conditional-write.util";
import type { ThesisRecord } from "./record.interface";

export interface ThesisRepository {
  putIfNewer(thesis: ThesisRecord): Promise<boolean>;
}

export class DynamoDbThesisRepository implements ThesisRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  putIfNewer({ id, title, author, supervisor, abstract, updatedAt }: ThesisRecord): Promise<boolean> {
    return tryConditionalWrite(() =>
      this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: { PK: `REC#${id}`, id, title, author, supervisor, abstract, updatedAt },
          ConditionExpression: "attribute_not_exists(PK) OR updatedAt < :new_updatedAt",
          ExpressionAttributeValues: { ":new_updatedAt": updatedAt },
        }),
      ),
    );
  }
}
