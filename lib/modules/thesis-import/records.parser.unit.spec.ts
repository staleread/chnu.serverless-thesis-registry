import { createThesisRecord } from "@tests/factory/thesis-record.factory";
import { InvalidInputError } from "./invalid-input.error";
import { RecordsParser } from "./records.parser";

const parser = new RecordsParser();

const thesis = createThesisRecord();

describe(RecordsParser.prototype.parse, () => {
  it("should accept valid records", () => {
    expect(parser.parse(JSON.stringify([thesis]))).toStrictEqual({ valid: [thesis], invalid: [] });
  });

  it("should accept an empty array", () => {
    expect(parser.parse("[]")).toStrictEqual({ valid: [], invalid: [] });
  });

  it.each([
    { problem: "is not valid JSON", text: "{" },
    { problem: "is a JSON object, not an array", text: JSON.stringify(thesis) },
  ])("should throw InvalidInputError when the file $problem", ({ text }) => {
    expect(() => parser.parse(text)).toThrow(InvalidInputError);
  });

  it.each([
    { record: null, reason: "record is not an object" },
    { record: [thesis], reason: "record is not an object" },
    { record: { ...thesis, id: " " }, reason: "id must be a non-empty string" },
    { record: { ...thesis, id: 1 }, reason: "id must be a non-empty string" },
    { record: { ...thesis, updatedAt: -1 }, reason: "updatedAt must be a non-negative integer (epoch seconds)" },
    { record: { ...thesis, updatedAt: 1.5 }, reason: "updatedAt must be a non-negative integer (epoch seconds)" },
    { record: { ...thesis, updatedAt: "1" }, reason: "updatedAt must be a non-negative integer (epoch seconds)" },
    { record: { ...thesis, abstract: undefined }, reason: "abstract must be a string" },
  ])('should reject $record with "$reason"', ({ record, reason }) => {
    expect(parser.parse(JSON.stringify([thesis, record]))).toStrictEqual({
      valid: [thesis],
      invalid: [{ index: 1, reason }],
    });
  });
});
