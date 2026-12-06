import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Windows system font command enumerates machine and user registry keys", () => {
  const source = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /fn list_system_fonts\(\) -> Vec<String>/);
  assert.match(source, /HKEY_LOCAL_MACHINE/);
  assert.match(source, /HKEY_CURRENT_USER/);
  assert.match(source, /RegEnumValueW/);
  assert.match(source, /Win32::System::Registry/);
  assert.match(source, /generate_handler!\[\s*startup_mode,\s*slideshow_active,\s*list_system_fonts[^\]]*\]/);
});

test("Font picker loads the native list and keeps the selected font", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const styles = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /invoke<string\[\]>\("list_system_fonts"\)/);
  assert.match(source, /clock-custom-text-font/);
  assert.match(source, /customTextFont.*availableFonts/);
  assert.match(source, /custom-font-picker-options/);
  assert.match(styles, /\.custom-font-picker-options[\s\S]*max-height: 220px/);
});
