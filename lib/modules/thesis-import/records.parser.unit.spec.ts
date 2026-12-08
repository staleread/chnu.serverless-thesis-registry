import { describe, expect, it } from "vitest";
import { InvalidInputError } from "./invalid-input.error";
import type { ThesisRecord } from "./record.interface";
import { RecordsParser } from "./records.parser";

const parser = new RecordsParser();

const thesis: ThesisRecord = {
  id: "a",
  title: "Title",
  author: "Author",
  supervisor: "Supervisor",
  abstract: "Abstract",
  updatedAt: 1,
};

describe("RecordsParser.parse", () => {
  it("accepts valid records", () => {
    expect(parser.parse(JSON.stringify([thesis]))).toStrictEqual({ valid: [thesis], invalid: [] });
  });

  it("accepts an empty array", () => {
    expect(parser.parse("[]")).toStrictEqual({ valid: [], invalid: [] });
  });

  for (const [name, text] of [
    ["is not valid JSON", "{"],
    ["is a JSON object, not an array", JSON.stringify(thesis)],
  ]) {
    it(`throws InvalidInputError when the file ${name}`, () => {
      expect(() => parser.parse(text!)).toThrow(InvalidInputError);
    });
  }

  for (const [record, reason] of [
    [null, "record is not an object"],
    [[thesis], "record is not an object"],
    [{ ...thesis, id: " " }, "id must be a non-empty string"],
    [{ ...thesis, id: 1 }, "id must be a non-empty string"],
    [{ ...thesis, updatedAt: -1 }, "updatedAt must be a non-negative integer (epoch seconds)"],
    [{ ...thesis, updatedAt: 1.5 }, "updatedAt must be a non-negative integer (epoch seconds)"],
    [{ ...thesis, updatedAt: "1" }, "updatedAt must be a non-negative integer (epoch seconds)"],
    [{ ...thesis, abstract: undefined }, "abstract must be a string"],
  ] as const) {
    it(`rejects ${JSON.stringify(record)} with "${reason}"`, () => {
      expect(parser.parse(JSON.stringify([thesis, record]))).toStrictEqual({
        valid: [thesis],
        invalid: [{ index: 1, reason }],
      });
    });
  }
});
