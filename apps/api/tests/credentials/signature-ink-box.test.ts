import { deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { placeInSlot, signatureInkBox } from '../../src/integrations/signature-ink-box.js';

/** CRC-32 for PNG chunks. */
function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

/**
 * An RGBA (colour type 6) or RGB (type 2) PNG of `w` x `h`, background `bg`, with an ink rectangle.
 * Rows use filter `filter` so the unfilter paths are exercised.
 */
function makePng(opts: { w: number; h: number; rgba: boolean; bg: number[]; ink: number[]; rect: [number, number, number, number]; filter?: number }): Buffer {
  const { w, h, rgba, bg, ink, rect } = opts;
  const bpp = rgba ? 4 : 3;
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(w * bpp);
  for (let y = 0; y < h; y++) {
    const raw = Buffer.alloc(w * bpp);
    for (let x = 0; x < w; x++) {
      const inside = x >= rect[0] && x < rect[0] + rect[2] && y >= rect[1] && y < rect[1] + rect[3];
      (inside ? ink : bg).slice(0, bpp).forEach((v, i) => { raw[x * bpp + i] = v; });
    }
    const filter = opts.filter ?? 0;
    const out = Buffer.alloc(w * bpp);
    for (let i = 0; i < raw.length; i++) {
      const left = i >= bpp ? (raw[i - bpp] ?? 0) : 0;
      const up = prev[i] ?? 0;
      out[i] = filter === 1 ? ((raw[i] ?? 0) - left) & 0xff : filter === 2 ? ((raw[i] ?? 0) - up) & 0xff : (raw[i] ?? 0);
    }
    rows.push(Buffer.concat([Buffer.from([filter]), out]));
    prev = raw;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = rgba ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('signatureInkBox', () => {
  it('finds the ink on a large transparent canvas (Risha\'s signature was 500x500 with wide margins)', () => {
    const png = makePng({ w: 500, h: 500, rgba: true, bg: [0, 0, 0, 0], ink: [10, 10, 10, 255], rect: [45, 75, 390, 235], filter: 1 });
    const box = signatureInkBox(png);
    expect(box).not.toBeNull();
    // ink 45..434 x 75..309, plus a ~2% margin (8px)
    expect(box).toMatchObject({ x: 37, y: 67, imageWidth: 500, imageHeight: 500 });
    expect(box!.w).toBe(406);
    expect(box!.h).toBe(251);
  });

  it('treats white paper as background on an opaque RGB scan', () => {
    const png = makePng({ w: 200, h: 120, rgba: false, bg: [255, 255, 255], ink: [20, 30, 120], rect: [50, 40, 100, 30], filter: 2 });
    expect(signatureInkBox(png)).toMatchObject({ x: 48, y: 38, w: 104, h: 34 });
  });

  it('returns null for a blank image, a JPEG and garbage', () => {
    expect(signatureInkBox(makePng({ w: 50, h: 50, rgba: true, bg: [0, 0, 0, 0], ink: [0, 0, 0, 0], rect: [0, 0, 0, 0] }))).toBeNull();
    expect(signatureInkBox(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(signatureInkBox(Buffer.from('not an image'))).toBeNull();
  });
});

describe('placeInSlot', () => {
  const slot = { x: 417.25, y: 739, w: 140, h: 46 };

  it('a wide signature fills the slot width, centred and resting on the bottom edge', () => {
    const at = placeInSlot({ w: 406, h: 251 }, slot);
    expect(at.h).toBeCloseTo(46);
    expect(at.x + at.w / 2).toBeCloseTo(slot.x + slot.w / 2);
    expect(at.y + at.h).toBeCloseTo(slot.y + slot.h);
  });

  it('the cropped signature prints far larger than the whole square canvas did', () => {
    const cropped = placeInSlot({ w: 406, h: 251 }, slot);
    const whole = placeInSlot({ w: 500, h: 500 }, slot);
    // ink width on paper: cropped scale x 390px vs whole-canvas scale x 390px
    expect(cropped.scale * 390).toBeGreaterThan(whole.scale * 390 * 1.8);
  });
});
