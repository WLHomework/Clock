import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Custom text can be dragged and edited in place", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const styles = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(source, /customTextDragRef/);
  assert.match(source, /editingCustomText/);
  assert.match(source, /onDoubleClick=\{beginCustomTextEdit\}/);
  assert.match(source, /event\.key === "Enter"/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /commitCustomTextEdit/);
  assert.match(styles, /\.custom-text-layer[\s\S]*position: absolute/);
  assert.match(styles, /\.custom-text-editor/);
});

test("Global shortcuts do not run while an input method is composing custom text", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const shortcutHandler = source.slice(
    source.indexOf("const onCommandShortcut"),
    source.indexOf('window.addEventListener("keydown", onCommandShortcut')
  );

  // Real IMEs deliver keydown as keyCode 229 / "Process" (and keep firing while
  // the composition runs), so the guard cannot rely on the event target alone.
  assert.match(source, /const isImeKeyboardEvent = \(event: KeyboardEvent\) => event\.isComposing/);
  assert.match(source, /event\.keyCode === 229/);
  assert.match(source, /event\.key === "Process"/);
  assert.match(source, /event\.key === "Unidentified"/);
  assert.match(source, /composingRef\.current/);
  assert.match(source, /window\.addEventListener\("compositionstart", onCompositionStart, true\)/);
  assert.match(source, /window\.addEventListener\("compositionend", onCompositionEnd, true\)/);
  assert.match(shortcutHandler, /event\.repeat \|\| isImeKeyboardEvent\(event\)/);
  assert.match(shortcutHandler, /const activeElement = document\.activeElement/);
  // Typing inside any open top-bar panel or in-place editor must not reach I/M/Space.
  assert.match(shortcutHandler, /systemMenuOpen/);
  assert.match(shortcutHandler, /customTextMenuOpen/);
  assert.match(shortcutHandler, /editingCustomText/);
  assert.ok(shortcutHandler.indexOf("isImeKeyboardEvent(event)") < shortcutHandler.indexOf('if (event.key === "F11")'));
});

test("Chinese input keeps the in-place text editor open while composing", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /onBlur=\{\(\) => \{ if \(composingRef\.current\) return; commitCustomTextEdit\(\); \}\}/);
  assert.match(source, /onCompositionEnd=\{\(event\) => \{ setCustomTextDraft\(event\.currentTarget\.value\)/);
  // Space/R must not start or reset the timer while an IME is composing.
  const spaceHandler = source.slice(source.indexOf("const onKeyDown = (event: KeyboardEvent)"), source.indexOf('event.code === "Space"'));
  assert.match(spaceHandler, /isImeKeyboardEvent\(event\)/);
  assert.match(spaceHandler, /document\.activeElement/);
});

test("Double-clicking empty clock space creates custom text at that position", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /handleClockStageDoubleClick/);
  assert.match(source, /event\.currentTarget\.getBoundingClientRect\(\)/);
  assert.match(source, /const x = .*event\.clientX.*bounds\.width/);
  assert.match(source, /const y = .*event\.clientY.*bounds\.height/);
  assert.match(source, /setCustomTextPosition\(\{ x, y \}\)/);
  assert.match(source, /setCustomTextDraft\(""\)/);
  assert.match(source, /onDoubleClick=\{handleClockStageDoubleClick\}/);
});

test("Mini mode supports touch dragging without browser gesture cancellation", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const styles = readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  assert.match(source, /function isHoverPointer\(event: \{ pointerType: string \}\)/);
  assert.match(source, /event\.pointerType === "mouse"/);
  assert.match(source, /outerPosition\(\)/);
  assert.match(source, /setPosition\(new LogicalPosition/);
  assert.match(source, /setPointerCapture\(event\.pointerId\)/);
  assert.match(styles, /\.clock-app\.immersive-mode[\s\S]*touch-action: none/);
  assert.match(styles, /\.immersive-mode \.clock-stage[\s\S]*touch-action: none/);
});
