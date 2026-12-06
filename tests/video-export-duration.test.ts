import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Video export is not capped at ten minutes", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.doesNotMatch(source, /exportDuration > 10 \* 60_000/);
  assert.doesNotMatch(source, /最多导出 10 分钟/);
  assert.match(source, /const startVideoExport = async \(\) => \{\s*\n\s*if \(exporting \|\| exportDuration <= 0\) return;/);
  assert.match(source, /durationMilliseconds: exportDuration,/);
});
