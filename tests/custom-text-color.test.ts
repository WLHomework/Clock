import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");

test("custom text colour uses the compact native swatch", () => {
  assert.match(app, /<input className="custom-text-color" type="color"/);
  assert.match(app, /aria-label="文字颜色"/);
  assert.doesNotMatch(app, /custom-color-options/);
  assert.doesNotMatch(app, /custom-color-trigger/);
});

test("opening the colour dialog does not collapse the settings panel", () => {
  // The dialog is its own window; the pointer leaves the menu while it is open.
  assert.match(app, /const beginCustomTextColorPick = \(\) => \{\s*colorPickerBusyRef\.current = true;/);
  assert.match(app, /window\.addEventListener\("focus", release\)/);
  assert.match(app, /!isHoverPointer\(event\) \|\| colorPickerBusyRef\.current\) return;/);
});

test("font picker and colour input share the row styling", () => {
  assert.match(
    css,
    /\.custom-text-settings input\[type="text"\],\s*\.custom-text-settings input\[type="number"\],\s*\.custom-text-settings input\[type="color"\],\s*\.custom-font-picker-trigger \{[\s\S]*?min-height: 30px;/,
  );
  assert.match(css, /\.system-menu \.custom-font-picker-trigger \{[^}]*min-height: 30px;[^}]*border-color: var\(--color-border\);[^}]*border-radius: 4px;[^}]*background: var\(--color-control\);/);
  assert.match(css, /--color-control: #f5f7fa;/);
  assert.match(css, /\.custom-text-settings input\[type="color"\]::-webkit-color-swatch/);
});
