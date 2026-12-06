import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = () => readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("clicking a hover-opened settings menu keeps it open", () => {
  const tsx = source();
  const systemPicker = tsx.slice(tsx.indexOf('className="system-picker"'), tsx.indexOf('className="system-picker"') + 3200);

  assert.match(systemPicker, /setSystemMenuOpen\(true\);/);
  assert.doesNotMatch(systemPicker, /setSystemMenuOpen\(\(open\) => !open\)/);
  assert.match(systemPicker, /setCustomTextMenuOpen\(true\);/);
  assert.doesNotMatch(systemPicker, /setCustomTextMenuOpen\(\(open\) => !open\)/);
});

test("the PowerPoint and health submenu triggers do not toggle closed on click", () => {
  const tsx = source();

  assert.match(tsx, /aria-expanded=\{powerPointMenuOpen\}/);
  assert.match(tsx, /setPowerPointMenuOpen\(true\);/);
  assert.doesNotMatch(tsx, /setPowerPointMenuOpen\(\(open\) => !open\)/);
  assert.match(tsx, /setHealthMenuOpen\(true\);/);
  assert.doesNotMatch(tsx, /setHealthMenuOpen\(\(open\) => !open\)/);
});

test("clicking outside the settings picker still closes every menu", () => {
  const tsx = source();
  const rootPointerDown = tsx.slice(tsx.indexOf("onPointerDown={(event) => {", tsx.indexOf("className={`clock-app")), tsx.indexOf("if (event.button === 0 && canStartImmersiveDrag(target))"));

  assert.match(rootPointerDown, /\.system-picker/);
  assert.match(rootPointerDown, /closeTopbarMenus\(\);/);
});
