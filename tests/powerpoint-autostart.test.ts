import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Tauri monitors PowerPoint and WPS slide show windows", () => {
  const source = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(source, /EnumWindows/);
  assert.match(source, /POWERPNT\.EXE/);
  assert.match(source, /WPP\.EXE/);
  assert.match(source, /screenClass/);
  assert.match(source, /powerpoint-slideshow-started/);
  assert.match(source, /powerpoint-slideshow-stopped/);
  assert.match(source, /fn slideshow_active\(\) -> bool/);
  assert.match(source, /generate_handler!\[\s*startup_mode,\s*slideshow_active,\s*list_system_fonts[^\]]*\]/);
});

test("PowerPoint slide show starts an idle countdown or force-resets from its preset", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const listener = source.slice(source.indexOf("const startCountdownFromPowerPoint"), source.indexOf("  const reset =", source.indexOf("const startCountdownFromPowerPoint")));

  assert.match(source, /listen\("powerpoint-slideshow-started"/);
  assert.match(listener, /modeRef\.current !== "countdown"/);
  assert.match(listener, /if \(powerPointResetOnStartRef\.current\)/);
  assert.match(listener, /const duration = configuredCountdownRef\.current/);
  assert.match(listener, /setCountdownLeft\(duration\)/);
  assert.match(listener, /setCountdownEnd\(Date\.now\(\) \+ duration\)/);
  assert.match(listener, /setRunning\(true\)/);
  assert.match(listener, /if \(runningRef\.current \|\| countdownLeftRef\.current <= 0\) return false/);
  assert.match(listener, /powerPointResetOnStartRef\.current/);
  assert.match(listener, /runningRef\.current = true/);
  assert.match(listener, /toggleRunningRef\.current\(\)/);
  assert.match(listener, /invoke<boolean>\("slideshow_active"\)/);
});

test("Countdown completion clears synchronous refs for a subsequent PowerPoint restart", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const completion = source.slice(source.indexOf("if (next === 0)"), source.indexOf("if (windowTransition === \"idle\")", source.indexOf("if (next === 0)")));

  assert.match(completion, /countdownLeftRef\.current = 0/);
  assert.match(completion, /runningRef\.current = false/);
  assert.match(completion, /setRunning\(false\)/);
});

test("PowerPoint slide show end follows the configured behavior", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const listener = source.slice(source.indexOf("const pauseCountdownForPowerPointEnd"), source.indexOf("  const reset =", source.indexOf("const pauseCountdownForPowerPointEnd")));

  assert.match(source, /clock-powerpoint-end-behavior/);
  assert.match(source, /clock-powerpoint-only-auto/);
  assert.match(listener, /listen\("powerpoint-slideshow-stopped"/);
  assert.match(listener, /powerPointEndBehaviorRef\.current/);
  assert.match(listener, /powerPointOnlyAutoRef\.current/);
  assert.match(listener, /behavior === "reset"/);
  assert.doesNotMatch(listener, /modeRef\.current !== "countdown" \|\| !runningRef\.current/);
  assert.match(listener, /else if \(runningRef\.current\)/);
  assert.match(listener, /runningRef\.current = false/);
  assert.match(listener, /toggleRunningRef\.current\(\)/);
});

test("PowerPoint controls are grouped in a concise settings submenu", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(source, /clock-powerpoint-enabled/);
  assert.match(source, /clock-powerpoint-auto-start/);
  assert.match(source, /clock-powerpoint-reset-on-start/);
  assert.match(source, /clock-powerpoint-end-behavior/);
  assert.match(source, /clock-powerpoint-only-auto/);
  assert.match(source, />启用联动</);
  assert.match(source, />自动开始</);
  assert.match(source, />开始重置</);
  assert.match(source, />结束行为</);
  assert.match(source, />只控自动计时</);
  assert.doesNotMatch(source, /PPT 结束，倒计时已暂停|PPT 结束，倒计时已重置/);
  assert.doesNotMatch(source, /PPT 放映结束时暂停倒计时/);
});

test("PPT and health submenus close each other when opened", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /setHealthMenuOpen\(false\);\s*setPowerPointMenuOpen\(true\)/);
  assert.match(source, /setPowerPointMenuOpen\(false\);\s*setHealthMenuOpen\(true\)/);
  assert.doesNotMatch(source, /setPowerPointMenuOpen\(\(open\) => !open\)/);
  assert.doesNotMatch(source, /setHealthMenuOpen\(\(open\) => !open\)/);
});

test("System submenus open on pointer entry and close on exit", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const styles = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /onPointerEnter=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; setPowerPointMenuOpen\(false\); setHealthMenuOpen\(false\); setCustomTextMenuOpen\(true\); \}\}/);
  assert.match(source, /onPointerLeave=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; if \(holdMenusForIme\(\)\) \{ rememberImeLeave\(event\); return; \} if \(colorPickerBusyRef\.current\) return; setCustomTextMenuOpen\(false\); setFontPickerOpen\(false\); \}\}/);
  assert.match(source, /onPointerEnter=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; setCustomTextMenuOpen\(false\); setFontPickerOpen\(false\); setHealthMenuOpen\(false\); setPowerPointMenuOpen\(true\); \}\}/);
  assert.match(source, /onPointerLeave=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; if \(holdMenusForIme\(\)\) \{ rememberImeLeave\(event\); return; \} setPowerPointMenuOpen\(false\); \}\}/);
  assert.match(source, /onPointerEnter=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; setCustomTextMenuOpen\(false\); setFontPickerOpen\(false\); setPowerPointMenuOpen\(false\); setHealthMenuOpen\(true\); \}\}/);
  assert.match(source, /onPointerLeave=\{\(event\) => \{ if \(!isHoverPointer\(event\)\) return; if \(holdMenusForIme\(\)\) \{ rememberImeLeave\(event\); return; \} setHealthMenuOpen\(false\); \}\}/);
  assert.match(styles, /\.system-submenu \{[\s\S]*right: 100%;/);
});
