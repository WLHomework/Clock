import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("Long exports keep the UI responsive and report progress", () => {
  const exporter = read("../src/videoExport.ts");
  const app = read("../src/App.tsx");

  assert.doesNotMatch(exporter, /frame % 30 === 0/);
  assert.match(exporter, /performance\.now\(\) - lastYieldAt > 12/);
  assert.match(exporter, /const AUDIO_CHUNK_SECONDS = 30;/);
  assert.match(exporter, /onStage\?\.\("audio"\)/);
  assert.match(exporter, /onStage\?\.\("video"\)/);
  assert.match(app, /"audio" \| "encoding" \| "choosing" \| "saving"/);
  assert.match(app, /正在生成音轨/);
  assert.match(app, /toFixed\(exportProgress < 0\.01 \? 2 : 1\)/);
});
