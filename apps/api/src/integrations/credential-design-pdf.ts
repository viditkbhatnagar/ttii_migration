/**
 * TTII's own certificate and marksheet designs (Naji, Illustrator, 2026-11-19).
 *
 * The artwork PDF is used AS IS, as vector: pdf-lib places the original page and the learner's
 * details are drawn on a transparent overlay page (pdfkit, General Sans, the font of the design)
 * that is laid over it. Nothing is rasterised, so the download prints at the quality of the
 * Illustrator file.
 *
 * Positions below are measured from Naji's filled samples and blank exports (A4, points from the
 * top-left). Artwork of another size (an export with bleed) is mapped through its trim box.
 *
 * pdfkit gotcha (application-pdf.ts): absolutely positioned text near the page bottom must not
 * wrap, so every line passes `lineBreak: false`.
 */

import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLibDocument, PDFName } from 'pdf-lib';

import { stripPageText } from './pdf-text-strip.js';
import { COMPLETION_BAKED_TEXT, drawCompletionCertificate, LANDSCAPE } from './credential-completion-design.js';
import { drawRuns, fitSize, image, INK, MEDIUM, MIN_SIZE, SEMIBOLD, SERIF, SIG_H, SIG_W, signatureImage } from './credential-design-draw.js';

export type DesignId = 'ttii-certificate' | 'ttii-certificate-completion' | 'ttii-marksheet-diploma' | 'ttii-marksheet-pg-diploma';
export const DESIGN_IDS: readonly DesignId[] = ['ttii-certificate', 'ttii-certificate-completion', 'ttii-marksheet-diploma', 'ttii-marksheet-pg-diploma'];

export type Orientation = 'portrait' | 'landscape';
/** The Certificate of Completion is A4 landscape; every other design A4 portrait. */
export function designOrientation(design: DesignId): Orientation {
  return design === 'ttii-certificate-completion' ? 'landscape' : 'portrait';
}

/**
 * Font files (General Sans, and Gloock for the Certificate of Completion), or standard PDF font
 * names (tests; e.g. 'Helvetica'). `serif` is optional: only the completion design needs it.
 */
export interface DesignFonts { medium: Buffer | string; semibold: Buffer | string; serif?: Buffer | string | undefined }

/** Whether these fonts can draw the design (the completion design also needs the serif). */
export function fontsCover(design: DesignId, fonts: DesignFonts | null): boolean {
  return !!fonts && (design !== 'ttii-certificate-completion' || !!fonts.serif);
}

export interface DesignSubject {
  code: string; title: string; credits: number | null; maxMarks: number | null; obtained: number | null; grade: string; points: number;
}

export interface DesignInput {
  docType: 'certificate' | 'marksheet' | 'provisional' | 'transcript';
  documentNo: string;
  /** DD-MM-YYYY */
  issueDate: string;
  printedName: string;
  enrolmentNo: string;
  programme: string;
  durationText: string;
  creditsTotal: number | null;
  cgpa: string;
  cgpaScale: number;
  grade: string;
  /** YYYY-MM */
  examSession: string;
  parentName: string;
  /** DD/MM/YYYY */
  dateOfBirth: string;
  centreCode: string;
  academicSession: string;
  subjects: DesignSubject[];
  qrPng: Buffer | null;
  signature: Buffer | null;
  /** The printing signatory's designation, under the signature. Empty keeps the artwork's own label. */
  signatoryDesignation?: string | undefined;
  copyLabel?: string;
}

const A4 = { w: 595.276, h: 841.89 };
const CX = A4.w / 2;
const NAME_BLUE = '#2B7CB3';
const ACCENT = '#C2410C';
const RULE = '#3F3F3F';
const HEAD_FILL = '#E6E6E6';

/** Text Naji's certificate artwork draws inline, centred for the empty line (redrawn with the value). */
export const CERTIFICATE_BAKED_TEXT = ['(Enrollment No.: )', 'the examination held in', 'Overall CGPA :', 'Grade :', 'Performance Level :'] as const;

/** The descriptor column of TTII's grading table (the back of the marksheet). */
const PERFORMANCE: Record<string, string> = {
  O: 'Outstanding', 'A+': 'Excellent', A: 'Excellent', 'B+': 'Good', B: 'Above Average', C: 'Satisfactory', F: 'Fail',
};
export function performanceLevel(grade: string): string {
  return PERFORMANCE[grade.trim().toUpperCase()] ?? '';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** YYYY-MM -> "June 2025". */
export function monthYearLabel(session: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(session.trim());
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`.trim() : session.trim();
}
/** DD-MM-YYYY -> "15 August 2025". */
export function longDate(dmy: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dmy.trim());
  return m ? `${Number(m[1])} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[3]}` : dmy.trim();
}

/**
 * The programme title on two centred lines, as in the design: "DIPLOMA IN" /
 * "MONTESSORI TEACHER TRAINING" — split after the leading "... in" when there is one.
 */
export function programmeLines(title: string): string[] {
  const upper = title.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!upper) return [];
  const m = /^((?:\S+\s+){0,3}?IN)\s+(.+)$/.exec(upper);
  return m?.[1] && m[2] ? [m[1], m[2]] : [upper];
}

type Doc = PDFKit.PDFDocument;

// ── Certificate ──────────────────────────────────────────────────────────────
function drawCertificate(doc: Doc, d: DesignInput): void {
  drawRuns(doc, [{ text: 'Certificate No.: ', font: SEMIBOLD }, { text: d.documentNo, font: MEDIUM }], { x: 37.5, baseline: 45.8, size: 10, maxWidth: 440 });
  image(doc, d.qrPng, 503.5, 39.5, { width: 49, height: 49 });

  drawRuns(doc, [{ text: d.printedName.toUpperCase(), font: SEMIBOLD, color: NAME_BLUE }], { cx: CX, baseline: 391, size: 22, maxWidth: 480 });
  drawRuns(doc, [
    { text: '(Enrollment No.: ', font: SEMIBOLD }, { text: d.enrolmentNo, font: MEDIUM }, { text: ')', font: MEDIUM },
  ], { cx: CX, baseline: 412.83, size: 13.6, maxWidth: 440 });

  const lines = programmeLines(d.programme);
  const baselines = lines.length === 1 ? [500.2] : [488.2, 512.2];
  lines.forEach((line, i) => drawRuns(doc, [{ text: line, font: SEMIBOLD }], { cx: CX, baseline: baselines[i] ?? 512.2, size: 21.5, maxWidth: 470 }));

  const held = monthYearLabel(d.examSession);
  drawRuns(doc, [{ text: held ? `the examination held in ${held}.` : 'the examination.', font: MEDIUM }], { cx: CX, baseline: 558.89, size: 12, maxWidth: 420 });

  const pills: Array<{ from: number; to: number; label: string; value: string }> = [
    { from: 120, to: 230, label: 'Overall CGPA : ', value: d.cgpa ? `${d.cgpa}/${d.cgpaScale}` : '' },
    { from: 240.5, to: 303.2, label: 'Grade : ', value: d.grade },
    { from: 313.8, to: 475, label: 'Performance Level : ', value: performanceLevel(d.grade) },
  ];
  for (const p of pills) {
    drawRuns(doc, [{ text: p.label, font: SEMIBOLD }, { text: p.value, font: MEDIUM }], { cx: (p.from + p.to) / 2, baseline: 592.45, size: 9.63, maxWidth: p.to - p.from - 10 });
  }

  drawRuns(doc, [{ text: 'Date of Issue: ', font: SEMIBOLD }, { text: longDate(d.issueDate), font: MEDIUM }], { x: 43.5, baseline: 797.9, size: 10, maxWidth: 175 });
  // Label "Controller of Examinations" is centred on x = 487.25 (baseline ~798) in the artwork.
  signatureImage(doc, d.signature, { x: 487.25 - SIG_W / 2, y: 785 - SIG_H, w: SIG_W, h: SIG_H });
  // The artwork's "Controller of Examinations" (General Sans Medium 10) is replaced by the signatory's designation.
  if (d.signatoryDesignation) drawRuns(doc, [{ text: d.signatoryDesignation, font: MEDIUM }], { cx: 487.29, baseline: 798.1, size: 10, maxWidth: 170 });
  if (d.copyLabel) drawRuns(doc, [{ text: d.copyLabel, font: SEMIBOLD, color: ACCENT }], { cx: CX, baseline: 826, size: 8, maxWidth: 400 });
}

// ── Marksheet ────────────────────────────────────────────────────────────────
interface FieldSpot { right: number; top: number; max: number }
interface MarksheetSpec {
  fields: Record<'programme' | 'duration' | 'credits' | 'name' | 'parent' | 'dob' | 'centre' | 'enrolment' | 'session' | 'exam', FieldSpot>;
  tableTop: number;
  tableBottom: number;
  controllerTop: number;
}

const DIPLOMA: MarksheetSpec = {
  fields: {
    programme: { right: 106.7, top: 263.7, max: 556 }, duration: { right: 90.1, top: 279.7, max: 166 }, credits: { right: 214.1, top: 279.7, max: 556 },
    name: { right: 147.5, top: 305.6, max: 556 }, parent: { right: 122.6, top: 321.8, max: 556 },
    dob: { right: 111.9, top: 338.1, max: 239 }, centre: { right: 112.9, top: 353.9, max: 239 },
    enrolment: { right: 324.3, top: 337.4, max: 556 }, session: { right: 346.6, top: 354.1, max: 556 },
    exam: { right: 113.5, top: 604.1, max: 400 },
  },
  tableTop: 383.6,
  tableBottom: 598.4,
  controllerTop: 731.4,
};
const PG_DIPLOMA: MarksheetSpec = {
  fields: {
    programme: { right: 106.7, top: 235.3, max: 556 }, duration: { right: 90.1, top: 251.4, max: 166 }, credits: { right: 214.1, top: 251.4, max: 556 },
    name: { right: 147.5, top: 277.3, max: 556 }, parent: { right: 122.6, top: 293.4, max: 556 },
    dob: { right: 111.9, top: 309.7, max: 239 }, centre: { right: 112.9, top: 325.5, max: 239 },
    enrolment: { right: 324.3, top: 309.1, max: 556 }, session: { right: 346.6, top: 325.8, max: 556 },
    exam: { right: 113.5, top: 667.1, max: 400 },
  },
  tableTop: 356.25,
  tableBottom: 661.5,
  controllerTop: 748.4,
};

/** Column boundaries of the subjects table (measured from the sample). */
const COLS = [40.5, 61.6, 121.6, 342.1, 380.75, 417.4, 468.4, 503.25, 556.5];
const HEADER = ['Sl.\nNo.', 'Subject\nCode', 'Subject Title', 'Credit', 'Max.\nMarks', 'Marks\nObtained', 'Grade', 'Grade\nPoint(GP)'];
const HEADER_H = 30.8;
const ROW_H = 22.9;
const fmt = (n: number | null): string => (n === null || !Number.isFinite(n) ? '' : String(Math.round(n * 100) / 100));

function cell(doc: Doc, text: string, col: number, top: number, height: number, opts: { font: typeof MEDIUM | typeof SEMIBOLD; size: number }): void {
  const left = COLS[col] ?? 0; const right = COLS[col + 1] ?? left;
  const lines = text.split('\n');
  const width = right - left - 4;
  const size = Math.min(opts.size, ...lines.map((l) => fitSize(doc, [{ text: l, font: opts.font }], opts.size, width)));
  const lineGap = size * 1.12;
  const first = top + height / 2 - ((lines.length - 1) * lineGap) / 2 + size * 0.36;
  lines.forEach((line, i) => {
    doc.font(opts.font).fontSize(size).fillColor(INK);
    const w = doc.widthOfString(line);
    doc.text(line, left + (right - left - w) / 2, first + i * lineGap, { lineBreak: false, baseline: 'alphabetic' });
  });
}

function drawTable(doc: Doc, spec: MarksheetSpec, d: DesignInput): void {
  const rows = d.subjects.length + 1;
  const rowH = Math.min(ROW_H, (spec.tableBottom - spec.tableTop - HEADER_H) / rows);
  const size = Math.min(9, Math.max(MIN_SIZE, rowH * 0.42));
  const left = COLS[0] as number; const right = COLS[COLS.length - 1] as number;
  const bottom = spec.tableTop + HEADER_H + rowH * rows;

  doc.save();
  doc.rect(left, spec.tableTop, right - left, bottom - spec.tableTop).fill('#FFFFFF');
  doc.rect(left, spec.tableTop, right - left, HEADER_H).fill(HEAD_FILL);
  doc.restore();

  HEADER.forEach((h, i) => cell(doc, h, i, spec.tableTop, HEADER_H, { font: SEMIBOLD, size: 8.5 }));
  d.subjects.forEach((s, i) => {
    const top = spec.tableTop + HEADER_H + rowH * i;
    const values = [String(i + 1), s.code, s.title, fmt(s.credits), fmt(s.maxMarks), fmt(s.obtained), s.grade, String(s.points)];
    values.forEach((v, c) => cell(doc, v, c, top, rowH, { font: c === 5 ? SEMIBOLD : MEDIUM, size }));
  });

  const totalTop = spec.tableTop + HEADER_H + rowH * d.subjects.length;
  const sum = (pick: (s: DesignSubject) => number | null): number | null =>
    d.subjects.length > 0 && d.subjects.every((s) => pick(s) !== null) ? d.subjects.reduce((t, s) => t + (pick(s) ?? 0), 0) : null;
  const totals = ['', '', 'TOTAL', fmt(d.creditsTotal ?? sum((s) => s.credits)), fmt(sum((s) => s.maxMarks)), fmt(sum((s) => s.obtained)), d.grade, d.cgpa];
  totals.forEach((v, c) => cell(doc, v, c, totalTop, rowH, { font: SEMIBOLD, size }));

  doc.save();
  doc.lineWidth(0.6).strokeColor(RULE);
  doc.rect(left, spec.tableTop, right - left, bottom - spec.tableTop).stroke();
  const ys = [spec.tableTop + HEADER_H, ...Array.from({ length: rows - 1 }, (_, i) => spec.tableTop + HEADER_H + rowH * (i + 1))];
  for (const y of ys) doc.moveTo(left, y).lineTo(right, y).stroke();
  for (const x of COLS.slice(1, -1)) doc.moveTo(x, spec.tableTop).lineTo(x, bottom).stroke();
  doc.restore();
}

function drawMarksheet(doc: Doc, d: DesignInput, spec: MarksheetSpec): void {
  drawRuns(doc, [{ text: 'Mark Sheet No.: ', font: SEMIBOLD }, { text: d.documentNo, font: MEDIUM }], { x: 38.5, baseline: 38.5, size: 10, maxWidth: 450 });
  image(doc, d.qrPng, 515, 29.2, { width: 48.5, height: 48.5 });

  const f = spec.fields;
  const value = (spot: FieldSpot, text: string): void => {
    if (text) drawRuns(doc, [{ text, font: MEDIUM }], { x: spot.right + 4, baseline: spot.top + 11.1, size: 11, maxWidth: spot.max - spot.right - 4 });
  };
  value(f.programme, d.programme);
  value(f.duration, d.durationText);
  value(f.credits, d.creditsTotal === null ? '' : fmt(d.creditsTotal));
  value(f.name, d.printedName);
  value(f.parent, d.parentName);
  value(f.dob, d.dateOfBirth);
  value(f.centre, d.centreCode);
  value(f.enrolment, d.enrolmentNo);
  value(f.session, d.academicSession);
  value(f.exam, monthYearLabel(d.examSession));

  drawTable(doc, spec, d);
  signatureImage(doc, d.signature, { x: 480.45 - SIG_W / 2, y: spec.controllerTop - 3 - SIG_H, w: SIG_W, h: SIG_H });
  if (d.signatoryDesignation) drawRuns(doc, [{ text: d.signatoryDesignation, font: MEDIUM }], { cx: 480.49, baseline: spec.controllerTop + 9.95, size: 10, maxWidth: 170 });
  if (d.copyLabel) drawRuns(doc, [{ text: d.copyLabel, font: SEMIBOLD, color: ACCENT }], { cx: CX, baseline: 826, size: 8, maxWidth: 400 });
}

/** The transparent page of learner details for one design. */
export async function renderDesignOverlay(design: DesignId, input: DesignInput, fonts: DesignFonts): Promise<Buffer> {
  const landscape = designOrientation(design) === 'landscape';
  const doc = new PDFDocument({ size: landscape ? [LANDSCAPE.w, LANDSCAPE.h] : [A4.w, A4.h], margin: 0 });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (e: unknown) => reject(e instanceof Error ? e : new Error(String(e))));
  });
  doc.registerFont(MEDIUM, fonts.medium);
  doc.registerFont(SEMIBOLD, fonts.semibold);
  if (fonts.serif) doc.registerFont(SERIF, fonts.serif);
  if (design === 'ttii-certificate-completion') {
    if (!fonts.serif) throw new Error('The Certificate of Completion needs the Gloock font.');
    drawCompletionCertificate(doc, {
      documentNo: input.documentNo, issueDateLong: longDate(input.issueDate), printedName: input.printedName, enrolmentNo: input.enrolmentNo,
      programme: input.programme, durationText: input.durationText, qrPng: input.qrPng, signature: input.signature,
      signatoryDesignation: input.signatoryDesignation ?? '', copyLabel: input.copyLabel,
    });
  } else if (design === 'ttii-certificate') drawCertificate(doc, input);
  else drawMarksheet(doc, input, design === 'ttii-marksheet-pg-diploma' ? PG_DIPLOMA : DIPLOMA);
  doc.end();
  return finished;
}

/**
 * Why this artwork cannot carry the overlay, or null. `expected` is the design's orientation (the
 * positions are A4 portrait, or A4 landscape for the Certificate of Completion); 'any' accepts
 * either (an upload in Settings > Templates, before it is known which design will print it).
 * Checked at upload and again at render, where a failure falls back to the built-in layout.
 */
export function artworkProblem(pdf: PdfLibDocument, expected: Orientation | 'any' = 'portrait'): string | null {
  if (pdf.getPageCount() < 1) return 'The PDF has no pages.';
  const page = pdf.getPage(0);
  if (page.getRotation().angle % 360 !== 0) return 'The first page is rotated. Export it as an upright A4 page.';
  const { width, height } = page.getTrimBox();
  if (!(width > 0) || !(height > 0)) return 'The first page must be A4 (210 x 297 mm).';
  const ratio = height / width;
  const portrait = Math.abs(ratio - A4.h / A4.w) <= 0.01;
  const landscape = Math.abs(ratio - A4.w / A4.h) <= 0.01;
  if (expected === 'portrait' && !portrait) return 'The first page must be A4 portrait (210 x 297 mm).';
  if (expected === 'landscape' && !landscape) return 'The first page must be A4 landscape (297 x 210 mm).';
  if (expected === 'any' && !portrait && !landscape) return 'The first page must be A4, portrait or landscape (210 x 297 mm).';
  return null;
}

/**
 * Live artwork text the overlay draws again: the certificate's inline labels, and wherever a
 * signatory designation is printed, the artwork's own "Controller of Examinations". Without a
 * designation that label stays as the artwork has it.
 */
export function bakedTextFor(design: DesignId, input: Pick<DesignInput, 'signatoryDesignation'>): string[] {
  const controller = input.signatoryDesignation ? ['Controller of Examinations'] : [];
  if (design === 'ttii-certificate') return [...CERTIFICATE_BAKED_TEXT, ...controller];
  if (design === 'ttii-certificate-completion') return [...COMPLETION_BAKED_TEXT];
  return controller;
}

/** Scripts, form fields, links and attachments do not belong on an issued credential. */
function removeActiveContent(pdf: PdfLibDocument): void {
  for (const key of ['OpenAction', 'AA', 'Names', 'AcroForm', 'URI', 'JavaScript']) pdf.catalog.delete(PDFName.of(key));
  for (const page of pdf.getPages()) {
    page.node.delete(PDFName.of('Annots'));
    page.node.delete(PDFName.of('AA'));
  }
}

/** The artwork with the learner's details laid over its first page. Later pages (a back) are kept as they are. */
export async function renderDesignedCredential(design: DesignId, artwork: Buffer, input: DesignInput, fonts: DesignFonts, title: string): Promise<Buffer> {
  const pdf = await PdfLibDocument.load(artwork, { updateMetadata: false });
  const problem = artworkProblem(pdf, designOrientation(design));
  if (problem) throw new Error(problem);
  const baked = bakedTextFor(design, input);
  if (baked.length > 0) {
    // Not stripping (an unusual content stream) still prints the design; the labels overprint.
    try { stripPageText(pdf, 0, baked); } catch { /* keep the artwork as it is */ }
  }
  removeActiveContent(pdf);
  const overlayBytes = await renderDesignOverlay(design, input, fonts);
  const [overlay] = await pdf.embedPdf(overlayBytes, [0]);
  const page = pdf.getPage(0);
  const trim = page.getTrimBox();
  const size = designOrientation(design) === 'landscape' ? LANDSCAPE : A4;
  const scale = trim.width / size.w;
  if (overlay) page.drawPage(overlay, { x: trim.x, y: trim.y + trim.height - size.h * scale, width: size.w * scale, height: size.h * scale });
  pdf.setTitle(title);
  pdf.setAuthor("Teachers' Training Institute of India");
  pdf.setCreator('TTII LMS Credential Manager');
  pdf.setProducer('TTII LMS');
  // No embedded XMP from Illustrator should claim the old title.
  pdf.catalog.delete(PDFName.of('Metadata'));
  pdf.setSubject(title);
  return Buffer.from(await pdf.save());
}
