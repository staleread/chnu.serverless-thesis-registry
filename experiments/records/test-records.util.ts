import type { ThesisRecord } from "@modules/thesis-import/record.interface";

export function seedRecords(count: number, updatedAt: number): ThesisRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `c-${index + 1}`,
    title: `Seed ${index + 1}`,
    author: "A",
    supervisor: "S",
    abstract: "X",
    updatedAt,
  }));
}

export function staleRecords(count: number, file: number, updatedAt: number): ThesisRecord[] {
  return seedRecords(count, updatedAt).map((record, index) => ({
    ...record,
    title: `Stale file ${file} record ${index + 1}`,
  }));
}

export function duplicateEventSeed(runId: string, updatedAt: number): ThesisRecord[] {
  return [{ id: `a-${runId}`, title: "Duplicate event seed", author: "A", supervisor: "S", abstract: "X", updatedAt }];
}

/** Records the condition "stored.updatedAt < new" rejects, given the stored updatedAt per id. */
export function countExpectedStale(
  records: Pick<ThesisRecord, "id" | "updatedAt">[],
  stored: Map<string, number>,
): number {
  return records.filter(({ id, updatedAt }) => {
    const current = stored.get(id);

    return current !== undefined && current >= updatedAt;
  }).length;
}

/** Pretty-printed like `jq -n`, with the trailing newline. */
export function toJsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
