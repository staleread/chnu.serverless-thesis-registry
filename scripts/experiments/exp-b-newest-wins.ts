// Experiment b: upload newer.json, then older.json; the newer data must survive.
// Input files come from scripts/generate-test-files.ts, run inside the run directory.
// Usage: AWS_PROFILE=serverless-labs pnpm exp:b
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ThesisRecord } from "@modules/thesis-import/record.interface";
import { expectNoArguments } from "@cli/input/cli-args.util";
import { LabSession, nowMs } from "@cli/aws/lab-session.util";
import { log, print, section } from "@cli/run/output.util";
import { runCommand } from "@cli/run/process.util";
import { repoPaths } from "@cli/input/repo-paths.util";
import { fail } from "@cli/run/run-failure.util";
import { parseOrExit, runScript } from "@cli/run/run-harness.util";
import { countExpectedStale } from "@experiments/records/test-records.util";
import { requireProcessed } from "./support/import-wait.util";

const RECORD_IDS = ["100", "101", "102"];

await parseOrExit(async () => {
  expectNoArguments(process.argv.slice(2), "pnpm exp:b (no arguments)");
  await access(repoPaths.tsx).catch(() => fail(`${repoPaths.tsx} not found; run 'pnpm install' first`));
});

function idsOf(records: ThesisRecord[]): string {
  return records.map(({ id }) => id).join(",");
}

await runScript("exp-b", async (run) => {
  const session = new LabSession();
  const files = { newer: join(run.dir, "data", "newer.json"), older: join(run.dir, "data", "older.json") };

  section("generate input files");

  if ((await runCommand(repoPaths.tsx, [repoPaths.generateTestFiles], { cwd: run.dir })) !== 0) {
    fail("generating the input files failed");
  }

  const newer = JSON.parse(await readFile(files.newer, "utf8")) as ThesisRecord[];
  const older = JSON.parse(await readFile(files.older, "utf8")) as ThesisRecord[];

  if (
    idsOf(newer) !== "100,101" ||
    idsOf(older) !== "100,102" ||
    !((newer[0]?.updatedAt ?? 0) > (older[0]?.updatedAt ?? 0))
  ) {
    fail("generated files do not have the expected ids/timestamps");
  }

  for (const file of Object.values(files)) {
    log(`${file}:`);
    print(`${await readFile(file, "utf8")}\n`);
  }

  const readItems = async (label: string): Promise<Map<string, number>> => {
    const stored = new Map<string, number>();

    section(`items ${label}`);

    for (const id of RECORD_IDS) {
      const item = await session.getItem(`REC#${id}`);

      if (item) stored.set(id, Number(item.updatedAt?.N ?? fail(`REC#${id} has no updatedAt`)));
    }

    return stored;
  };

  let stored = await readItems("before any upload");

  section("stale counter before");

  const before = await session.readCounter();
  let after = before;
  let expected = 0;

  for (const [name, records] of [
    ["newer", newer],
    ["older", older],
  ] as const) {
    const key = `incoming/exp-b-${name}-${run.id}.json`;
    const stale = countExpectedStale(records, stored);

    expected += stale;
    section(`upload ${name}.json as ${key} (expected stale rejections: ${stale})`);

    const startMs = nowMs() - 60_000;

    await session.upload(files[name], key);
    section(`logs for ${name}.json`);
    await requireProcessed(session, startMs, key);
    stored = await readItems(`after ${name}.json`);
    section(`stale counter after ${name}.json`);
    after = await session.readCounter();
  }

  section("result");
  log(`stale counter: before=${before} after=${after} difference=${after - before} expected difference=${expected}`);
  log(`REC#100 expected to keep updatedAt=${newer[0]?.updatedAt} (newer.json); stored: ${stored.get("100") ?? null}`);
});
