import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../errors/apiError.js";
import { inspectImage } from "./imageValidation.js";

function png(width: number, height: number, animated = false): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const makeChunk = (name: string, payload: Buffer) => {
    const chunk = Buffer.alloc(12 + payload.length);
    chunk.writeUInt32BE(payload.length, 0);
    chunk.write(name, 4, "ascii");
    payload.copy(chunk, 8);
    return chunk;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const imageData = Buffer.from([0]);
  return Buffer.concat([
    signature,
    makeChunk("IHDR", header),
    ...(animated ? [makeChunk("acTL", Buffer.alloc(8))] : []),
    makeChunk("IDAT", imageData),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function jpeg(width: number, height: number, includeEnd = true): Buffer {
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x01,
    ...(includeEnd ? [0xff, 0xd9] : []),
  ]);
}

test("sniffs actual PNG and JPEG bytes and returns image dimensions", () => {
  assert.deepEqual(inspectImage(png(640, 480)), { mediaType: "image/png", extension: "png", width: 640, height: 480 });
  assert.deepEqual(inspectImage(jpeg(1280, 720)), { mediaType: "image/jpeg", extension: "jpg", width: 1280, height: 720 });
});

test("rejects non-image bytes, malformed files, animated PNG, and unsafe dimensions", () => {
  for (const value of [Buffer.from("<svg/onload=alert(1)>"), png(0, 1), png(6001, 1), png(5001, 5000), png(10, 10, true), jpeg(10, 10, false), png(10, 10).subarray(0, 30)]) {
    assert.throws(() => inspectImage(value), (error) => error instanceof ApiError);
  }
});

test("rejects a file larger than the configured upload cap", () => {
  assert.throws(() => inspectImage(Buffer.alloc(5 * 1024 * 1024 + 1)), (error) => error instanceof ApiError && error.statusCode === 413);
});
