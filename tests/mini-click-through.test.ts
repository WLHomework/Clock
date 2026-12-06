import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const rust = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("mini mode becomes click-through when its background opacity reaches zero", () => {
  assert.match(source, /if \(miniActive && immersiveOpacity <= 0\) \{/);
  assert.match(source, /setIgnoreCursorEvents\(true\)/);
  assert.match(source, /invoke\("set_mini_hit_test", \{ enabled: false \}\)/);
});

test("outside the clock text the native hit test makes the mini window click-through", () => {
  assert.match(rust, /struct MiniHitArea/);
  assert.match(rust, /fn set_mini_hit_rect\(/);
  assert.match(rust, /fn set_mini_hit_test\(/);
  assert.match(rust, /GetCursorPos\(&mut point\)/);
  assert.match(rust, /ScreenToClient\(hwnd\.0 as isize as HWND, &mut point\)/);
  assert.match(rust, /hit_rect_contains\(\[x, y, width, height\], \(point\.x, point\.y\)\)/);
  assert.match(rust, /fn hit_rect_contains\(\[x, y, width, height\]: \[i32; 4\], point: \(i32, i32\)\) -> bool/);
  assert.match(rust, /let should_ignore = enabled && !inside;/);
  assert.match(rust, /set_ignore_cursor_events\(should_ignore\)/);
  assert.match(rust, /spawn_mini_hit_test\(app\.handle\(\)\.clone\(\), hit_area\)/);
});

test("the frontend keeps the native hit rect aligned with the clock text", () => {
  assert.match(source, /invoke\("set_mini_hit_rect", \{\n\s*x: bounds\.left \* scale,/);
  assert.match(source, /new ResizeObserver\(update\);\n\s*if \(timeDisplayRef\.current\) observer\.observe\(timeDisplayRef\.current\);/);
  assert.match(source, /enabled: miniActive && !editingTime && !miniPointerActive/);
  assert.match(source, /setMiniPointerActive\(true\);/);
  assert.match(source, /setMiniPointerActive\(false\);/);
});

test("the tray offers opacity presets so a click-through mini window can be recovered", () => {
  assert.match(rust, /SubmenuBuilder::new\(app, "Mini 透明度"\)/);
  assert.match(rust, /"opacity-0", "0%（鼠标穿透）"/);
  assert.match(source, /listen<number>\("tray-set-mini-opacity"/);
  assert.match(rust, /app\.emit\("tray-set-mini-opacity", percent \/ 100\.0\)/);
});
