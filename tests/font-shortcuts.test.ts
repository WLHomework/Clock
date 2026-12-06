import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = () => readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("Ctrl -/+ resizes the digits in both normal and Mini mode", () => {
  const tsx = source();
  const shortcut = tsx.slice(tsx.indexOf('const onCommandShortcut = (event: KeyboardEvent) => {'), tsx.indexOf('} else if (!event.ctrlKey && !event.altKey && !event.metaKey && event.code === "KeyI")'));

  assert.match(shortcut, /event\.code === "Minus" \|\| event\.code === "NumpadSubtract"/);
  assert.match(shortcut, /event\.code === "Equal" \|\| event\.code === "NumpadAdd"/);
  assert.match(shortcut, /if \(isImmersive\) changeImmersiveFontSize\(-1\);\n\s*else changeFontSize\(-1\);/);
  assert.match(shortcut, /if \(isImmersive\) changeImmersiveFontSize\(1\);\n\s*else changeFontSize\(1\);/);
  assert.equal((shortcut.match(/event\.preventDefault\(\);/g) ?? []).length >= 2, true);
});

test("the normal font size buttons still clamp to the available levels", () => {
  const tsx = source();
  const changeFontSize = tsx.slice(tsx.indexOf("const changeFontSize = (direction: -1 | 1) => {"), tsx.indexOf("const canEditTime"));

  assert.match(changeFontSize, /const current = FONT_SIZES\.indexOf\(fontSize\);/);
  assert.match(changeFontSize, /Math\.min\(FONT_SIZES\.length - 1, Math\.max\(0, current \+ direction\)\)/);
  assert.match(changeFontSize, /setFontSize\(FONT_SIZES\[next\]\);/);
});
