/**
 * TTII's "Certificate of Completion" (Naji, Illustrator, 2026-12-08): the certificate of the short
 * certification courses (AI / STEM, mostly under 60 days, no marksheet). A4 landscape.
 *
 * The artwork is Naji's blank "LMS copy 1": everything except the learner's details is baked in,
 * including the labels "Certificate No.", "Date of Issue", "Enrolment No.", the seal and "Scan to
 * verify". Its centred "has successfully completed the" is removed (pdf-text-strip) and drawn again
 * with the course length: "has successfully completed the 45-day course".
 *
 * Positions, sizes and colours are read from his filled sample (Aleena M P.pdf), in points from the
 * top-left of the landscape page. Name and programme are Gloock; the rest General Sans.
 */

import { drawRuns, image, MEDIUM, SEMIBOLD, SERIF, signatureImage, type Doc, type InkColor } from './credential-design-draw.js';

export const LANDSCAPE = { w: 841.89, h: 595.276 };
const CX = LANDSCAPE.w / 2;
/** The artwork's own CMYK: rich black for text, navy for the name and the programme. */
const TEXT: InkColor = [74.6, 67.6, 66.8, 89.8];
const NAVY: InkColor = [100, 88.7, 27.7, 14.1];
const ACCENT = '#C2410C';

/** The centred line the artwork bakes in; replaced by the same line with the course length. */
export const COMPLETION_BAKED_TEXT = ['has successfully completed the'] as const;

export interface CompletionInput {
  documentNo: string;
  /** "15 August 2026" */
  issueDateLong: string;
  printedName: string;
  enrolmentNo: string;
  programme: string;
  durationText: string;
  qrPng: Buffer | null;
  signature: Buffer | null;
  signatoryDesignation: string;
  copyLabel?: string | undefined;
}

const UNIT = /^(\d+(?:\.\d+)?)\s*(day|week|month|year)s?$/i;

/** Course duration as the sample prints it: "45 Days" -> "45-day", "6 Weeks" -> "6-week"; '' when it is not "<number> <unit>". */
export function durationAdjective(durationText: string): string {
  const m = UNIT.exec(durationText.trim());
  return m?.[1] && m[2] ? `${m[1]}-${m[2].toLowerCase()}` : '';
}

/** "has successfully completed the 45-day course", or the artwork's own wording when the length is unknown. */
export function completionSentence(durationText: string): string {
  const length = durationAdjective(durationText);
  return length ? `has successfully completed the ${length} course` : 'has successfully completed the';
}

export function drawCompletionCertificate(doc: Doc, d: CompletionInput): void {
  drawRuns(doc, [{ text: d.documentNo, font: MEDIUM, color: TEXT }], { x: 116.5, baseline: 50.42, size: 11, maxWidth: 330 });

  drawRuns(doc, [{ text: d.printedName, font: SERIF, color: NAVY }], { cx: CX, baseline: 320.57, size: 32, maxWidth: 660 });
  drawRuns(doc, [{ text: completionSentence(d.durationText), font: MEDIUM, color: TEXT }], { cx: CX, baseline: 351.78, size: 14, maxWidth: 660 });
  drawRuns(doc, [{ text: d.programme, font: SERIF, color: NAVY }], { cx: CX, baseline: 388.82, size: 23, maxWidth: 700 });

  // Values sit on the short rules above "Date of Issue" (x 99.9-185.6) and "Enrolment No." (x 236.5-322.2).
  drawRuns(doc, [{ text: d.issueDateLong, font: SEMIBOLD, color: TEXT }], { cx: 142.74, baseline: 484.79, size: 12.13, maxWidth: 128 });
  drawRuns(doc, [{ text: d.enrolmentNo, font: SEMIBOLD, color: TEXT }], { cx: 279.34, baseline: 484.79, size: 12.13, maxWidth: 128 });

  // Signatory: the rule runs x 524.5-655.3 at y 493.25; the signature rests on it, the designation below.
  signatureImage(doc, d.signature, { x: 589.89 - 75, y: 493.25 - 4 - 52, w: 150, h: 52 });
  if (d.signatoryDesignation) {
    drawRuns(doc, [{ text: d.signatoryDesignation, font: MEDIUM, color: TEXT }], { cx: 589.89, baseline: 510.24, size: 12.13, maxWidth: 220 });
  }

  image(doc, d.qrPng, 752, 499, { width: 54, height: 54 });
  if (d.copyLabel) drawRuns(doc, [{ text: d.copyLabel, font: SEMIBOLD, color: ACCENT }], { cx: CX, baseline: 584, size: 8, maxWidth: 400 });
}
