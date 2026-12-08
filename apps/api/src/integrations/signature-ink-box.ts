/**
 * Finds the inked area of an uploaded signature PNG, so the certificate can print the signature
 * itself instead of the whole canvas. Signatures are often exported on a large square canvas with
 * wide transparent (or white) margins; fitting that canvas into the short, wide signature slot
 * shrank Risha's signature to a third of the slot (Naji 2026-12-08, "signature is not coming properly").
 *
 * A minimal PNG reader (8-bit, non-interlaced, any colour type) built on zlib: the API has no image
 * library and this only needs a bounding box. Anything it cannot read returns null and the caller
 * places the whole image as before.
 */

import { inflateSync } from 'node:zlib';

export interface InkBox { x: number; y: number; w: number; h: number; imageWidth: number; imageHeight: number }

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Alpha at or below this is background. */
const MIN_ALPHA = 24;
/** A pixel whose R, G and B are all at or above this is paper, not ink. */
const PAPER = 235;

interface Png { width: number; height: number; colorType: number; data: Buffer; palette: Buffer | null; trns: Buffer | null }

function readPng(buf: Buffer): Png | null {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  let off = 8;
  let width = 0, height = 0, colorType = -1;
  let palette: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (body.length !== len) return null;
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const bitDepth = body[8], interlace = body[12];
      colorType = body[9] ?? -1;
      if (bitDepth !== 8 || interlace !== 0 || !(colorType in CHANNELS)) return null;
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (width <= 0 || height <= 0 || width * height > 25_000_000 || idat.length === 0) return null;
  try {
    return { width, height, colorType, data: inflateSync(Buffer.concat(idat)), palette, trns };
  } catch {
    return null;
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Reverses the per-row PNG filters into raw pixel rows (null when the data is short or malformed). */
function unfilter(png: Png): Buffer | null {
  const bpp = CHANNELS[png.colorType] ?? 0;
  const stride = png.width * bpp;
  if (png.data.length < (stride + 1) * png.height) return null;
  const out = Buffer.alloc(stride * png.height);
  for (let y = 0; y < png.height; y++) {
    const filter = png.data[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let i = 0; i < stride; i++) {
      const raw = png.data[src + i] ?? 0;
      const left = i >= bpp ? (out[row + i - bpp] ?? 0) : 0;
      const up = y > 0 ? (out[row - stride + i] ?? 0) : 0;
      const upLeft = y > 0 && i >= bpp ? (out[row - stride + i - bpp] ?? 0) : 0;
      let v: number;
      switch (filter) {
        case 0: v = raw; break;
        case 1: v = raw + left; break;
        case 2: v = raw + up; break;
        case 3: v = raw + ((left + up) >> 1); break;
        case 4: v = raw + paeth(left, up, upLeft); break;
        default: return null;
      }
      out[row + i] = v & 0xff;
    }
  }
  return out;
}

function isInk(png: Png, px: Buffer, i: number): boolean {
  let r: number, g: number, b: number, a = 255;
  switch (png.colorType) {
    case 0: r = g = b = px[i] ?? 0; if (png.trns && png.trns.length >= 2 && png.trns.readUInt16BE(0) === r) a = 0; break;
    case 2: r = px[i] ?? 0; g = px[i + 1] ?? 0; b = px[i + 2] ?? 0; break;
    case 3: {
      const idx = px[i] ?? 0;
      r = png.palette?.[idx * 3] ?? 0; g = png.palette?.[idx * 3 + 1] ?? 0; b = png.palette?.[idx * 3 + 2] ?? 0;
      a = png.trns?.[idx] ?? 255;
      break;
    }
    case 4: r = g = b = px[i] ?? 0; a = px[i + 1] ?? 0; break;
    default: r = px[i] ?? 0; g = px[i + 1] ?? 0; b = px[i + 2] ?? 0; a = px[i + 3] ?? 0;
  }
  return a > MIN_ALPHA && !(r >= PAPER && g >= PAPER && b >= PAPER);
}

/**
 * The bounding box of the signature's ink (plus a small margin so strokes are not cut), in image
 * pixels. Null for a non-PNG, an unsupported PNG, or a blank image.
 */
export function signatureInkBox(buf: Buffer): InkBox | null {
  const png = readPng(buf);
  if (!png) return null;
  const px = unfilter(png);
  if (!px) return null;
  const bpp = CHANNELS[png.colorType] ?? 1;
  let minX = png.width, minY = png.height, maxX = -1, maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (!isInk(png, px, (y * png.width + x) * bpp)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const pad = Math.max(2, Math.round(Math.max(maxX - minX, maxY - minY) * 0.02));
  const x = Math.max(0, minX - pad), y = Math.max(0, minY - pad);
  const right = Math.min(png.width, maxX + 1 + pad), bottom = Math.min(png.height, maxY + 1 + pad);
  return { x, y, w: right - x, h: bottom - y, imageWidth: png.width, imageHeight: png.height };
}

export interface Slot { x: number; y: number; w: number; h: number }

/**
 * Where to draw a crop of `crop.w` x `crop.h` inside `slot`: as large as fits, centred
 * horizontally and resting on the slot's bottom edge (just above the signatory label).
 */
export function placeInSlot(crop: { w: number; h: number }, slot: Slot): { x: number; y: number; w: number; h: number; scale: number } {
  const scale = Math.min(slot.w / crop.w, slot.h / crop.h);
  const w = crop.w * scale, h = crop.h * scale;
  return { x: slot.x + (slot.w - w) / 2, y: slot.y + slot.h - h, w, h, scale };
}
