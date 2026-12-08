import type { ThesisRecord } from "@modules/thesis-import/record.interface";

export function createThesisRecord(overrides: Partial<ThesisRecord> = {}): ThesisRecord {
  return {
    id: "a",
    title: "Title",
    author: "Author",
    supervisor: "Supervisor",
    abstract: "Abstract",
    updatedAt: 1,
    ...overrides,
  };
}
