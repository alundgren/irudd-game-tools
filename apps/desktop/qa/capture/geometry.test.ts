import assert from "node:assert/strict";
import { test } from "node:test";
import { bitmapSize, captureRect, fitLongEdge } from "../../src/main/capture-geometry.js";

test("capture bounds stay inside the content at fractional coordinates and zoom", () => {
  const bounds = { left: 1.1, top: 2.1, right: 801.9, bottom: 602.9 };
  const content = { width: 900, height: 700 };
  assert.deepEqual(captureRect(bounds, 1, content), { x: 2, y: 3, width: 799, height: 599 });
  assert.deepEqual(captureRect(bounds, 1.25, content), { x: 2, y: 3, width: 898, height: 697 });
  assert.deepEqual(
    captureRect({ ...bounds, left: -30, top: -10, right: 1200, bottom: 1000 }, 1, content),
    { x: 0, y: 0, ...content },
  );
  assert.equal(captureRect({ ...bounds, left: NaN }, 1, content), null);
  assert.equal(captureRect(bounds, NaN, content), null);
  assert.equal(captureRect({ ...bounds, left: 1000 }, 1, content), null);
});

test("backing pixels at 1x and 2x fit the cap without stretching or upscaling", () => {
  assert.deepEqual(bitmapSize(1216, 535, 1), { width: 1216, height: 535 });
  const size = bitmapSize(1216, 535, 2);
  assert.deepEqual(size, { width: 2432, height: 1070 });
  assert.deepEqual(fitLongEdge(size.width, size.height, 1568), { width: 1568, height: 690 });
  assert.deepEqual(fitLongEdge(690, 1568, 1568), { width: 690, height: 1568 });
  assert.deepEqual(fitLongEdge(1216, 535, 1568), { width: 1216, height: 535 });
  assert.deepEqual(fitLongEdge(40, 20, 1), { width: 1, height: 1 });
  assert.equal(fitLongEdge(1200, NaN, 1568), null);
});
