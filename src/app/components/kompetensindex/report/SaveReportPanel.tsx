import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, Download, Loader2, Lock, LogIn, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../../contexts/AuthContext';
import { useEmailCodeLogin } from '../../../../hooks/useEmailCodeLogin';
import { useMarketplace } from '../../../../lib/marketplaceContext';
import type { Analysis } from '../../../../lib/kompetensindexReport';
import {
  REPORT_CONSENT_TEXT, buildSnapshot, clearPendingReport, saveReport, storePendingReport,
} from '../../../../lib/skiReports';
import type { CPIResult } from '../../pages/KompetensindexPage';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';
import { DeepReportInfoDialog } from './DeepReportInfoDialog';

// Spara rapporten på kontot och ladda ner PDF. Båda kräver inloggning, och panelen säger det tydligt.
// Inloggning sker med engångskod via e-post, inline, så att rapporten inte går förlorad. Klickar användaren
// på länken i mejlet i stället lämnar den sidan; då ligger rapporten kvar i webbläsaren och sparas
// automatiskt när Mitt konto öppnas (se useSavePendingReport).

interface Props {
  result: CPIResult;
  analysis: Analysis;
  analysisReady: boolean;
  // Kortrapporten (kort PDF) kräver registrering. Fördjupningen (lång PDF) är en betald funktion.
  pdf: { busy: boolean; download: () => void };
  shortPdf: { busy: boolean; download: () => void };
  // Hämtar fördjupad text (om den saknas) och ger den kompletta analysen att spara.
  prepare: () => Promise<Analysis>;
  // Fördjupningen är låst (betald funktion): knappen förklarar det i stället för att ladda ner. Sparandet fungerar som vanligt.
  deepLocked?: boolean;
}

const inputClass =
  'w-full px-3.5 py-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg-raised)] text-[var(--fg)] text-[15px] outline-none focus:border-[var(--accent)]';
function PdfButton({ onClick, busy, label }: { onClick: () => void; busy: boolean; label: string }) {
  return (
    <button type="button" onClick={onClick} disabled={busy}
      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-dim)] disabled:opacity-60 text-sm font-semibold transition-colors">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" aria-hidden="true" />}
      {label}
    </button>
  );
}

const primary =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold rounded-[10px] transition-colors';

export function SaveReportPanel({ result, analysis, analysisReady, pdf, shortPdf, prepare, deepLocked = false }: Props) {
  const { user, profile } = useAuth();
  const { marketplace } = useMarketplace();
  const clientReportId = useMemo(() => crypto.randomUUID(), []);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [intent, setIntent] = useState<'save' | 'short' | 'deep'>('save');

  const [paidOpen, setPaidOpen] = useState(false);
  const via = marketplace?.slug ? `&via=${encodeURIComponent(marketplace.slug)}` : '';
  const isStaff = !!profile; // leverantörer och admin har inte Mitt konto

  async function doSave() {
    if (!consent) { toast.error('Godkänn att rapporten sparas för att fortsätta'); return; }
    setSaving(true);
    try {
      const full = await prepare();
      const id = await saveReport(clientReportId, buildSnapshot(result, full));
      clearPendingReport();
      setSavedId(id);
      toast.success('Rapporten är sparad i Mitt konto');
    } catch (e: any) {
      toast.error('Kunde inte spara rapporten', { description: e?.message });
    } finally {
      setSaving(false);
    }
  }

  // Efter inline-inloggning: spara direkt om samtycke redan getts i dialogen.
  const [saveAfterLogin, setSaveAfterLogin] = useState(false);
  useEffect(() => {
    if (user && saveAfterLogin && !saving && !savedId) {
      setSaveAfterLogin(false);
      doSave();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, saveAfterLogin]);

  const [pdfAfterLogin, setPdfAfterLogin] = useState<'short' | 'deep' | null>(null);
  useEffect(() => {
    if (user && pdfAfterLogin) {
      const which = pdfAfterLogin;
      setPdfAfterLogin(null);
      (which === 'short' ? shortPdf : pdf).download();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, pdfAfterLogin]);

  // Utloggade ber om inloggning med engångskod; inloggade får filen direkt.
  function requestPdf(which: 'short' | 'deep') {
    if (which === 'deep' && deepLocked) { setPaidOpen(true); return; } // betald funktion: förklara, ingen inloggning behövs
    if (user) { (which === 'short' ? shortPdf : pdf).download(); return; }
    setIntent(which);
    setLoginOpen(true);
  }

  // Knapparna i själva rapporten ber panelen hantera nedladdningen (och inloggningen).
  useEffect(() => {
    const handler = (e: Event) => {
      const which = (e as CustomEvent<'short' | 'deep'>).detail;
      document.getElementById('spara-rapport')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      requestPdf(which);
    };
    window.addEventListener('ski-request-pdf', handler);
    return () => window.removeEventListener('ski-request-pdf', handler);
  });

  function openLogin() {
    if (!consent) { toast.error('Godkänn att rapporten sparas för att fortsätta'); return; }
    // Reservplan om användaren väljer länken i mejlet i stället för koden.
    storePendingReport({ clientReportId, snapshot: buildSnapshot(result, analysis) });
    // Uppdatera reservkopian när fördjupningen är klar (om användaren går via mejllänken).
    prepare().then((full) => storePendingReport({ clientReportId, snapshot: buildSnapshot(result, full) })).catch(() => {});
    setIntent('save');
    setLoginOpen(true);
  }

  const shortLabel = user ? 'Ladda ner kortrapport (PDF)' : 'Registrera dig och ladda ner kortrapport';
  const shortButton = <PdfButton onClick={() => requestPdf('short')} busy={shortPdf.busy} label={shortLabel} />;

  return (
    <div id="spara-rapport" className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-raised)] p-5 sm:p-6 scroll-mt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-1">Spara och ladda ner</p>
          <h3 className="font-bold text-[var(--fg)] leading-snug">Spara rapporten och ladda ner kortrapporten</h3>
          <p className="mt-1.5 text-sm text-[var(--fg-muted)] leading-relaxed">
            <strong className="text-[var(--fg)]">Du behöver registrera dig för att spara rapporten och ladda ner kortrapporten som PDF.</strong>{' '}
            Det är gratis och går utan lösenord: vi skickar en engångskod till din e-post. Sparade rapporter hittar du sedan under Mitt konto.
          </p>
        </div>
        {savedId && (
          <Link to={`/konto?tab=rapporter${via}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline">
            Visa i Mitt konto
          </Link>
        )}
      </div>

      {savedId ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#15803D]">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />Sparad i Mitt konto
          </span>
          {shortButton}
        </div>
      ) : isStaff ? (
        <p className="mt-4 text-sm text-[var(--fg-muted)]">
          Du är inloggad som {profile?.role === 'admin' ? 'administratör' : 'leverantör'}. Rapporter sparas på ett köparkonto: logga ut och logga in som köpare för att spara.
          <span className="mt-3 flex flex-wrap gap-3">{shortButton}</span>
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-2.5 text-sm text-[var(--fg-muted)] leading-snug cursor-pointer">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-[var(--border)] accent-[var(--accent)]" />
            <span>{REPORT_CONSENT_TEXT}</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            {user ? (
              <button type="button" onClick={doSave} disabled={saving || !analysisReady} className={primary}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" aria-hidden="true" />}
                Spara rapporten
              </button>
            ) : (
              <button type="button" onClick={openLogin} disabled={!analysisReady} className={primary}>
                <LogIn className="w-4 h-4" aria-hidden="true" />Registrera dig och spara
              </button>
            )}
            {shortButton}
            {!analysisReady && <span className="text-xs text-[var(--fg-subtle)]">Väntar på att analysen blir klar…</span>}
          </div>
        </div>
      )}

      <div className="mt-5 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-lg">
          <p className="text-sm font-semibold text-[var(--fg)] flex flex-wrap items-center gap-2">
            Fördjupningsrapport (PDF)
            {deepLocked && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-dim)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]"><Lock className="w-3 h-3" aria-hidden="true" />Betald funktion</span>}
          </p>
          <p className="mt-0.5 text-xs text-[var(--fg-muted)] leading-relaxed">
            {deepLocked
              ? 'Cirka 20 sidor med varje dimension, risker och möjligheter, prioritering och kompetenser per roll. Kräver betalning utöver registreringen.'
              : 'Cirka 20 sidor med varje dimension, risker och möjligheter, prioritering och kompetenser per roll. Kräver registrering.'}
          </p>
        </div>
        {deepLocked ? (
          <button type="button" onClick={() => setPaidOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-dim)] text-sm font-semibold transition-colors">
            <Lock className="w-4 h-4" aria-hidden="true" />Beställ fördjupningen
          </button>
        ) : (
          <PdfButton onClick={() => requestPdf('deep')} busy={pdf.busy} label={user ? 'Ladda ner fördjupning (PDF)' : 'Registrera dig och ladda ner fördjupning'} />
        )}
      </div>

      <DeepReportInfoDialog open={paidOpen} onOpenChange={setPaidOpen} showAdvisory={!marketplace} />
      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} redirectVia={via} intent={intent}
        onLoggedIn={() => { setLoginOpen(false); if (intent === 'save') setSaveAfterLogin(true); else setPdfAfterLogin(intent); }} />
    </div>
  );
}

function LoginDialog({ open, onOpenChange, onLoggedIn, redirectVia, intent }: {
  open: boolean; onOpenChange: (o: boolean) => void; onLoggedIn: () => void; redirectVia: string; intent: 'save' | 'short' | 'deep';
}) {
  const login = useEmailCodeLogin(`/konto?tab=rapporter${redirectVia}`);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (!email.trim()) return;
    if (await login.sendCode(email)) setSent(true);
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const user = await login.verify(email, code);
    if (user) onLoggedIn();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ub-theme sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{intent !== 'save' ? 'Registrera dig för att ladda ner PDF' : 'Registrera dig för att spara'}</DialogTitle>
          <DialogDescription>
            Ange din e-postadress så skickar vi en engångskod. Inget lösenord behövs, och ett gratis konto skapas automatiskt om du är ny.
          </DialogDescription>
        </DialogHeader>
        {!sent ? (
          <form onSubmit={send} className="space-y-3">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="namn@foretag.se" className={inputClass} autoFocus />
            <button type="submit" disabled={login.sending} className={`${primary} w-full`}>
              {login.sending ? 'Skickar…' : 'Skicka kod'}
            </button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-3">
            <p className="text-sm text-[var(--fg-muted)]">Vi har skickat en kod till {email}.{intent === 'save' ? ' Du kan också klicka på länken i mejlet, då hittar du rapporten i Mitt konto.' : ''}</p>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" required value={code}
              onChange={(e) => setCode(e.target.value)} placeholder="Kod från mejlet" className={inputClass} autoFocus />
            {login.error && <p className="text-xs text-red-600">{login.error}</p>}
            <button type="submit" disabled={login.verifying} className={`${primary} w-full`}>
              {login.verifying ? 'Kontrollerar…' : intent !== 'save' ? 'Fortsätt och ladda ner' : 'Fortsätt och spara'}
            </button>
            <button type="button" disabled={login.cooldown > 0 || login.sending} onClick={() => send()}
              className="w-full text-xs text-[var(--fg-muted)] hover:underline disabled:opacity-60">
              {login.cooldown > 0 ? `Skicka ny kod (${login.cooldown} s)` : 'Skicka ny kod'}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
