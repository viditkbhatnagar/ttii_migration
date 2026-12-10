import { useEffect, type ReactNode } from 'react';
import { Lock, ShieldCheck, Mail } from 'lucide-react';

export const SUPPORT_EMAIL = 'verification@teachersindia.in';
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600;700;800&display=swap';

const PRINT_CSS = `
.cv-page { font-family: 'Onest', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
@keyframes cv-spin { to { transform: rotate(360deg); } }
@keyframes cv-shimmer { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
.cv-spin { animation: cv-spin 0.9s linear infinite; }
.cv-shimmer { animation: cv-shimmer 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .cv-spin, .cv-shimmer { animation: none; } }
@media print {
  .cv-noprint { display: none !important; }
  .cv-page { background: #fff !important; }
  .cv-card { box-shadow: none !important; break-inside: avoid; }
}
`;

/** Loads the Onest font and the page styles only while the verification page is mounted. */
function usePageAssets(): void {
  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    const style = document.createElement('style');
    style.textContent = PRINT_CSS;
    document.head.append(link, style);
    return () => {
      link.remove();
      style.remove();
    };
  }, []);
}

export function VerifyChrome({ children, onNavigate }: { children: ReactNode; onNavigate: (path: string) => void }) {
  usePageAssets();
  const go = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(path);
  };
  return (
    <div className="cv-page flex min-h-dvh flex-col bg-[#F7F4EE] text-[#1B2740]">
      <header className="bg-white">
        <div className="mx-auto flex max-w-[960px] items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <a href="/verify" onClick={go('/verify')} aria-label="TTII verification home">
            <img src="/logos/ttii-full-color.svg" alt="Teachers' Training Institute of India" className="h-9 w-auto sm:h-11" />
          </a>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D9E0EE] bg-[#F4F7FC] px-3 py-1.5 text-[11px] font-bold tracking-[0.12em] text-[#0B2E6B]">
            <Lock aria-hidden="true" className="size-3.5" />
            VERIFICATION
          </span>
        </div>
        <div className="flex h-[3px]"><div className="w-[12%] bg-[#F06543]" /><div className="flex-1 bg-[#0B2E6B]" /></div>
      </header>
      <main className="mx-auto w-full max-w-[960px] flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      <footer className="cv-noprint border-t border-[#E7E2D8] bg-white">
        <div className="mx-auto max-w-[960px] px-4 py-6 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex gap-3">
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#0B2E6B]" />
              <div className="text-sm">
                <p className="font-bold text-[#0B2E6B]">This is TTII&apos;s only official verification site.</p>
                <p className="text-[#5B6577]">Before trusting a result, check that the address bar reads <strong className="text-[#1B2740]">learn.teachersindia.in</strong>.</p>
              </div>
            </div>
            <div className="text-sm">
              <p className="text-[11px] font-bold tracking-[0.12em] text-[#5B6577]">VERIFICATION QUERIES</p>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="mt-1 inline-flex items-center gap-2 font-semibold text-[#1F5FD1] hover:underline">
                <Mail aria-hidden="true" className="size-4" />{SUPPORT_EMAIL}
              </a>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-2 border-t border-[#EEE9DF] pt-4 text-xs text-[#5B6577] sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-md">Contact details, date of birth and the full enrolment number are never shown here, to protect learners&apos; privacy.</p>
            <div className="flex items-center gap-4">
              <a href="/verify" onClick={go('/verify')} className="font-semibold text-[#1F5FD1] underline">Verify by ID</a>
              <span>© {new Date().getFullYear()} Teachers&apos; Training Institute of India</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`cv-card overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white shadow-[0_6px_24px_rgba(11,46,107,0.07)] ${className}`}>{children}</section>;
}

export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B2E6B] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#0A2554] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1] disabled:opacity-60';
export const btnOutline = 'inline-flex items-center justify-center gap-2 rounded-xl border border-[#D9E0EE] bg-white px-4 py-2.5 text-sm font-bold text-[#0B2E6B] transition hover:bg-[#F4F7FC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F5FD1]';
