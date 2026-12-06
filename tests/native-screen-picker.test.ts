import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const overlay = readFileSync(new URL("../src/ColorPickerOverlay.tsx", import.meta.url), "utf8");
const rust = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");

test("The colour picker opens a magnifier window without hiding the clock", () => {
  assert.match(app, /new WebviewWindow\("color-picker", \{[\s\S]{0,200}url: "index\.html\?color-picker=1"/);
  assert.equal(/await appWindow\.hide\(\)/.test(app), false);
  assert.match(app, /listen<string>\("color-picked", \(event\) => \{[\s\S]{0,200}setCustomTextColor\(event\.payload\)/);
  assert.match(app, /listen\("color-picked-cancelled"/);
  assert.match(main, /isColorPicker \? \(/);
});

test("The magnifier samples a pixel grid and shows hex and RGB values", () => {
  assert.match(overlay, /invoke<\[number, number, number\[\]\]>\s*\(\s*"sample_screen_at_cursor"/);
  assert.match(overlay, /onPointerMove=/);
  assert.match(overlay, /const SAMPLE_INTERVAL = \d+;/);
  assert.match(overlay, /hexRef\.current\.textContent = hex/);
  assert.match(overlay, /className="color-picker-hex"/);
  assert.match(overlay, /className="color-picker-rgb"/);
  assert.match(overlay, /R \$\{pixels\[offset\]\} · G \$\{pixels\[offset \+ 1\]\} · B \$\{pixels\[offset \+ 2\]\}/);
  assert.match(overlay, /Escape/);
  assert.match(overlay, /setAlwaysOnTop\(true\)/);
});

test("Rust samples a screen pixel block for the magnifier", () => {
  assert.match(rust, /fn sample_screen_at_cursor\(size: u32\) -> Result<\(i32, i32, Vec<u8>\), String>/);
  assert.match(rust, /BitBlt\(memory, 0, 0, side, side, screen,/);
  assert.match(rust, /pixel\.swap\(0, 2\); \/\/ BGRA -> RGBA/);
});

test("The pipette button lines up with the colour swatch", () => {
  assert.match(css, /\.custom-text-color-row \{[^}]*display: flex;/);
  assert.match(css, /\.system-menu \.custom-text-color-pick \{[^}]*width: 30px;[^}]*min-width: 30px;/);
  assert.match(css, /\.color-picker-loupe \{/);
});
