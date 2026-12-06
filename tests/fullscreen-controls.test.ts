import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("fullscreen auto-hide never interrupts top bar operation", () => {
  assert.match(app, /const controlsPinnedRef = useRef\(false\);/);
  assert.match(
    app,
    /controlsPinnedRef\.current = topbarHovered \|\| menuOpen \|\| themeMenuOpen \|\| soundMenuOpen\s*\n\s*\|\| systemMenuOpen \|\| powerPointMenuOpen \|\| healthMenuOpen \|\| customTextMenuOpen \|\| fontPickerOpen;/,
  );
  assert.match(app, /if \(controlsPinnedRef\.current\) \{\s*\n\s*controlsHideTimerRef\.current = window\.setTimeout\(hideIfIdle, 1500\);/);
  assert.match(app, /onPointerEnter=\{\(\) => setTopbarHovered\(true\)\}/);
  assert.match(app, /onPointerLeave=\{\(\) => setTopbarHovered\(false\)\}/);
});

test("fullscreen controls stay visible while any top bar menu is open", () => {
  assert.match(app, /\[customTextMenuOpen, fontPickerOpen, healthMenuOpen, isFullscreen, menuOpen, powerPointMenuOpen, scheduleControlsHide, soundMenuOpen, systemMenuOpen, themeMenuOpen, topbarHovered\]/);
  assert.match(app, /scheduleControlsHide\(menuOpen \|\| themeMenuOpen \|\| soundMenuOpen \|\| systemMenuOpen \? 6000 : 2500\)/);
});
