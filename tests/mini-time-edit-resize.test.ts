import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("editing time in Mini mode does not schedule an automatic resize", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const resizeEffect = source.slice(
    source.indexOf("useEffect(() => {\n    if (!isImmersive || !timeDisplayRef.current"),
    source.indexOf("  useEffect(() => {\n    if (!isImmersive || !appRootRef.current)")
  );

  assert.match(resizeEffect, /if \(editingTime\) return;/);
  assert.match(resizeEffect, /\[editingTime, immersiveFontSize, isImmersive, mode/);
  assert.doesNotMatch(source, /immersiveSkipResizeRef/);
});

test("changing the time format in Mini mode preserves the window size", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const formatAction = source.slice(source.indexOf('case "format":'), source.indexOf('case "color":'));

  assert.doesNotMatch(source, /immersiveSkipResizeRef/);
  assert.match(formatAction, /setTimeFormatDigits\(event\.payload\.value\);/);
});

test("rapid Mini submenu changes invalidate stale window-open requests", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const submenuOpen = app.slice(app.indexOf("const openMiniContextSubmenuWindow"), app.indexOf("  useEffect(() => {", app.indexOf("const openMiniContextSubmenuWindow")));

  assert.match(app, /miniContextSubmenuRequestRef = useRef\(0\)/);
  assert.match(submenuOpen, /const requestId = \+\+miniContextSubmenuRequestRef\.current;/);
  assert.match(submenuOpen, /requestId !== miniContextSubmenuRequestRef\.current/);
});

test("Mini mode does not expose video export", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const miniMenu = app.slice(app.indexOf("export function MiniContextMenuApp"), app.indexOf("export function MiniContextSubmenuApp"));

  assert.doesNotMatch(app, /action: "export"/);
  assert.doesNotMatch(miniMenu, /导出视频|Download/);
  assert.doesNotMatch(app, /openExportWindow/);
  assert.doesNotMatch(app, /export-window/);
  assert.doesNotMatch(main, /ExportWindowApp|isExportWindow|export-window/);
});

test("Regular export remains available in the main window", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(app, /setExportOpen\(true\)/);
  assert.match(app, /startVideoExport/);
});

test("Mini mode exposes fullscreen through its menu and F11", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const miniMenu = app.slice(app.indexOf("export function MiniContextMenuApp"), app.indexOf("export function MiniContextSubmenuApp"));
  const fullscreenToggle = app.slice(app.indexOf("const toggleFullscreen"), app.indexOf("  useEffect(() => {", app.indexOf("const toggleFullscreen")));
  const fullscreenFromMini = app.slice(app.indexOf("const toggleFullscreenFromMini"), app.indexOf("  useEffect(() => {", app.indexOf("const toggleFullscreenFromMini")));
  const shortcut = app.slice(app.indexOf('if (event.key === "F11")'), app.indexOf("      if (isEditing", app.indexOf('if (event.key === "F11")')));
  const immersiveEscape = app.slice(app.indexOf("const exitImmersiveWithEscape"), app.indexOf("    window.addEventListener(\"keydown\", exitImmersiveWithEscape", app.indexOf("const exitImmersiveWithEscape")));
  const actionListener = app.slice(app.indexOf('listen<MiniContextAction>'), app.indexOf('      }),', app.indexOf('listen<MiniContextAction>')));

  assert.match(app, /\{ action: "toggle-fullscreen" \}/);
  assert.match(miniMenu, /sendAction\(\{ action: "toggle-fullscreen" \}\)/);
  assert.doesNotMatch(miniMenu, /disabled title="Mini 模式不支持全屏"/);
  assert.doesNotMatch(fullscreenToggle, /if \(isImmersive \|\| windowTransition/);
  assert.match(shortcut, /void \(isImmersive \? toggleFullscreenFromMini\(\) : toggleFullscreen\(\)\);/);
  assert.match(immersiveEscape, /\|\| isFullscreen/);
  assert.match(actionListener, /case "toggle-fullscreen":\s*void toggleFullscreenFromMini\(\);/);
  assert.match(
    fullscreenFromMini,
    /const wasFullscreenBeforeMini = immersiveWasFullscreenRef\.current;\s*await toggleImmersive\(\);[\s\S]*if \(!wasFullscreenBeforeMini\) \{\s*await toggleFullscreen\(\);/
  );
  assert.match(app, /if \(isFullscreen && !immersiveWasFullscreenRef\.current\)/);
});

test("Mini context menu stays inside the monitor work area", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const openMenu = app.slice(app.indexOf("const openMiniContextWindow"), app.indexOf("const openMiniContextSubmenuWindow"));

  assert.match(app, /monitorFromPoint/);
  assert.match(openMenu, /const menuWidth = 224/);
  assert.match(openMenu, /const menuHeight = 520/);
  assert.match(openMenu, /x - menuWidth/);
  assert.match(openMenu, /Math\.max\(workLeft/);
  assert.match(openMenu, /Math\.min\(.*workRight - menuWidth/);
  assert.match(openMenu, /y - menuHeight/);
});

test("Mini window fits the clock text and keeps remembering its size", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(app, /clock-immersive-window-size/);
  assert.match(app, /localStorage\.setItem\("clock-immersive-window-size"/);
  assert.match(app, /immersivePendingPositionRef\.current = null;/);
  assert.match(app, /resizeMiniWindowToContent\(undefined, pendingPosition\)/);
  // Only entering Mini mode places the window; later resizes keep its position.
  assert.match(app, /const placeOnEntry = immersiveEntryPlacementRef\.current;/);
  assert.match(app, /if \(placeOnEntry\) void resizeMiniWindowToContent\(undefined, pendingPosition\);\n        else void resizeMiniWindowToContent\(\);/);
  assert.match(app, /Math\.ceil\(bounds\.width\) \+ 16/);
  assert.match(app, /Math\.ceil\(bounds\.height\) \+ 10/);
  // Layout size, not the transformed rect, or the window shrinks mid-transition.
  assert.match(app, /displayElement\.offsetWidth/);
  assert.doesNotMatch(app, /displayElement\.getBoundingClientRect/);
  assert.match(app, /setMinSize\(new LogicalSize\(20, 20\)\)/);
  assert.match(app, /"--immersive-font-size": `\$\{immersiveFontSize\}px`/);
  assert.doesNotMatch(app, /immersiveViewportWidth/);
  assert.match(app, /if \(isImmersive && logicalWindowSize\.width >= 120 && logicalWindowSize\.height >= 60\)/);
});

test("Mini mode removes the card padding so the window hugs the text", () => {
  const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(css, /\.immersive-mode \.clock-stage \{\n  padding: 0;/);
});

test("time format menu offers a compact minutes:seconds option", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(app, /const TIME_FORMATS = \[3, 2, 1, 0, -1\] as const;/);
  assert.match(app, /\[-1\]: "00:00",/);
  assert.match(app, /if \(fractionDigits < 0\) \{\n    return \{ main: `\$\{pad\(Math\.floor\(safe \/ 60_000\)\)\}:\$\{pad\(Math\.floor\(\(safe % 60_000\) \/ 1_000\)\)\}`, fraction: "" \};/);
  assert.match(app, /const partKey = timeFormatDigits < 0 \? TIME_PART_KEYS\[index \+ 1\] : TIME_PART_KEYS\[index\];/);
});

test("video export follows the compact minutes:seconds format", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const exporter = readFileSync(new URL("../src/videoExport.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(app, /hideHours: timeFormatDigits < 0,/);
  assert.match(exporter, /hideHours\?: boolean;/);
  assert.match(exporter, /if \(hideHours\) \{/);
  assert.match(exporter, /formatCountdown\(remainingMilliseconds, fractionDigits, hideHours\)/);
});
