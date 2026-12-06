import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = () => readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const styles = () => readFileSync(new URL("../src/App.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the clock display font fills the stage at every window size", () => {
  const tsx = source();
  const effect = tsx.slice(tsx.indexOf("useLayoutEffect(() => {\n    if (isImmersive) {"), tsx.indexOf("  const changeFontSize = (direction: -1 | 1) => {"));

  assert.match(effect, /const clockStageRef = useRef<HTMLElement>\(null\);|clockStageRef\.current/);
  assert.match(effect, /stage\.clientWidth - parseFloat\(styles\.paddingLeft\) - parseFloat\(styles\.paddingRight\)/);
  assert.match(effect, /const fill = \{ small: 0\.55, medium: 0\.7, large: 0\.85, xlarge: 1 \}\[fontSize\];/);
  assert.match(effect, /context\.measureText\(text\)\.width/);
  assert.match(effect, /new ResizeObserver\(measure\)/);
  assert.match(tsx, /"--clock-font-size": stageFontSize \? `\$\{stageFontSize\}px` : undefined/);
  assert.match(tsx, /<section ref=\{clockStageRef\} className="clock-stage"/);
});

test("the display no longer caps its font with fixed viewport units", () => {
  const css = styles();
  const ruleStart = css.indexOf(".time-display {\n  display: flex;\n  align-items: baseline;\n  justify-content: center;\n  width: 100%;");
  const displayRule = css.slice(ruleStart, ruleStart + 600);

  assert.match(displayRule, /width: 100%;/);
  assert.match(displayRule, /font-size: var\(--clock-font-size\);/);
  assert.doesNotMatch(displayRule, /19vw/);
  assert.doesNotMatch(displayRule, /1060px/);
});
