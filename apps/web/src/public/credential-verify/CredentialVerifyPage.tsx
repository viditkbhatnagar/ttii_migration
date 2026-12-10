import { useCallback, useEffect, useRef, useState } from 'react';
import {
  consumeManualLookup, markManualLookup, setPrefill, takePrefill, RateLimitedError, verifyCredential, type VerifyResult,
} from './credential-verify-api.js';
import { firstWord, localStamp, utcStamp, viewKind } from './credential-verify-model.js';
import { VerifyChrome } from './VerifyChrome.js';
import { ValidView } from './VerifyValidViews.js';
import {
  ErrorView, LoadingView, ManualEntryView, NotFoundView, RateLimitedView, RevokedView, SupersededView,
} from './VerifyStateViews.js';

// Public credential verification (/verify and /v/<verification id>). No login,
// no private data: only what the server's public result exposes. noindex while mounted.

type Phase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'rate_limited' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; result: VerifyResult; checkedAt: string };

function useDocumentMeta(title: string): void {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex,nofollow';
    document.head.appendChild(meta);
    return () => {
      document.title = previousTitle;
      meta.remove();
    };
  }, [title]);
}

function checkedLine(now: Date): string {
  return `Checked on ${localStamp(now)} your time · ${utcStamp(now)} UTC`;
}

export default function CredentialVerifyPage({ code, onNavigate }: { code: string; onNavigate: (path: string) => void }) {
  useDocumentMeta(code ? 'Credential Verification | TTII' : 'Verify a Credential | TTII');
  const [phase, setPhase] = useState<Phase>(code ? { kind: 'loading' } : { kind: 'idle' });
  const [nonce, setNonce] = useState(0);
  const handled = useRef('');
  // Decided once per lookup so a retry never downgrades a manual lookup to QR.
  const lookups = useRef(new Map<string, { method: 'qr' | 'manual'; name: string }>());

  useEffect(() => {
    if (!code) {
      handled.current = '';
      setPhase({ kind: 'idle' });
      return undefined;
    }
    const key = `${code}#${nonce}`;
    if (handled.current === key) return undefined;
    handled.current = key;
    if (!lookups.current.has(key)) {
      const manual = nonce === 0 ? consumeManualLookup(code) : null;
      lookups.current.set(key, manual ? { method: 'manual', name: manual.name } : { method: 'qr', name: '' });
    }
    const lookup = lookups.current.get(key) ?? { method: 'qr' as const, name: '' };
    const controller = new AbortController();
    setPhase({ kind: 'loading' });
    verifyCredential(code, lookup.method, controller.signal, lookup.name)
      .then((result) => setPhase({ kind: 'result', result, checkedAt: checkedLine(new Date()) }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof RateLimitedError) setPhase({ kind: 'rate_limited' });
        else setPhase({ kind: 'error', message: error instanceof Error ? error.message : 'The credential could not be verified.' });
      });
    return () => {
      controller.abort();
      if (handled.current === key) handled.current = '';
    };
  }, [code, nonce]);

  const open = useCallback((id: string) => onNavigate(`/v/${encodeURIComponent(id.toUpperCase())}`), [onNavigate]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);

  const submitManual = (id: string, name: string) => {
    const upper = id.toUpperCase();
    setPrefill('');
    markManualLookup(upper, firstWord(name));
    open(upper);
  };

  const renderBody = () => {
    if (!code || phase.kind === 'idle') return <ManualEntryView initialId={takePrefill()} onSubmit={submitManual} />;
    if (phase.kind === 'loading') return <LoadingView id={code} />;
    if (phase.kind === 'rate_limited') return <RateLimitedView onRetry={retry} />;
    if (phase.kind === 'error') return <ErrorView message={phase.message} onRetry={retry} />;
    const { result, checkedAt } = phase;
    const view = viewKind(result);
    if (view === 'not_found') return <NotFoundView id={code} onReenter={() => { setPrefill(code); onNavigate('/verify'); }} />;
    if (view === 'revoked') return <RevokedView r={result} />;
    if (view === 'superseded') return <SupersededView r={result} checkedAt={checkedAt} onOpen={open} />;
    return <ValidView r={result} view={view} checkedAt={checkedAt} onOpen={open} />;
  };

  return <VerifyChrome onNavigate={onNavigate}>{renderBody()}</VerifyChrome>;
}
