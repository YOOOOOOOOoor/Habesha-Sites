import assert from "node:assert/strict";
import { test } from "node:test";
import { isSlow, staysSlow } from "./frameRate.js";

const frames = (...groups: Array<[count: number, milliseconds: number]>) => groups.flatMap(([count, milliseconds]) => Array<number>(count).fill(milliseconds));

test("smooth screens are never called slow, whatever their refresh rate", () => {
  assert.equal(isSlow(frames([60, 16.7])), false, "60 a second");
  assert.equal(isSlow(frames([120, 8.3])), false, "120 a second");
  assert.equal(isSlow(frames([58, 16.7], [1, 50])), false, "one dropped frame");
});

test("battery saver's steady 30 frames a second does not open the guide", () => {
  assert.equal(isSlow(frames([30, 33.3])), false);
});

test("an uneven or very low frame rate counts as slow", () => {
  assert.equal(isSlow(frames([10, 16.7], [16, 50])), true, "a 60 Hz screen that keeps dropping frames");
  assert.equal(isSlow(frames([15, 66])), true, "15 a second");
  assert.equal(isSlow(frames([4, 250])), true, "4 a second");
  assert.equal(isSlow([]), false, "nothing drawn yet");
});

test("a single stutter is not enough: it has to stay slow", () => {
  assert.equal(staysSlow([true, true, true]), false);
  assert.equal(staysSlow([true, false, true, true, true]), true);
  assert.equal(staysSlow([true, true, true, true, false, false, false, false]), false, "it recovered");
});
