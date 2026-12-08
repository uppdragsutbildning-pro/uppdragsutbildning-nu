import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, CalendarCheck, Download, FileText, GraduationCap, Lock } from 'lucide-react';
import { useAuth } from '../../../../contexts/AuthContext';
import { useDeepAccess } from '../../../../lib/deepAccess';
import { DeepReportInfoDialog } from './DeepReportInfoDialog';
import { DIMS, DIM_KEYS, TOTAL_BAND_TEXT, bandFor, dimBandLabel, type Analysis, type Priority } from '../../../../lib/kompetensindexReport';
import { ADVISORY_BOOKING_URL, ADVISORY_LABEL } from '../../../../lib/advisory';
import { INDUSTRY_BENCHMARK_MIN } from '../../../../lib/reportConfig';
import { buildShortReport } from '../../../../lib/shortReport';
import type { MatchedCourse } from '../../../../lib/reportCourseMatching';
import type { CPIResult } from '../../pages/KompetensindexPage';
import { ScoreGauge } from './ReportCharts';
import { Card } from './ReportSections';

interface Props {
  result: CPIResult;
  analysis: Analysis;
  courseMap: Map<number, MatchedCourse[]>;
  aiLoading: boolean;
  coursesLoading: boolean;
  via: string | null;
  showAdvisory: boolean;
  // Nedladdning kräver inloggning och hanteras av panelen "Spara och ladda ner" (se SaveReportPanel).
  readOnly?: boolean;
  pdf: { busy: boolean; download: () => void };
  onOpenDeep: () => void;
}

const PRIORITY: Record<Priority, { label: string; color: string; bg: string }> = {
  high: { label: 'Hög', color: '#B91C1C', bg: '#FEF2F2' },
  medium: { label: 'Medel', color: '#A16207', bg: '#FEFCE8' },
  low: { label: 'Låg', color: '#15803D', bg: '#F0FDF4' },
};

function PageHeader({ n, title, intro }: { n: number; title: string; intro?: string }) {
  return (
    <header className="mb-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-1.5">Kortrapport · sida {n} av 3</p>
      <h2 className="text-[clamp(1.35rem,2.6vw,1.75rem)] font-bold leading-tight tracking-[-0.02em] text-[var(--fg)]">{title}</h2>
      {intro && <p className="mt-2 text-[15px] leading-relaxed text-[var(--fg-muted)] max-w-2xl">{intro}</p>}
    </header>
  );
}

function Lines() {
  return (
    <div className="animate-pulse space-y-2">
      <div className="h-3.5 bg-[var(--chip-bg)] rounded w-full" />
      <div className="h-3.5 bg-[var(--chip-bg)] rounded w-[85%]" />
    </div>
  );
}

export function ShortReport({ result, analysis, courseMap, aiLoading, coursesLoading, via, showAdvisory, pdf, onOpenDeep, readOnly = false }: Props) {
  const { user } = useAuth();
  const deepAccess = useDeepAccess();
  const [paidOpen, setPaidOpen] = useState(false);
  const { scores } = result;
  const total = bandFor(scores.total);
  const m = buildShortReport(result, analysis, courseMap);
  const suffix = via ? `?via=${encodeURIComponent(via)}` : '';

  return (
    <div className="space-y-14">
      {/* Sida 1: Överblick */}
      <section>
        <PageHeader n={1} title="Överblick" intro="Var ni står, vad som är starkast och vad som bör göras först." />
        <div className="grid md:grid-cols-[300px_1fr] gap-4 items-stretch">
          <Card className="flex flex-col items-center justify-center text-center">
            <ScoreGauge score={scores.total} />
            <span className="inline-block px-3.5 py-1 rounded-full text-sm font-semibold border mt-1"
              style={{ color: total.color, backgroundColor: total.bg, borderColor: total.border }}>
              {total.label} kompetenstryck
            </span>
            <p className="text-sm text-[var(--fg-muted)] leading-relaxed mt-3">{TOTAL_BAND_TEXT[total.index]}</p>
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-2">Kort bedömning</p>
            {aiLoading ? <Lines /> : <p className="text-[15px] text-[var(--fg)] leading-relaxed">{analysis.overallAssessment}</p>}
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mt-5 mb-3">De fyra dimensionerna (högre = större behov)</p>
            <ul className="space-y-3">
              {DIM_KEYS.map((d) => {
                const b = bandFor(scores[d]);
                return (
                  <li key={d}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-[var(--fg)]">{DIMS[d].label}</span>
                      <span className="shrink-0 font-semibold" style={{ color: b.color }}>{scores[d]} · {dimBandLabel(d, scores[d])}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--chip-bg)] mt-1.5 overflow-hidden" role="img" aria-label={`${DIMS[d].label}: ${scores[d]} av 100`}>
                      <div className="h-full rounded-full" style={{ width: `${scores[d]}%`, backgroundColor: b.color }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 mt-4">
          <div className="rounded-[12px] bg-[#F0FDF4] px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#15803D] mb-1">Styrka</p>
            {aiLoading ? <Lines /> : <p className="text-sm text-[var(--fg)] leading-snug">{analysis.messages.strength.body}</p>}
          </div>
          <div className="rounded-[12px] bg-[#FEF2F2] px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C] mb-1">Största risk</p>
            {aiLoading ? <Lines /> : <p className="text-sm text-[var(--fg)] leading-snug">{analysis.topRisk}</p>}
          </div>
          <div className="rounded-[12px] bg-[var(--accent-dim)] px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)] mb-1">Första åtgärd</p>
            {aiLoading ? <Lines /> : <p className="text-sm text-[var(--fg)] leading-snug">{analysis.topAction}</p>}
          </div>
        </div>

        <div className="mt-4 rounded-[12px] border border-dashed border-[var(--border)] px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-subtle)] mb-0.5">Branschjämförelse</p>
          <p className="text-sm text-[var(--fg-muted)]">Visas när {INDUSTRY_BENCHMARK_MIN} företag i er bransch har svarat.</p>
        </div>
      </section>

      {/* Sida 2: Yrkesroller och kompetensbehov */}
      <section>
        <PageHeader n={2} title="Yrkesroller och kompetensbehov" intro="Rollerna ni prioriterat och de kompetensområden vi rekommenderar att ni börjar med." />

        <Card className="mb-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-3">Prioriterade yrkesroller</p>
          {m.roles.length === 0 ? (
            <p className="text-sm text-[var(--fg-muted)]">Inga yrkesroller valda.</p>
          ) : (
            <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2.5">
              {m.roles.map((r, i) => (
                <li key={`${r.label}-${i}`} className="text-sm">
                  <span className="font-medium text-[var(--fg)]">{r.label}</span>
                  {r.ssykGroup && <span className="block text-xs text-[var(--fg-muted)]">SSYK-grupp: {r.ssykGroup}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-3">
          {aiLoading ? (
            <Card><Lines /></Card>
          ) : m.areas.map((a, i) => {
            const pr = PRIORITY[a.priority];
            return (
              <Card key={`${a.title}-${i}`} className="!p-4 sm:!p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold text-[var(--fg)] leading-snug">{a.title}</h3>
                  <span className="shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
                    style={{ color: pr.color, backgroundColor: pr.bg }}>{pr.label} prioritet</span>
                </div>
                {a.roles.length > 0 && <p className="text-xs text-[var(--fg-muted)] mt-1.5">Berörda roller: {a.roles.join(', ')}</p>}
                {a.quote && (
                  <blockquote className="mt-3 border-l-[3px] border-[var(--accent)] pl-3 text-sm text-[var(--fg)] leading-snug">
                    {a.quote}
                    <footer className="text-[11px] text-[var(--fg-subtle)] mt-1">Era egna ord ({a.quoteFrom}), språkligt bearbetade</footer>
                  </blockquote>
                )}
                <div className="mt-3 pt-3 border-t border-[var(--border)] text-sm">
                  {a.course ? (
                    <Link to={a.course.slug ? `/kurs/${a.course.slug}${suffix}` : `/training/${a.course.id}${suffix}`}
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 font-medium text-[var(--accent)] hover:underline">
                      <GraduationCap className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{a.course.title}{a.course.providerName ? ` · ${a.course.providerName}` : ''}</span>
                    </Link>
                  ) : coursesLoading ? (
                    <span className="text-[var(--fg-subtle)]">Söker matchande utbildning…</span>
                  ) : (
                    <Link to={`/efterfraga?q=${encodeURIComponent(a.requestQuery)}${via ? `&via=${encodeURIComponent(via)}` : ''}`}
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 font-medium text-[var(--accent)] hover:underline">
                      <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />Ingen färdig utbildning matchar: begär offert
                    </Link>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        <Card className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-3">Önskad insats och upplägg</p>
          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-[var(--fg-muted)] mb-1.5">Typ av insats</p>
              <Chips items={m.insatstyp} />
            </div>
            <div>
              <p className="text-xs text-[var(--fg-muted)] mb-1.5">Upplägg</p>
              <Chips items={m.upplagg} />
            </div>
          </div>
        </Card>
      </section>

      {/* Sida 3: Väg framåt */}
      <section>
        <PageHeader n={3} title="Väg framåt" intro="Tre åtgärder i ordning och en plan för de närmaste tolv månaderna." />

        {aiLoading ? <Card><Lines /></Card> : (
          <ol className="space-y-3 mb-4">
            {m.actions.map((a, i) => (
              <li key={`${a.title}-${i}`} className="flex gap-3 items-start bg-[var(--bg-raised)] border border-[var(--border)] rounded-[14px] p-4">
                <span className="w-7 h-7 shrink-0 rounded-full bg-[var(--accent)] text-white text-sm font-bold flex items-center justify-center">{i + 1}</span>
                <div>
                  <p className="font-semibold text-[var(--fg)] leading-snug">{a.title}</p>
                  <p className="text-sm text-[var(--fg-muted)] leading-snug mt-0.5">{a.body}</p>
                </div>
              </li>
            ))}
          </ol>
        )}

        <Card className="mb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)] mb-3">Plan för tolv månader</p>
          {aiLoading ? <Lines /> : (
            <ol className="grid sm:grid-cols-4 gap-3">
              {m.plan.map((s, i) => (
                <li key={i} className="rounded-[12px] bg-[var(--bg)] px-3.5 py-3">
                  <p className="text-[11px] font-semibold text-[var(--fg-subtle)]">{s.period}</p>
                  <p className="text-sm font-semibold text-[var(--fg)] mt-0.5">{s.title}</p>
                  <p className="text-xs text-[var(--fg-muted)] leading-snug mt-1">{s.text}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
          <ActionLink to={`/catalog${suffix}`} primary>Hitta utbildning</ActionLink>
          <ActionLink to={`/efterfraga${suffix}`}>Begär offert</ActionLink>
          {showAdvisory && (
            <a href={ADVISORY_BOOKING_URL} target="_blank" rel="noopener noreferrer" className={btn(false)}>
              <CalendarCheck className="w-4 h-4" aria-hidden="true" />{ADVISORY_LABEL}
            </a>
          )}
        </div>

        {/* Två val med samma funktion som panelen Spara och ladda ner: kortrapporten kräver registrering, fördjupningen är en betald funktion. */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-raised)] px-5 py-4 flex flex-col">
            <p className="font-semibold text-[var(--fg)] flex items-center gap-2"><FileText className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />Kortrapporten som PDF</p>
            <p className="mt-1 text-sm text-[var(--fg-muted)] flex-1">Den här sammanfattningen att spara och dela. Gratis, kräver att du registrerar dig.</p>
            <button onClick={() => (readOnly ? pdf.download() : window.dispatchEvent(new CustomEvent('ski-request-pdf', { detail: 'short' })))} disabled={pdf.busy}
              className="mt-3 self-start inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-raised)] hover:bg-[var(--chip-bg)] disabled:opacity-60 text-[var(--fg)] text-sm font-medium transition-colors">
              <Download className="w-4 h-4" aria-hidden="true" />{pdf.busy ? 'Skapar PDF…' : user ? 'Ladda ner kortrapport (PDF)' : 'Registrera dig och ladda ner'}
            </button>
          </div>
          <div className="rounded-[14px] bg-[var(--accent-dim)] px-5 py-4 flex flex-col">
            <p className="font-semibold text-[var(--fg)] flex flex-wrap items-center gap-2">
              Vill ni gå djupare?
              {deepAccess ? null : <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-raised)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]"><Lock className="w-3 h-3" aria-hidden="true" />Betald funktion</span>}
            </p>
            <p className="mt-1 text-sm text-[var(--fg-muted)] flex-1">
              Fördjupningsrapporten (PDF) går igenom varje dimension, risker och möjligheter, prioritering och kompetenser per roll.
              {deepAccess ? ' Kräver registrering.' : ' Kräver betalning utöver registreringen.'}
            </p>
            <button onClick={() => (readOnly ? (deepAccess ? onOpenDeep() : setPaidOpen(true)) : window.dispatchEvent(new CustomEvent('ski-request-pdf', { detail: 'deep' })))} className={`${btn(true)} mt-3 self-start`}>
              {deepAccess ? 'Hämta fördjupningen (PDF)' : 'Beställ fördjupningen'}<ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <DeepReportInfoDialog open={paidOpen} onOpenChange={setPaidOpen} showAdvisory={showAdvisory} />
      </section>
    </div>
  );
}

const btn = (primary: boolean) =>
  `inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-[12px] text-sm font-semibold transition-colors ${
    primary ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white' : 'border border-[var(--border)] bg-[var(--bg-raised)] hover:bg-[var(--chip-bg)] text-[var(--fg)]'
  }`;

function ActionLink({ to, primary, children }: { to: string; primary?: boolean; children: ReactNode }) {
  return <Link to={to} className={btn(!!primary)}>{children}</Link>;
}

function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return <p className="text-sm text-[var(--fg-muted)]">Inget valt.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((t) => <span key={t} className="px-3 py-1 rounded-full bg-[var(--chip-bg)] text-sm text-[var(--fg)]">{t}</span>)}
    </div>
  );
}
