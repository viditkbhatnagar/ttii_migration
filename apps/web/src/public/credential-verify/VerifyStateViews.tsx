import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowRight, Mail, QrCode, RefreshCw, Search, ShieldAlert, ShieldX, Timer } from 'lucide-react';
import type { VerifyResult } from './credential-verify-api.js';
import { longDate, lower, validateManual, type ManualErrors } from './credential-verify-model.js';
import { btnOutline, btnPrimary, Card, SUPPORT_EMAIL } from './VerifyChrome.js';

type Tone = { bar: string; border: string; dot: string; label: string };
const AMBER: Tone = { bar: 'bg-[#FCF3E3]', border: 'border-[#F0DDB8]', dot: 'bg-[#B45309] ring-[#B45309]/10', label: 'text-[#8A4A07]' };
const RED: Tone = { bar: 'bg-[#FCEEEE]', border: 'border-[#F2CFCF]', dot: 'bg-[#B3261E] ring-[#B3261E]/10', label: 'text-[#B3261E]' };
const SLATE: Tone = { bar: 'bg-[#EEF1F6]', border: 'border-[#DCE2EC]', dot: 'bg-[#4B5870] ring-[#4B5870]/10', label: 'text-[#4B5870]' };

function Banner({ tone, label, title, icon, children }: { tone: Tone; label: string; title: string; icon: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className={`flex items-start gap-4 border-b px-5 py-6 sm:px-8 ${tone.bar} ${tone.border}`}>
      <span className={`grid size-12 shrink-0 place-items-center rounded-full text-white ring-8 ${tone.dot}`}>{icon}</span>
      <div className="min-w-0">
        <p className={`text-[11px] font-bold tracking-[0.14em] ${tone.label}`}>{label}</p>
        <h1 className="mt-1 text-2xl font-extrabold leading-tight text-[#0B2E6B] sm:text-3xl">{title}</h1>
        {children && <p className="mt-1.5 text-sm text-[#3C475C]">{children}</p>}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#5B6577]">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-bold sm:text-base">{children}</dd>
    </div>
  );
}

export function SupersededView({ r, checkedAt, onOpen }: { r: VerifyResult; checkedAt: string; onOpen: (id: string) => void }) {
  const on = longDate(r.replacedOn);
  return (
    <div className="space-y-4">
      <Card>
        <Banner tone={AMBER} label="SUPERSEDED" title="This document has been replaced" icon={<RefreshCw aria-hidden="true" className="size-6" />}>
          {on ? `TTII issued a corrected version on ${on}.` : 'TTII issued a corrected version.'} Please rely on the current version, not this one.
        </Banner>
        <div className="px-5 py-6 sm:px-8">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#5B6577]">ISSUED TO</p>
          <p className="mt-1 break-words text-2xl font-extrabold uppercase text-[#0F1B33] sm:text-3xl">{r.learner}</p>
          {r.programme && <p className="mt-1 text-[#3C475C]">{r.programme}</p>}
          <dl className="mt-5 grid gap-x-6 gap-y-4 border-t border-[#EEE9DF] pt-5 sm:grid-cols-3">
            {r.documentNo && <Field label="This document no.">{r.documentNo}</Field>}
            {longDate(r.issueDate) && <Field label="Originally issued">{longDate(r.issueDate)}</Field>}
            {r.replacedByDocumentNo && <Field label="Replaced by">{r.replacedByDocumentNo}</Field>}
          </dl>
          {r.replacedBy && (
            <button type="button" className={`cv-noprint ${btnPrimary} mt-5`} onClick={() => onOpen(r.replacedBy!)}>
              View the current version<ArrowRight aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      </Card>
      <p className="px-1 text-xs text-[#5B6577]">{checkedAt} · ID <code className="font-mono">{r.verificationId}</code></p>
    </div>
  );
}

export function RevokedView({ r }: { r: VerifyResult }) {
  const on = longDate(r.revokedAt);
  const doc = lower(r.docTypeLabel || 'document');
  return (
    <div className="space-y-4">
      <Card>
        <Banner tone={RED} label="REVOKED" title="This document is not valid" icon={<ShieldX aria-hidden="true" className="size-6" />}>
          Teachers&apos; Training Institute of India revoked this {doc}{on ? ` on ${on}` : ''}. It should not be accepted as proof of qualification.
        </Banner>
        <dl className="grid gap-x-6 gap-y-4 px-5 py-6 sm:grid-cols-3 sm:px-8">
          {r.learner && <Field label="Name on document">{r.learner}</Field>}
          {r.programme && <Field label="Programme">{r.programme}</Field>}
          {on && <Field label="Revoked on">{on}</Field>}
        </dl>
      </Card>
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p className="text-sm">Were you given this document as proof of a qualification? Write to us and we&apos;ll confirm the position.</p>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={`cv-noprint ${btnPrimary} shrink-0`}><Mail aria-hidden="true" className="size-4" />Contact TTII</a>
      </Card>
    </div>
  );
}

export function NotFoundView({ id, onReenter }: { id: string; onReenter: () => void }) {
  return (
    <div className="space-y-4">
      <Card>
        <Banner tone={SLATE} label="NOT FOUND" title="No TTII record matches this ID" icon={<ShieldAlert aria-hidden="true" className="size-6" />}>
          We checked <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs font-semibold break-all">{id}</code> against our records and found no document.
        </Banner>
        <div className="px-5 py-6 sm:px-8">
          <h2 className="text-lg font-extrabold text-[#0B2E6B]">Before you try again</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-[#3C475C]">
            <li>Copy the ID exactly as printed beside the QR code.</li>
            <li>TTII IDs never use the letters O or I, or the numbers 0 or 1, so check characters that look alike, such as 8 and B.</li>
            <li>Still no match? The document may not have been issued by TTII.</li>
          </ul>
          <button type="button" className={`cv-noprint ${btnPrimary} mt-5`} onClick={onReenter}>Re-enter the ID</button>
        </div>
      </Card>
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="text-sm">
          <p className="font-bold text-[#0B2E6B]">Need a manual check?</p>
          <p className="text-[#3C475C]">Send a photo of the document and we&apos;ll confirm whether it&apos;s genuine.</p>
        </div>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={`cv-noprint ${btnOutline} shrink-0`}><Mail aria-hidden="true" className="size-4" />{SUPPORT_EMAIL}</a>
      </Card>
    </div>
  );
}

export function RateLimitedView({ onRetry }: { onRetry: () => void }) {
  return (
    <Card className="mx-auto max-w-xl px-6 py-10 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-[#B45309] text-white ring-8 ring-[#B45309]/10"><Timer aria-hidden="true" className="size-6" /></span>
      <p className="mt-4 text-[11px] font-bold tracking-[0.14em] text-[#8A4A07]">PLEASE WAIT</p>
      <h1 className="mt-1 text-2xl font-extrabold text-[#0B2E6B]">Too many checks in a short time</h1>
      <p className="mt-2 text-sm text-[#3C475C]">To protect learners&apos; records, we limit how often IDs can be checked from one connection. Please try again in about a minute.</p>
      <button type="button" className={`${btnPrimary} mt-6`} onClick={onRetry}>Try again</button>
    </Card>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="mx-auto max-w-xl px-6 py-10 text-center" >
      <div role="alert">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-[#B3261E] text-white ring-8 ring-[#B3261E]/10"><AlertTriangle aria-hidden="true" className="size-6" /></span>
        <h1 className="mt-4 text-2xl font-extrabold text-[#0B2E6B]">We couldn&apos;t check this document</h1>
        <p className="mt-2 text-sm text-[#3C475C]">{message}</p>
      </div>
      <button type="button" className={`${btnPrimary} mt-6`} onClick={onRetry}>Try again</button>
    </Card>
  );
}

export function LoadingView({ id }: { id: string }) {
  return (
    <Card className="mx-auto max-w-2xl px-6 py-8" >
      <div role="status" aria-live="polite" className="flex items-start gap-4">
        <span className="cv-spin mt-1 inline-block size-9 shrink-0 rounded-full border-4 border-[#DCE4F3] border-t-[#0B2E6B]" />
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#0B2E6B]">CHECKING</p>
          <h1 className="mt-1 text-xl font-extrabold text-[#0B2E6B]">Checking with TTII records…</h1>
          <p className="mt-1 text-sm text-[#5B6577]">Verification ID <code className="font-mono break-all text-[#1B2740]">{id}</code></p>
        </div>
      </div>
      <div className="mt-6 space-y-3" aria-hidden="true">
        <div className="cv-shimmer h-6 w-2/3 rounded bg-[#ECE8DF]" />
        <div className="cv-shimmer h-4 w-1/2 rounded bg-[#ECE8DF]" />
        <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="cv-shimmer h-20 rounded-xl bg-[#F1EDE4]" />)}</div>
      </div>
    </Card>
  );
}

const inputCls = 'mt-2 h-12 w-full rounded-xl border border-[#D5DBE8] bg-white px-4 text-base outline-none placeholder:text-[#9AA3B5] focus:border-[#1F5FD1] focus:ring-2 focus:ring-[#1F5FD1]/25';

export function ManualEntryView({ initialId, onSubmit }: { initialId: string; onSubmit: (id: string, name: string) => void }) {
  const [id, setId] = useState(initialId);
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<ManualErrors>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateManual({ id, name });
    setErrors(found);
    if (!found.id && !found.name) onSubmit(id.trim(), name.trim());
  };
  return (
    <div className="grid gap-5 md:grid-cols-[3fr_2fr]">
      <Card className="p-5 sm:p-8">
        <p className="text-[11px] font-bold tracking-[0.14em] text-[#1F5FD1]">VERIFY BY ID</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#0B2E6B] sm:text-3xl">Check a TTII certificate or marksheet</h1>
        <p className="mt-2 text-sm text-[#5B6577]">Enter the details exactly as they appear on the document.</p>
        <form onSubmit={submit} noValidate className="mt-6 space-y-5">
          <div>
            <label htmlFor="cv-id" className="text-sm font-bold">Verification ID</label>
            <input id="cv-id" className={`${inputCls} font-mono uppercase placeholder:normal-case`} placeholder="TTII-XXXX-XXXX-XXXX" value={id}
              onChange={(e) => setId(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={80}
              aria-invalid={Boolean(errors.id)} aria-describedby="cv-id-help" />
            <p id="cv-id-help" className="mt-1.5 text-xs text-[#5B6577]">Printed beside the QR code.</p>
            {errors.id && <p role="alert" className="mt-1 text-xs font-semibold text-[#B3261E]">{errors.id}</p>}
          </div>
          <div>
            <label htmlFor="cv-name" className="text-sm font-bold">Learner&apos;s name</label>
            <input id="cv-name" className={inputCls} placeholder="Any one word of the name" value={name}
              onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={80}
              aria-invalid={Boolean(errors.name)} aria-describedby="cv-name-help" />
            <p id="cv-name-help" className="mt-1.5 text-xs text-[#5B6577]">Needed when an ID is typed, to protect learners&apos; privacy. Not needed when you scan the QR code.</p>
            {errors.name && <p role="alert" className="mt-1 text-xs font-semibold text-[#B3261E]">{errors.name}</p>}
          </div>
          <button type="submit" className={`${btnPrimary} w-full sm:w-auto`}><Search aria-hidden="true" className="size-4" />Verify document</button>
        </form>
      </Card>
      <Card className="self-start bg-[#FCF8F4] p-5 sm:p-8">
        <span className="grid size-12 place-items-center rounded-xl bg-[#E8F0FD] text-[#1F5FD1]"><QrCode aria-hidden="true" className="size-6" /></span>
        <h2 className="mt-4 text-lg font-extrabold text-[#0B2E6B]">Have the document in hand?</h2>
        <p className="mt-2 text-sm text-[#3C475C]">Scanning the QR code with your phone camera is the quickest way to verify. No typing needed.</p>
      </Card>
    </div>
  );
}
