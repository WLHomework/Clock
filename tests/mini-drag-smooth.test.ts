import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = () => readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("touch dragging coalesces window moves to one per animation frame", () => {
  const tsx = source();
  const schedule = tsx.slice(tsx.indexOf("const scheduleImmersiveWindowMove"), tsx.indexOf("const stopImmersiveWindowMove"));

  assert.match(schedule, /miniMovePendingRef\.current = target;/);
  assert.match(schedule, /if \(miniMoveRafRef\.current\) return;/);
  assert.match(schedule, /window\.requestAnimationFrame\(\(\) => \{/);
  assert.match(schedule, /const pending = miniMovePendingRef\.current;/);
  assert.doesNotMatch(schedule, /await getCurrentWindow\(\)\.setPosition/);
});

test("window moves are serialised so they cannot complete out of order", () => {
  const tsx = source();
  const apply = tsx.slice(tsx.indexOf("const applyImmersiveWindowPosition"), tsx.indexOf("const scheduleImmersiveWindowMove"));

  assert.match(apply, /if \(miniMoveInFlightRef\.current\) \{/);
  assert.match(apply, /miniMovePendingRef\.current = target;/);
  assert.match(apply, /await getCurrentWindow\(\)\.setPosition\(new PhysicalPosition\(Math\.round\(target\.x\), Math\.round\(target\.y\)\)\)/);
  assert.match(apply, /finally \{/);
  assert.match(apply, /void applyImmersiveWindowPosition\(pending\);/);
});

test("the drag starts as soon as the window position arrives", () => {
  const tsx = source();

  assert.match(tsx, /current\.windowPosition = \{ x: position\.x, y: position\.y \};/);
  assert.match(tsx, /if \(current\.started\) \{/);
  assert.match(tsx, /stopImmersiveWindowMove\(\);/);
});
