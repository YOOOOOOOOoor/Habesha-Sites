import { ApiError } from "../errors/apiError.js";

export const MAX_MEDIA_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 6_000;
export const MAX_IMAGE_PIXELS = 25_000_000;

export interface InspectedImage {
  mediaType: "image/jpeg" | "image/png";
  extension: "jpg" | "png";
  width: number;
  height: number;
}

function invalidImage(): ApiError {
  return new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a valid JPEG or PNG image.");
}

function validateDimensions(width: number, height: number): void {
  if (width < 1 || height < 1 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) {
    throw new ApiError(422, "IMAGE_DIMENSIONS_UNSUPPORTED", "Image dimensions must be at most 6000 pixels per side and 25 megapixels total.");
  }
}

function inspectPng(bytes: Buffer): InspectedImage {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(signature)
    || bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") throw invalidImage();

  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  validateDimensions(width, height);

  let offset = 8;
  let hasImageData = false;
  let foundEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (length > bytes.length - offset - 12) throw invalidImage();
    if (type === "acTL") throw new ApiError(415, "UNSUPPORTED_IMAGE", "Animated PNG uploads are not supported.");
    if (type === "IDAT") hasImageData = true;
    offset += length + 12;
    if (type === "IEND") {
      foundEnd = length === 0 && offset === bytes.length;
      break;
    }
  }
  if (!hasImageData || !foundEnd) throw invalidImage();
  return { mediaType: "image/png", extension: "png", width, height };
}

const JPEG_START_OF_FRAME_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function inspectJpeg(bytes: Buffer): InspectedImage {
  if (bytes.length < 24 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalidImage();
  let offset = 2;
  let dimensions: { width: number; height: number } | undefined;
  let sawScan = false;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) throw invalidImage();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0x00 || marker === 0xd8 || marker === 0xd9) throw invalidImage();
    if (marker === 0xda) {
      sawScan = true;
      break;
    }
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) throw invalidImage();
    if (JPEG_START_OF_FRAME_MARKERS.has(marker)) {
      if (length < 8) throw invalidImage();
      dimensions = { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += length;
  }

  if (!dimensions || !sawScan || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) throw invalidImage();
  validateDimensions(dimensions.width, dimensions.height);
  return { mediaType: "image/jpeg", extension: "jpg", ...dimensions };
}

/** A public website image: JPEG, PNG or WebP. SVG and other formats are never accepted (SVG can carry script). */
export interface InspectedWebsiteImage {
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
}

function invalidWebsiteImage(): ApiError {
  return new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a valid JPEG, PNG or WebP image.");
}

/** Checks the RIFF container chunk by chunk and reads the canvas size; animated WebP is rejected. */
function inspectWebp(bytes: Buffer): InspectedWebsiteImage {
  if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") throw invalidWebsiteImage();
  const riffEnd = bytes.readUInt32LE(4) + 8;
  if (riffEnd !== bytes.length) throw invalidWebsiteImage();
  let offset = 12;
  let dimensions: { width: number; height: number } | undefined;
  let hasImageData = false;
  let first = true;
  while (offset + 8 <= riffEnd) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (size > riffEnd - data) throw invalidWebsiteImage();
    if (type === "ANIM" || type === "ANMF") throw new ApiError(415, "UNSUPPORTED_IMAGE", "Animated WebP uploads are not supported.");
    if (type === "VP8X") {
      if (!first || size < 10) throw invalidWebsiteImage();
      if ((bytes[data]! & 0x02) !== 0) throw new ApiError(415, "UNSUPPORTED_IMAGE", "Animated WebP uploads are not supported.");
      dimensions = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 };
    } else if (type === "VP8 ") {
      if (size < 10 || bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 || bytes[data + 5] !== 0x2a) throw invalidWebsiteImage();
      dimensions ??= { width: bytes.readUInt16LE(data + 6) & 0x3fff, height: bytes.readUInt16LE(data + 8) & 0x3fff };
      hasImageData = true;
    } else if (type === "VP8L") {
      if (size < 5 || bytes[data] !== 0x2f) throw invalidWebsiteImage();
      const bits = bytes.readUInt32LE(data + 1);
      dimensions ??= { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      hasImageData = true;
    } else if (first) {
      throw invalidWebsiteImage();
    }
    first = false;
    offset = data + size + (size % 2);
  }
  if (offset !== riffEnd || !hasImageData || !dimensions) throw invalidWebsiteImage();
  validateDimensions(dimensions.width, dimensions.height);
  return { mediaType: "image/webp", extension: "webp", ...dimensions };
}

/**
 * Validates a public website image (website media, template defaults, Home page images) from its bytes:
 * JPEG, PNG or WebP, with the same size and dimension limits as every other upload. Browser MIME/name are ignored.
 */
export function inspectWebsiteImage(bytes: Buffer): InspectedWebsiteImage {
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF") {
    if (bytes.length > MAX_MEDIA_FILE_BYTES) throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
    return inspectWebp(bytes);
  }
  try {
    return inspectImage(bytes);
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 415 && error.message === "Upload a valid JPEG or PNG image.") throw invalidWebsiteImage();
    throw error;
  }
}

/** Detects JPEG/PNG from bytes and checks the encoded structure and dimensions; browser MIME/name are ignored. */
export function inspectImage(bytes: Buffer): InspectedImage {
  if (bytes.length < 8 || bytes.length > MAX_MEDIA_FILE_BYTES) {
    throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
  }
  if (bytes[0] === 0x89 && bytes.toString("ascii", 1, 4) === "PNG") return inspectPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return inspectJpeg(bytes);
  throw invalidImage();
}
