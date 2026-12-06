import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Top controls open their menus on hover and close when the pointer leaves", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const styles = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  for (const menu of ["menuOpen", "formatMenuOpen", "colorMenuOpen", "themeMenuOpen", "soundMenuOpen", "systemMenuOpen"]) {
    const setter = `set${menu[0].toUpperCase()}${menu.slice(1)}`;
    assert.match(source, new RegExp(`onPointerEnter=\\{\\(event\\) => \\{[\\s\\S]{0,900}${setter}\\(true\\);`));
    assert.match(source, new RegExp(`onPointerLeave=\\{\\(event\\) => \\{[\\s\\S]{0,500}${setter}\\(false\\);`));
  }

  assert.match(styles, /\.mode-menu,[\s\S]*?\.system-menu \{[\s\S]*?top: 100%;/);
  assert.match(styles, /\.window-tools \.theme-menu button:hover:not\(:disabled\),[\s\S]*?\.window-tools \.color-menu button:hover:not\(:disabled\)[\s\S]*?background: var\(--color-hover\);/);
});
