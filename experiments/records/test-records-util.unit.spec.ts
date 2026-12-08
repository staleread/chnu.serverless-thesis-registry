import { countExpectedStale, duplicateEventSeed, seedRecords, staleRecords, toJsonFile } from "./test-records.util";

describe(seedRecords, () => {
  it("should number the records from c-1 with one updatedAt", () => {
    expect(seedRecords(2, 100)).toStrictEqual([
      { id: "c-1", title: "Seed 1", author: "A", supervisor: "S", abstract: "X", updatedAt: 100 },
      { id: "c-2", title: "Seed 2", author: "A", supervisor: "S", abstract: "X", updatedAt: 100 },
    ]);
  });
});

describe(staleRecords, () => {
  it("should reuse the seed ids with the file in the title", () => {
    expect(staleRecords(1, 3, 50)).toStrictEqual([
      { id: "c-1", title: "Stale file 3 record 1", author: "A", supervisor: "S", abstract: "X", updatedAt: 50 },
    ]);
  });
});

describe(duplicateEventSeed, () => {
  it("should create one record named after the run", () => {
    expect(duplicateEventSeed("20261201T060901Z-31188", 7)).toStrictEqual([
      {
        id: "a-20261201T060901Z-31188",
        title: "Duplicate event seed",
        author: "A",
        supervisor: "S",
        abstract: "X",
        updatedAt: 7,
      },
    ]);
  });
});

describe(countExpectedStale, () => {
  it.each([
    { case: "an older record", updatedAt: 90, expected: 1 },
    { case: "an equal timestamp", updatedAt: 100, expected: 1 },
    { case: "a newer record", updatedAt: 110, expected: 0 },
  ])("should count $case against the stored one as $expected", ({ updatedAt, expected }) => {
    expect(countExpectedStale([{ id: "100", updatedAt }], new Map([["100", 100]]))).toBe(expected);
  });

  it("should not count a record that is not stored yet", () => {
    expect(countExpectedStale([{ id: "102", updatedAt: 1 }], new Map([["100", 100]]))).toBe(0);
  });
});

describe(toJsonFile, () => {
  it("should indent by two spaces and end with a newline, like jq", () => {
    expect(toJsonFile([{ id: "1" }])).toBe('[\n  {\n    "id": "1"\n  }\n]\n');
  });
});
