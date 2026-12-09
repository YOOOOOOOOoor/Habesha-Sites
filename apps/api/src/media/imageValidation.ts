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

/** Detects JPEG/PNG from bytes and checks the encoded structure and dimensions; browser MIME/name are ignored. */
export function inspectImage(bytes: Buffer): InspectedImage {
  if (bytes.length < 8 || bytes.length > MAX_MEDIA_FILE_BYTES) {
    throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
  }
  if (bytes[0] === 0x89 && bytes.toString("ascii", 1, 4) === "PNG") return inspectPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return inspectJpeg(bytes);
  throw invalidImage();
}
