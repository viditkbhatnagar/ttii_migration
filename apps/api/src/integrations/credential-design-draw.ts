/**
 * Drawing helpers shared by TTII's credential designs (credential-design-pdf.ts: the portrait
 * certificate and marksheets; credential-completion-design.ts: the landscape Certificate of
 * Completion). Fonts are registered under the names below by the renderer.
 */

import { placeInSlot, signatureInkBox, type Slot } from './signature-ink-box.js';

export const INK = '#0B0B09';
export const MEDIUM = 'GS-Medium';
export const SEMIBOLD = 'GS-Semibold';
/** Gloock: the serif of the Certificate of Completion (learner name, programme). */
export const SERIF = 'Serif';
export const MIN_SIZE = 6.5;

export type Doc = PDFKit.PDFDocument;
/** A fill colour: a hex string, or CMYK percentages (the artwork's own colours, for an exact match). */
export type InkColor = string | [number, number, number, number];
export type FontName = typeof MEDIUM | typeof SEMIBOLD | typeof SERIF;
export type Run = { text: string; font: FontName; color?: InkColor };

export function widthOf(doc: Doc, runs: Run[], size: number): number {
  return runs.reduce((w, r) => w + doc.font(r.font).fontSize(size).widthOfString(r.text), 0);
}

/** The size (<= `size`) at which the runs fit `maxWidth`. */
export function fitSize(doc: Doc, runs: Run[], size: number, maxWidth: number): number {
  let s = size;
  while (s > MIN_SIZE && widthOf(doc, runs, s) > maxWidth) s -= 0.25;
  return s;
}

/** Runs on one baseline, starting at x (or centred on cx). */
export function drawRuns(doc: Doc, runs: Run[], at: { x?: number; cx?: number; baseline: number; size: number; maxWidth: number }): void {
  const size = fitSize(doc, runs, at.size, at.maxWidth);
  let x = at.cx !== undefined ? at.cx - widthOf(doc, runs, size) / 2 : (at.x ?? 0);
  for (const r of runs) {
    if (!r.text) continue;
    doc.font(r.font).fontSize(size).fillColor(r.color ?? INK);
    doc.text(r.text, x, at.baseline, { lineBreak: false, baseline: 'alphabetic' });
    x += doc.widthOfString(r.text);
  }
}

export function image(doc: Doc, png: Buffer | null, x: number, y: number, opts: { width?: number; height?: number; fit?: [number, number] }): void {
  if (!png) return;
  try { doc.image(png, x, y, opts); } catch { /* unreadable image: leave the space */ }
}

/**
 * The signature, cropped to its ink and drawn as large as the slot allows, centred over the
 * signatory label and resting just above it. A signature that cannot be cropped (JPEG, unusual
 * PNG) is placed whole with the same centring.
 */
export function signatureImage(doc: Doc, img: Buffer | null, slot: Slot): void {
  if (!img) return;
  try {
    // pdfkit's openImage exists at runtime but is missing from @types/pdfkit; doc.image accepts its result.
    const opened = (doc as Doc & { openImage(src: Buffer): { width: number; height: number } }).openImage(img);
    const ink = signatureInkBox(img);
    const crop = ink && ink.imageWidth === opened.width && ink.imageHeight === opened.height
      ? ink
      : { x: 0, y: 0, w: opened.width, h: opened.height };
    const at = placeInSlot(crop, slot);
    doc.save();
    doc.rect(at.x, at.y, at.w, at.h).clip();
    doc.image(opened as unknown as Buffer, at.x - crop.x * at.scale, at.y - crop.y * at.scale, { width: opened.width * at.scale, height: opened.height * at.scale });
    doc.restore();
  } catch { /* unreadable image: leave the space */ }
}

/** Signature slot size: wider and taller than the old fit box, sitting above "Controller of Examinations". */
export const SIG_W = 140;
export const SIG_H = 46;
