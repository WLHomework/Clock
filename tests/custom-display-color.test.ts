import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");

test("display colour has a custom option next to the presets", () => {
  assert.match(app, /type DisplayColor = [^;]*\| "custom";/);
  assert.match(app, /const CUSTOM_DISPLAY_COLOR_FALLBACK = "#[0-9a-f]{6}";/);
  assert.match(app, /function displayColorLabel\(color: DisplayColor\)/);
  assert.match(app, /function resolveDisplayColor\(color: DisplayColor, theme: "light" \| "dark", custom: string\)/);
  assert.match(app, /return color === "custom" \? custom : DISPLAY_COLORS\[color\]\[theme\];/);
});

test("custom display colour is remembered and shared with the mini windows", () => {
  assert.match(app, /const \[customDisplayColor, setCustomDisplayColor\] = useState\(\(\) => localStorage\.getItem\("clock-display-custom-color"\)/);
  assert.match(app, /localStorage\.setItem\("clock-display-custom-color", customDisplayColor\)/);
  assert.match(app, /customDisplayColor: string;/);
  assert.match(app, /customDisplayColor: CUSTOM_DISPLAY_COLOR_FALLBACK,/);
  assert.match(app, /customDisplayColor: event\.payload\.customDisplayColor,/);
});

test("screen picker can target the display colour", () => {
  assert.match(app, /const colorPickTargetRef = useRef<"display" \| "text">\("text"\);/);
  assert.match(app, /if \(colorPickTargetRef\.current === "display"\) \{\s*setCustomDisplayColor\(event\.payload\);\s*setDisplayColor\("custom"\);/);
  assert.match(app, /const openScreenColorPicker = async \(target: "display" \| "text" = "text"\)/);
  assert.match(app, /case "pick-display-color":\s*void openScreenColorPicker\("display"\);/);
});

test("each colour menu offers the custom row", () => {
  assert.equal(app.match(/className="color-custom-row"/g)?.length, 3);
  assert.match(app, /aria-label="自定义数字颜色"/);
  assert.match(app, /className="display-color-pick" type="button" title="从屏幕取色"/);
  assert.match(css, /\.color-custom-row \{/);
  assert.match(css, /\.display-color-input::-webkit-color-swatch \{/);
});
