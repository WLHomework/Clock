import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = () => readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the settings text field is uncontrolled and composition safe", () => {
  const tsx = source();
  const line = tsx.slice(tsx.indexOf('aria-label="自定义文字"') - 300, tsx.indexOf('aria-label="自定义文字"'));

  assert.match(line, /ref=\{customTextSettingsRef\}/);
  assert.match(line, /defaultValue=\{customText\}/);
  assert.match(line, /if \(!\(event.nativeEvent as InputEvent\).isComposing\) setCustomText\(event.target.value\)/);
  assert.doesNotMatch(tsx, /value=\{customText\}[^A-Za-z]/);
});

test("the inline overlay editor is uncontrolled and composition safe", () => {
  const tsx = source();
  const start = tsx.indexOf("custom-text-layer custom-text-editor");

  assert.ok(start > -1);
  const editor = tsx.slice(start, start + 1400);
  assert.match(editor, /defaultValue=\{customTextDraft\}/);
  assert.doesNotMatch(editor, /value=\{customTextDraft\}/);
  assert.match(editor, /onCompositionEnd=\{\(event\) => \{ setCustomTextDraft\(event.currentTarget.value\);/);
  assert.match(editor, /if \(document.activeElement !== event.currentTarget\) event.currentTarget.focus\(\)/);
  assert.match(editor, /onBlur=\{\(\) => \{ if \(composingRef.current\) return; commitCustomTextEdit\(\); \}\}/);
  assert.match(editor, /if \(event.nativeEvent.isComposing\) return;/);
});

test("the settings field resyncs when the text changes elsewhere", () => {
  const tsx = source();

  assert.match(tsx, /const customTextSettingsRef = useRef<HTMLInputElement>\(null\);/);
  assert.match(tsx, /if \(input\.value !== customText\) input\.value = customText;/);
  assert.match(tsx, /\}, \[customText\]\);/);
});

test("the IME candidate window does not close the settings panel", () => {
  const tsx = source();

  // WebView2 fires pointerleave for the element under the pointer while the
  // topmost IME candidate window is shown, so hover-close must yield to it.
  assert.match(tsx, /const lastCompositionAtRef = useRef\(0\);/);
  assert.match(tsx, /const holdMenusForIme = \(\) =>/);
  assert.match(tsx, /composingRef\.current \|\| Date\.now\(\) - lastCompositionAtRef\.current < 700/);
  assert.match(tsx, /lastCompositionAtRef\.current = Date\.now\(\);/);

  // The suppressed leave is remembered and re-applied after the composition ends.
  assert.match(tsx, /const pendingImeLeaveRef = useRef<\{ x: number; y: number \} \| null>\(null\);/);
  assert.match(tsx, /const rememberImeLeave = \(event: \{ clientX: number; clientY: number \}\) => \{/);
  assert.match(tsx, /document\.elementFromPoint\(pending\.x, pending\.y\)/);
  assert.match(tsx, /if \(!hit\?\.closest\("\.system-picker"\)\) closeTopbarMenusRef\.current\?\.\(\);/);

  const systemPicker = tsx.slice(tsx.indexOf('className="system-picker"'), tsx.indexOf('className="system-picker"') + 900);
  assert.match(systemPicker, /if \(holdMenusForIme\(\)\) \{ rememberImeLeave\(event\); return; \}/);
  const customWrap = tsx.slice(tsx.indexOf("setCustomTextMenuOpen(true); }"));
  assert.match(customWrap, /if \(holdMenusForIme\(\)\) \{ rememberImeLeave\(event\); return; \}/);
});
