import { InvalidInputError } from "./invalid-input.error";
import type { ThesisRecord } from "./record.interface";

const TEXT_FIELDS = ["title", "author", "supervisor", "abstract"] as const;

export interface InvalidRecord {
  index: number;
  reason: string;
}

export interface ParsedRecords {
  valid: ThesisRecord[];
  invalid: InvalidRecord[];
}

export class RecordsParser {
  parse(text: string): ParsedRecords {
    const data = this.parseJson(text);

    if (!Array.isArray(data)) {
      throw new InvalidInputError("top-level JSON value must be an array of records");
    }

    const valid: ThesisRecord[] = [];
    const invalid: InvalidRecord[] = [];

    data.forEach((record: unknown, index) => {
      const reason = this.validateRecord(record);

      if (reason) {
        invalid.push({ index, reason });
      } else {
        valid.push(record as ThesisRecord);
      }
    });

    return { valid, invalid };
  }

  private parseJson(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new InvalidInputError(`file is not valid JSON: ${(error as Error).message}`);
    }
  }

  private validateRecord(record: unknown): string | null {
    if (record === null || typeof record !== "object" || Array.isArray(record)) {
      return "record is not an object";
    }

    const fields = record as Record<string, unknown>;

    if (typeof fields.id !== "string" || fields.id.trim() === "") {
      return "id must be a non-empty string";
    }

    const { updatedAt } = fields;

    if (typeof updatedAt !== "number" || !Number.isInteger(updatedAt) || updatedAt < 0) {
      return "updatedAt must be a non-negative integer (epoch seconds)";
    }

    for (const field of TEXT_FIELDS) {
      if (typeof fields[field] !== "string") return `${field} must be a string`;
    }

    return null;
  }
}
