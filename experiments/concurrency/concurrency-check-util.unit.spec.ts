import { createConcurrencyStats } from "@tests/factory/concurrency-stats.factory";
import { concurrentRunProblems } from "./concurrency-check.util";

const cleanWait = { timedOut: false, failedKeys: 0 };

describe(concurrentRunProblems, () => {
  it("should accept a clean non-atomic run", () => {
    expect(concurrentRunProblems("non-atomic", createConcurrencyStats(), cleanWait)).toStrictEqual({
      problems: false,
      messages: [],
    });
  });

  it("should accept a clean atomic run", () => {
    const stats = createConcurrencyStats({ nonAtomicWarnings: 0 });

    expect(concurrentRunProblems("atomic", stats, cleanWait).problems).toBe(false);
  });

  it.each([
    { case: "failed attempts", stats: { failedAttempts: 2 }, wait: cleanWait },
    { case: "a timeout", stats: {}, wait: { timedOut: true, failedKeys: 1 } },
  ])("should flag $case as a problem", ({ stats, wait }) => {
    const check = concurrentRunProblems("non-atomic", createConcurrencyStats(stats), wait);

    expect(check.problems).toBe(true);
    expect(check.messages[1]).toBe(
      "Retries and failures change the counter and the failure queue: do not read the difference as lost updates.",
    );
  });

  it("should flag the non-atomic counter running in an atomic run", () => {
    expect(concurrentRunProblems("atomic", createConcurrencyStats(), cleanWait).messages).toStrictEqual([
      "WARNING: the non-atomic counter ran during an atomic run - results are invalid.",
    ]);
  });

  it("should flag a non-atomic run without the experiment warning", () => {
    const stats = createConcurrencyStats({ nonAtomicWarnings: 0 });

    expect(concurrentRunProblems("non-atomic", stats, cleanWait).problems).toBe(true);
  });

  it.each([
    { stats: { getItemDenied: 1, accessDenied: 1 }, first: "DETECTED: AccessDenied for dynamodb:GetItem" },
    { stats: { accessDenied: 1 }, first: "DETECTED: AccessDenied in the function logs (raw lines above)." },
  ])("should report AccessDenied without counting it as a problem: $first", ({ stats, first }) => {
    const check = concurrentRunProblems("non-atomic", createConcurrencyStats(stats), cleanWait);

    expect(check.problems).toBe(false);
    expect(check.messages[0]).toContain(first);
  });
});
