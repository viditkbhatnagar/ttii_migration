import { useState } from 'react';
import { ArrowRight, Award, Check, Copy, FileText, Printer, ShieldCheck } from 'lucide-react';
import type { VerifyResult } from './credential-verify-api.js';
import {
  cell, certificateTiles, completionTiles, longDate, lower, marksheetTiles, visibleColumns, type Tile, type ViewKind,
} from './credential-verify-model.js';
import { btnOutline, btnPrimary, Card } from './VerifyChrome.js';

function Tiles({ tiles, greenLast = false }: { tiles: Tile[]; greenLast?: boolean }) {
  if (tiles.length === 0) return null;
  return (
    <div className="mt-6 grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
      {tiles.map((t, i) => {
        const green = greenLast && i === tiles.length - 1 && t.value.toLowerCase() === 'pass';
        return (
          <div key={t.label} className={`rounded-xl border p-4 ${green ? 'border-[#BFE3CF] bg-[#EDF7F1]' : 'border-[#EFE6DC] bg-[#FCF8F4]'}`}>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6577]">{t.label}</p>
            <p className={`mt-1 text-2xl font-extrabold ${green ? 'text-[#14703F]' : 'text-[#0B2E6B]'}`}>
              {t.value}{t.suffix && <span className="ml-1.5 text-sm font-medium text-[#5B6577]">{t.suffix}</span>}
            </p>
            {t.note && <p className="mt-0.5 text-sm text-[#5B6577]">{t.note}</p>}
          </div>
        );
      })}
    </div>
  );
}

function StatusHeader({ title, issuedLine }: { title: string; issuedLine: string }) {
  return (
    <div className="flex items-start gap-4 border-b border-[#D5EADD] bg-[#EDF7F1] px-5 py-6 sm:px-8">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#14703F] text-white ring-8 ring-[#14703F]/10">
        <ShieldCheck aria-hidden="true" className="size-6" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-bold tracking-[0.14em] text-[#14703F]">VERIFIED · VALID</p>
        <h1 className="mt-1 text-2xl font-extrabold leading-tight text-[#0B2E6B] sm:text-3xl">{title}</h1>
        <p className="mt-1.5 text-sm text-[#3C475C]">{issuedLine}</p>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#5B6577]">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-bold text-[#1B2740] sm:text-base">{children}</dd>
    </div>
  );
}

function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(id).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }).catch(() => undefined);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded-lg bg-[#F4F1EA] px-3 py-2 font-mono text-sm font-semibold tracking-wide text-[#1B2740] break-all">{id}</code>
      <button type="button" onClick={copy} className={`cv-noprint ${btnOutline} !py-2`} aria-live="polite">
        {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function ReferenceCard({ r, view, onOpen }: { r: VerifyResult; view: ViewKind; onOpen: (id: string) => void }) {
  const label = r.docTypeLabel || (view === 'marksheet' ? 'Marksheet' : 'Certificate');
  const noLabel = view === 'marksheet' ? 'Marksheet no.' : 'Document no.';
  const issue = longDate(r.issueDate);
  const relatedLabel = r.related ? lower(r.related.docTypeLabel || 'document') : '';
  return (
    <Card className="p-5 sm:p-8">
      <h2 className="text-lg font-extrabold text-[#0B2E6B]">Document reference</h2>
      <p className="mt-1 text-sm text-[#5B6577]">Match these details with the printed {lower(label)}.</p>
      <dl className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-3">
        <Field label="Document type">{label}</Field>
        {r.documentNo && <Field label={noLabel}>{r.documentNo}</Field>}
        {issue && <Field label="Issue date">{issue}</Field>}
        {r.enrolment && <Field label="Enrolment no.">{r.enrolment} <span className="text-xs font-normal text-[#5B6577]">(partly hidden)</span></Field>}
      </dl>
      <div className="mt-5">
        <p className="mb-1.5 text-xs text-[#5B6577]">Verification ID</p>
        <CopyId id={r.verificationId} />
      </div>
      {r.related && (
        <div className="cv-noprint mt-6 flex flex-col gap-3 border-t border-[#EEE9DF] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 text-sm">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#E8F0FD] text-[#1F5FD1]">
              {view === 'marksheet' ? <Award aria-hidden="true" className="size-5" /> : <FileText aria-hidden="true" className="size-5" />}
            </span>
            <p>The matching <strong>{relatedLabel}</strong> has also been issued and can be verified.</p>
          </div>
          <button type="button" className={btnPrimary} onClick={() => onOpen(r.related!.verificationId)}>
            View {relatedLabel}<ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </Card>
  );
}

function MarksTable({ r }: { r: VerifyResult }) {
  const subjects = r.subjects ?? [];
  const show = visibleColumns(subjects);
  const th = 'px-3 py-2 text-[11px] font-bold uppercase tracking-[0.1em] text-[#5B6577]';
  const num = 'px-3 py-3 text-right tabular-nums';
  return (
    <>
      <h2 className="text-lg font-extrabold text-[#0B2E6B]">Subject-wise results</h2>
      <p className="mt-1 text-sm text-[#5B6577]">Marks per subject as printed on the marksheet.</p>
      <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Subject-wise results">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="text-left">
              <th scope="col" className={th}>Code</th><th scope="col" className={th}>Subject</th>
              {show.credits && <th scope="col" className={`${th} text-right`}>Credits</th>}
              {show.internal && <th scope="col" className={`${th} text-right`}>Internal</th>}
              {show.theory && <th scope="col" className={`${th} text-right`}>Theory</th>}
              {show.practical && <th scope="col" className={`${th} text-right`}>Practical</th>}
              <th scope="col" className={`${th} text-right`}>Total</th><th scope="col" className={`${th} text-right`}>Grade pt</th>
              <th scope="col" className={`${th} text-right`}>Grade</th><th scope="col" className={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((s, i) => (
              <tr key={`${s.code}-${i}`} className="border-t border-[#EEE9DF]">
                <td className="px-3 py-3 font-mono text-xs text-[#5B6577]">{cell(s.code)}</td>
                <td className="min-w-[160px] px-3 py-3 font-bold">{cell(s.title)}</td>
                {show.credits && <td className={num}>{cell(s.credits)}</td>}
                {show.internal && <td className={num}>{cell(s.internal)}</td>}
                {show.theory && <td className={num}>{cell(s.theory)}</td>}
                {show.practical && <td className={num}>{cell(s.practical)}</td>}
                <td className={`${num} font-extrabold text-[#0B2E6B]`}>{cell(s.total)}</td>
                <td className={num}>{cell(s.points)}</td>
                <td className={`${num} font-extrabold`}>{cell(s.grade)}</td>
                <td className="px-3 py-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.result === 'Fail' ? 'bg-[#FDECEC] text-[#B3261E]' : 'bg-[#EDF7F1] text-[#14703F]'}`}>{cell(s.result)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ValidView({ r, view, checkedAt, onOpen }: { r: VerifyResult; view: ViewKind; checkedAt: string; onOpen: (id: string) => void }) {
  const issuedLine = `Issued by Teachers' Training Institute of India${longDate(r.issueDate) ? ` on ${longDate(r.issueDate)}` : ''}.`;
  const isMarks = view === 'marksheet';
  const title = isMarks ? 'This marksheet is genuine' : 'This certificate is genuine';
  const tiles = view === 'completion' ? completionTiles(r) : view === 'certificate' ? certificateTiles(r) : [];
  return (
    <div className="space-y-5">
      <Card>
        <StatusHeader title={title} issuedLine={issuedLine} />
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#5B6577]">{isMarks ? 'ISSUED TO' : 'AWARDED TO'}</p>
          <p className="mt-1 break-words text-2xl font-extrabold uppercase text-[#0F1B33] sm:text-3xl">{r.learner}</p>
          {isMarks ? (
            <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <p className="font-bold text-[#0B2E6B]">{r.programme}</p>
              {r.examSession && <span className="w-fit rounded-full bg-[#EEF2FA] px-3 py-1 text-xs font-bold text-[#0B2E6B]">Exam session · {r.examSession}</span>}
            </div>
          ) : (
            <>
              {r.programme && <p className="mt-2 text-[#3C475C]">for successfully completing the <strong className="text-[#0B2E6B]">{r.programme}</strong></p>}
              {view === 'completion' && <span className="mt-3 inline-block rounded-full bg-[#EEF2FA] px-3 py-1 text-xs font-bold text-[#0B2E6B]">Short-term certification programme</span>}
              <Tiles tiles={tiles} />
            </>
          )}
        </div>
      </Card>
      {isMarks && (
        <Card className="p-5 sm:p-8">
          <MarksTable r={r} />
          <Tiles tiles={marksheetTiles(r)} greenLast />
        </Card>
      )}
      <ReferenceCard r={r} view={view} onOpen={onOpen} />
      <div className="flex flex-col gap-3 px-1 text-xs text-[#5B6577] sm:flex-row sm:items-center sm:justify-between">
        <p>{checkedAt}</p>
        <button type="button" onClick={() => window.print()} className={`cv-noprint ${btnOutline} w-fit`}>
          <Printer aria-hidden="true" className="size-4" />Print result
        </button>
      </div>
    </div>
  );
}
