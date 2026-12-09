import assert from "node:assert/strict";
import test from "node:test";
import { calculatePreviewScale, previewDevicePresets, previewFrame } from "./previewScale.js";

test("outer frame stays fixed while device modes use responsive CSS viewports", () => {
  assert.deepEqual(previewFrame, { width: 428, height: 636 });
  assert.deepEqual(previewDevicePresets, {
    desktop: { width: 1000, height: 1485 },
    tablet: { width: 800, height: 1190 },
    mobile: { width: 375, height: 812 },
  });
  assert.ok(previewDevicePresets.desktop.width > previewDevicePresets.tablet.width);
});

test("preview scales the fixed frame to panel width, independently of device viewport dimensions", () => {
  assert.equal(calculatePreviewScale(360, previewFrame.width), 360 / 428);
  assert.equal(calculatePreviewScale(428, previewFrame.width), 1);
  assert.equal(calculatePreviewScale(900, previewFrame.width), 1);
});

test("preview scaling handles unmeasured and invalid dimensions safely", () => {
  assert.equal(calculatePreviewScale(0, previewFrame.width), 1);
  assert.equal(calculatePreviewScale(300, 0), 1);
  assert.equal(calculatePreviewScale(Number.NaN, 1440), 1);
});
