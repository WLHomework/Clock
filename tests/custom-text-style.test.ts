import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");

test("selecting the custom text shows a frame with corner handles", () => {
  assert.match(app, /const \[customTextSelected, setCustomTextSelected\] = useState\(false\);/);
  assert.match(app, /customTextSelected \? "is-selected" : ""/);
  assert.match(app, /\["nw", "ne", "sw", "se"\] as const/);
  assert.match(app, /className=\{`custom-text-handle custom-text-handle-\$\{corner\}`\}/);
  assert.match(app, /setCustomTextSelected\(true\);/);
  assert.match(css, /\.custom-text-layer\.is-selected \{/);
  assert.match(css, /\.custom-text-layer\.is-selected \{[^}]*outline: 1px dashed var\(--color-focus\);/);
  for (const corner of ["nw", "ne", "sw", "se"]) {
    assert.match(css, new RegExp(`\\.custom-text-handle-${corner} \\{[^}]*cursor:`));
  }
  assert.match(css, /\.custom-text-handle \{[^}]*touch-action: none;/);
});

test("dragging a corner handle scales the text like a window resize", () => {
  assert.match(app, /const customTextResizeRef = useRef<\{ startSize: number; startDistance: number; centerX: number; centerY: number \} \| null>\(null\);/);
  assert.match(app, /const beginCustomTextResize = \(event: React\.PointerEvent<HTMLElement>\) => \{/);
  assert.match(app, /startDistance: Math\.max\(12, Math\.hypot\(event\.clientX - centerX, event\.clientY - centerY\)\)/);
  assert.match(app, /const ratio = Math\.hypot\(event\.clientX - resize\.centerX, event\.clientY - resize\.centerY\) \/ resize\.startDistance;/);
  assert.match(app, /setCustomTextSize\(Math\.max\(12, Math\.min\(240, Math\.round\(resize\.startSize \* ratio\)\)\)\);/);
  const resize = app.slice(app.indexOf("const beginCustomTextResize"), app.indexOf("const endCustomTextResize"));
  assert.match(resize, /event\.stopPropagation\(\);/);
  assert.match(resize, /setPointerCapture\(event\.pointerId\)/);
});

test("right-clicking the custom text opens its own style menu", () => {
  assert.match(app, /onContextMenu=\{openCustomTextStyleMenu\}/);
  assert.match(app, /const openCustomTextStyleMenu = \(event: ReactMouseEvent<HTMLElement>\) => \{/);
  const open = app.slice(app.indexOf("const openCustomTextStyleMenu"), app.indexOf("const removeCustomText"));
  assert.match(open, /event\.preventDefault\(\);/);
  assert.match(open, /event\.stopPropagation\(\);/);
  assert.match(open, /setCustomTextSelected\(true\);/);
  assert.match(open, /setCustomTextStyleMenu\(\{/);
  assert.match(app, /customTextStyleMenu && customText && createPortal/);
  assert.match(app, /className="custom-text-style-menu"\s*\n\s*role="menu"\s*\n\s*aria-label="自定义文字样式"/);
  const menu = app.slice(app.indexOf('className="custom-text-style-menu"'), app.indexOf('className="custom-text-style-menu"') + 4200);
  assert.match(menu, /onPointerDown=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(menu, /CUSTOM_TEXT_COLORS\.map\(\(color\)/);
  assert.match(menu, /aria-label=\{`文字颜色 \$\{color\}`\}/);
  assert.match(menu, /aria-label="自定义文字颜色"/);
  assert.match(menu, /aria-label="从屏幕取色"/);
  assert.match(menu, /aria-label="文字大小"/);
  assert.match(menu, /availableFonts\.map\(\(font\) => <option key=\{font\} value=\{font\}>\{font\}<\/option>\)/);
  assert.match(menu, /编辑文字/);
  assert.match(menu, /beginCustomTextEdit\(\);/);
  assert.match(menu, /删除/);
  assert.match(menu, /removeCustomText/);
});

test("the style menu closes on outside clicks and Escape but keeps the selection", () => {
  assert.match(app, /if \(!target\.closest\("\.custom-text-style-menu"\)\) \{\s*setCustomTextStyleMenu\(null\);\s*if \(!target\.closest\("\.custom-text-layer"\)\) setCustomTextSelected\(false\);/);
  assert.match(app, /if \(!customTextStyleMenu\) return;\s*const onKeyDown = \(event: KeyboardEvent\) => \{/);
  assert.match(app, /if \(event\.key !== "Escape"\) return;/);
  assert.match(app, /setCustomTextStyleMenu\(null\);\s*\};\s*window\.addEventListener\("keydown", onKeyDown, true\);/);
});

test("the style menu edits the same persisted custom text settings", () => {
  assert.match(app, /const removeCustomText = \(\) => \{\s*setCustomText\(""\);/);
  assert.match(app, /onChange=\{\(event\) => setCustomTextColor\(event\.target\.value\)\}/);
  assert.match(app, /onChange=\{\(event\) => setCustomTextSize\(Number\(event\.target\.value\)\)\}/);
  assert.match(app, /type="range" min="12" max="240"/);
  assert.match(app, /Math\.min\(240, size \+ 2\)/);
  assert.match(app, /type="number" min="12" max="240"/);
  assert.match(app, /onChange=\{\(event\) => setCustomTextFont\(event\.target\.value\)\}/);
  assert.match(app, /localStorage\.setItem\("clock-custom-text-size", String\(customTextSize\)\)/);
  assert.match(app, /localStorage\.setItem\("clock-custom-text-font", customTextFont\)/);
  assert.match(css, /\.custom-text-style-colors \{/);
  assert.match(css, /\.custom-text-style-swatch\.is-active \{/);
  assert.match(css, /\.custom-text-style-range \{/);
  assert.match(css, /\.custom-text-style-select \{/);
});
