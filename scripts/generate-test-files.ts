import { mkdirSync, writeFileSync } from "node:fs";

const base = Math.floor(Date.now() / 1000);
const rec = (id: string, title: string, updatedAt: number) => ({
  id,
  title,
  author: `Author ${id}`,
  supervisor: "Dr. Bondar",
  abstract: `Abstract for ${title}`,
  updatedAt,
});

const files = {
  "newer.json": [rec("100", "NEWER version", base), rec("101", "Only in newer", base)],
  "older.json": [rec("100", "OLDER version", base - 3600), rec("102", "Only in older", base - 3600)],
  "mixed-invalid.json": [
    rec("200", "Valid record", base),
    { id: "201", title: "No updatedAt", author: "A", supervisor: "S", abstract: "X" },
    { id: "202", title: "String timestamp", author: "A", supervisor: "S", abstract: "X", updatedAt: "yesterday" },
  ],
};

mkdirSync("data", { recursive: true });
for (const [name, data] of Object.entries(files)) {
  writeFileSync(`data/${name}`, JSON.stringify(data, null, 2));
  console.log(`wrote data/${name}`);
}
