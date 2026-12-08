import { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ArrowLeft, CheckCircle, Circle, Loader2, X, BarChart3, Brain, Target, Sparkles, Clock, Users, FileText, ArrowRight } from 'lucide-react';
import { searchSni, type SniEntry } from '../../data/sniData';
import { ScaleButtons } from '../kompetensindex/ScaleButtons';
import { MultiSelectChips } from '../kompetensindex/MultiSelectChips';
import { OccupationPicker } from '../kompetensindex/OccupationPicker';
import { CompetencePicker } from '../kompetensindex/CompetencePicker';
import { QuestionCard } from '../kompetensindex/QuestionCard';
import { FreetextAssist } from '../kompetensindex/FreetextAssist';
import { ResultsView } from '../kompetensindex/ResultsView';
import { supabase } from '../../../lib/supabaseClient';
import { fetchOccupationDetails, fetchOccupationFields, getTaxonomyVersion, type CompetenceNeed, type OccupationDetails, type OccupationField, type OccupationName, type OccupationSkill } from '../../../lib/jobtechTaxonomy';

const STEPS = [
  { id: 'info', label: 'Info' },
  { id: 'af', label: 'AF' },
  { id: 'lf', label: 'KP' },
  { id: 'ok', label: 'OK' },
  { id: 'tr', label: 'SR' },
  { id: 'insats', label: 'Insats' },
  { id: 'larande', label: 'LI1–3' },
  { id: 'behov', label: 'LI4' },
];

const SECTION_COLORS: Record<string, string> = {
  af: 'border-blue-600',
  lf: 'border-red-500',
  ok: 'border-green-600',
  tr: 'border-blue-600',
  insats: 'border-amber-500',
  larande: 'border-purple-500',
};

interface Answers {
  contactName: string;
  companyName: string;
  email: string;
  industry: string;
  companySize: string;
  userRole: string;
  af1: number; af2: number; af3: number; af4: string;
  pf1: number; pf2: number; pf3: number; pf4: number; pf5: string;
  ok1: number; ok2: number; ok3: number; ok4: number;
  tr1: number; tr2: number; tr3: number; tr4: string;
  si1: number; si2: number; si3: number; si4: number;
  li1: string[]; li2: string[]; li3: OccupationName[];
  // Valda yrkesområden (JobTech occupation-field). Varje roll i li3 hör till ett av dem via fieldId. Saknas i äldre svar.
  li3Fields?: OccupationField[];
  // Valda kompetensbehov per roll (LI3 steg 3, valfritt). Max tre grupper per roll.
  li3Needs?: CompetenceNeed[];
  // Mätning av AI-hjälpen i LI3: vad som föreslogs och om köparen tyckte att områdesförslagen stämde.
  aiHelp?: { roles?: string[]; areas?: { roleId: string; groupId: string }[]; feedback?: 'ja' | 'nej' };
}

const initialAnswers: Answers = {
  contactName: '', companyName: '', email: '', industry: '', companySize: '', userRole: '',
  af1: 0, af2: 0, af3: 0, af4: '',
  pf1: 0, pf2: 0, pf3: 0, pf4: 0, pf5: '',
  ok1: 0, ok2: 0, ok3: 0, ok4: 0,
  tr1: 0, tr2: 0, tr3: 0, tr4: '',
  si1: 0, si2: 0, si3: 0, si4: 0,
  li1: [], li2: [], li3: [], li3Fields: [],
};

// Grov nivå (låg/måttlig/hög) på de skalfrågor som är besvarade, som sammanhang för formuleringshjälpen.
function scaleLevelOf(vals: number[]): 'low' | 'medium' | 'high' | undefined {
  const filled = vals.filter((v) => v > 0);
  if (!filled.length) return undefined;
  const avg = filled.reduce((a, b) => a + b, 0) / filled.length;
  return avg >= 3.7 ? 'high' : avg >= 2.3 ? 'medium' : 'low';
}

// Yrkesområdena i svaret härleds ur rollerna. Etiketter behålls från tidigare listor när de finns.
function fieldsOfRoles(roles: OccupationName[], previous: OccupationField[]): OccupationField[] {
  const out: OccupationField[] = [];
  for (const r of roles) {
    if (!r.fieldId || out.some((f) => f.id === r.fieldId)) continue;
    out.push(previous.find((f) => f.id === r.fieldId) ?? fieldLabelCache.get(r.fieldId) ?? { id: r.fieldId, label: r.fieldId });
  }
  return out;
}

function dimScore(vals: number[], reversed: boolean): number {
  const filled = vals.filter((v) => v > 0);
  if (!filled.length) return 50;
  const avg = filled.reduce((a, b) => a + b, 0) / filled.length;
  return reversed
    ? Math.round(((5 - avg) / 4) * 100)
    : Math.round(((avg - 1) / 4) * 100);
}

export interface CPIResult {
  scores: { AF: number; LF: number; OK: number; TR: number; total: number };
  siScores: { si1: number; si2: number; si3: number; si4: number };
  ssykSkills: OccupationSkill[];
  occupations: OccupationDetails[];
  answers: Answers;
}

// Etiketter på yrkesområden, fylls när de hämtats (rollväljaren hämtar dem när LI3 visas).
const fieldLabelCache = new Map<string, OccupationField>();
fetchOccupationFields().then((fs) => fs.forEach((f) => fieldLabelCache.set(f.id, f))).catch(() => {});

export function KompetensindexPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const prefillAf4 = (location.state as { af4?: string } | null)?.af4 ?? '';
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({ ...initialAnswers, af4: prefillAf4 });
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [result, setResult] = useState<CPIResult | null>(null);
  const [openHint, setOpenHint] = useState<'af4' | 'pf5' | 'tr4' | null>(null);
  const [showExitDialog, setShowExitDialog] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [sniQuery, setSniQuery] = useState('');
  const [sniSuggestions, setSniSuggestions] = useState<SniEntry[]>([]);
  const [sniOpen, setSniOpen] = useState(false);
  const sniRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (sniRef.current && !sniRef.current.contains(e.target as Node)) {
        setSniOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSniInput = (val: string) => {
    setSniQuery(val);
    set('industry', val);
    setSniSuggestions(searchSni(val));
    setSniOpen(true);
  };

  const selectSni = (entry: SniEntry) => {
    const label = `${entry.code} – ${entry.label}`;
    setSniQuery(label);
    set('industry', label);
    setSniOpen(false);
    setSniSuggestions([]);
  };

  const toggleHint = (field: 'af4' | 'pf5' | 'tr4') =>
    setOpenHint((prev) => (prev === field ? null : field));

  const HINTS = {
    af4: {
      question: 'Tänk på det senaste halvåret — vad har tvingat er att ändra hur ni arbetar?',
      examples: [
        'AI och automatisering av arbetsflöden',
        'Förändrade kundförväntningar och nya affärsmodeller',
        'Nya regelverk och compliance-krav',
        'Snabbare produkt- eller tjänstecykler',
      ],
    },
    pf5: {
      question: 'Finns det projekt som drar ut på tiden, eller uppgifter som alltid hamnar längst ned på listan?',
      examples: [
        'Dataanalys och rapportering',
        'Kundkommunikation på nya digitala kanaler',
        'Implementering av nya system eller verktyg',
        'Strategisk planering och beslutsunderlag',
      ],
    },
    tr4: {
      question: 'Om ni skulle anställa fem personer imorgon — vilken kompetens saknas mest idag?',
      examples: [
        'Ledarskap i förändring och omställning',
        'Digital kompetens och AI-förståelse',
        'Analytisk förmåga och datadrivet beslutsfattande',
        'Kommunikation och förändringsledning',
      ],
    },
  };

  const HintBox = ({ field }: { field: 'af4' | 'pf5' | 'tr4' }) => {
    const hint = HINTS[field];
    return (
      <div className="mt-2">
        <button
          type="button"
          onClick={() => toggleHint(field)}
          className="text-xs text-slate-400 hover:text-slate-600 transition-colors"
        >
          💡 Hjälp mig tänka
        </button>
        {openHint === field && (
          <div
            className="mt-2 rounded-lg p-3 text-sm relative"
            style={{ background: '#F0F4FF', border: '1px solid #D0DBFF', borderRadius: 8 }}
          >
            <button
              type="button"
              onClick={() => setOpenHint(null)}
              className="absolute top-2 right-2 text-slate-400 hover:text-slate-600 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <p className="italic text-slate-500 mb-2 pr-5">{hint.question}</p>
            <p className="text-slate-500 text-xs mb-1">Andra verksamheter nämner ofta:</p>
            <ul className="space-y-0.5">
              {hint.examples.map((ex) => (
                <li key={ex} className="text-slate-600 text-xs flex items-start gap-1.5">
                  <span className="mt-0.5 text-[var(--marketplace-primary)]">•</span>{ex}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  // Köparens egna ord, som AI-förslagen i LI3 och LI4 utgår från.
  const freetextForAi = [answers.af4, answers.pf5, answers.tr4].filter(Boolean).join(' ');

  const set = (field: keyof Answers, value: number | string | string[] | OccupationName[]) =>
    setAnswers((prev) => ({ ...prev, [field]: value }));

  const canProceed = (): boolean => {
    if (step === 0) return !!(answers.contactName && answers.companyName && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email) && answers.industry && answers.companySize && answers.userRole);
    if (step === 1) return answers.af1 > 0 && answers.af2 > 0 && answers.af3 > 0 && answers.af4.trim().length > 0;
    if (step === 2) return answers.pf1 > 0 && answers.pf2 > 0 && answers.pf3 > 0 && answers.pf4 > 0 && answers.pf5.trim().length > 0;
    if (step === 3) return answers.ok1 > 0 && answers.ok2 > 0 && answers.ok3 > 0 && answers.ok4 > 0;
    if (step === 4) return answers.tr1 > 0 && answers.tr2 > 0 && answers.tr3 > 0 && answers.tr4.trim().length > 0;
    if (step === 5) return answers.si1 > 0 && answers.si2 > 0 && answers.si3 > 0 && answers.si4 > 0;
    if (step === 6) return answers.li1.length > 0 && answers.li2.length > 0 && answers.li3.length >= 1;
    if (step === 7) return true; // kompetensområden är valfria
    return false;
  };

  const handleAnalyze = async () => {
    setLoading(true);
    setLoadingStep(0);

    const AF = dimScore([answers.af1, answers.af2, answers.af3], false);
    const LF = dimScore([answers.pf1, answers.pf2, answers.pf3, answers.pf4], false);
    const OK = dimScore([answers.ok1, answers.ok2, answers.ok3, answers.ok4], true);
    const TR = dimScore([answers.tr1, answers.tr2, answers.tr3], true);
    const total = Math.round((AF + LF + OK + TR) / 4);

    setLoadingStep(1);
    let occupations: OccupationDetails[] = [];
    try {
      occupations = await fetchOccupationDetails(answers.li3.map((r) => r.id));
    } catch (err) {
      console.error('JobTech Taxonomy fetch error:', err);
    }
    const seenSkillIds = new Set<string>();
    const ssykSkills: OccupationSkill[] = [];
    for (const occ of occupations) {
      for (const skill of occ.skills) {
        if (seenSkillIds.has(skill.id)) continue;
        seenSkillIds.add(skill.id);
        ssykSkills.push(skill);
      }
    }

    setLoadingStep(2);
    // Taxonomiversionen svaren hör till (null om cachen ännu inte synkats).
    const taxonomyVersion = await getTaxonomyVersion();
    try {
      const row = {
        contact_name: answers.contactName,
        company_name: answers.companyName,
        contact_email: answers.email,
        industry: answers.industry,
        company_size: answers.companySize,
        respondent_role: answers.userRole,
        scores: { AF, LF, OK, TR, total },
        si_scores: { SI1: answers.si1, SI2: answers.si2, SI3: answers.si3, SI4: answers.si4 },
        freetext: { af4: answers.af4, pf5: answers.pf5, tr4: answers.tr4 },
        ssyk_skills: ssykSkills,
        li_preferences: {
          insatstyp: answers.li1,
          upplägg: answers.li2,
          // Yrkesområden och yrkesroller sparas som JobTech concept-id (+ SSYK-grupp per roll) tillsammans med
          // taxonomiversionen, så att svar går att aggregera även när taxonomin uppdateras.
          yrkesomraden: answers.li3Fields ?? [],
          yrkesroller: answers.li3,
          kompetenser: answers.li3Needs ?? [],
          taxonomy_version: taxonomyVersion,
          // Anonym mätning: hur många egna områden köparen lade till (visar var taxonomin är tunn). Namnen finns i `kompetenser`.
          egna_omraden_antal: (answers.li3Needs ?? []).filter((n) => n.custom).length,
          // Anonym mätning: antal förslag som visades och hur många som godtogs. Inga fritexter.
          ai_hjalp: answers.aiHelp ? {
            roller_foreslagna: answers.aiHelp.roles?.length ?? 0,
            roller_valda: (answers.aiHelp.roles ?? []).filter((id) => answers.li3.some((r) => r.id === id)).length,
            omraden_foreslagna: answers.aiHelp.areas?.length ?? 0,
            omraden_valda: (answers.aiHelp.areas ?? []).filter((a) => (answers.li3Needs ?? []).some((n) => n.roleId === a.roleId && n.groupId === a.groupId)).length,
            stammer: answers.aiHelp.feedback ?? null,
          } : null,
        },
        created_at: new Date().toISOString(),
      };
      // Svar på skalfrågorna (utan kontaktuppgifter) sparas så att adminvyn kan visa varje fråga. Kolumnen
      // finns först när migrationen är körd: saknas den provas insättningen igen utan svaren.
      const scaleAnswers = {
        af1: answers.af1, af2: answers.af2, af3: answers.af3,
        pf1: answers.pf1, pf2: answers.pf2, pf3: answers.pf3, pf4: answers.pf4,
        ok1: answers.ok1, ok2: answers.ok2, ok3: answers.ok3, ok4: answers.ok4,
        tr1: answers.tr1, tr2: answers.tr2, tr3: answers.tr3,
        si1: answers.si1, si2: answers.si2, si3: answers.si3, si4: answers.si4,
      };
      let { error: insertError } = await supabase.from('cpi_results').insert({ ...row, answers: scaleAnswers });
      if (insertError && /answers/i.test(`${insertError.message} ${insertError.details ?? ''}`)) {
        ({ error: insertError } = await supabase.from('cpi_results').insert(row));
      }
      if (insertError) console.error('Supabase insert error:', insertError);
      else console.log('CPI result saved successfully');
    } catch (err) { console.error('Supabase insert exception:', err); }

    setResult({
      scores: { AF, LF, OK, TR, total },
      siScores: { si1: answers.si1, si2: answers.si2, si3: answers.si3, si4: answers.si4 },
      ssykSkills,
      occupations,
      answers,
    });
    setLoading(false);
  };

  const reset = () => {
    setAnswers(initialAnswers);
    setStep(0);
    setResult(null);
    setLoadingStep(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const editStep = (targetStep: number) => {
    setResult(null);
    setStep(targetStep);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-10 h-10 text-[var(--marketplace-primary)] animate-spin mx-auto mb-6" />
          <div className="space-y-3">
            {['Beräknar CPI-index…', 'Hämtar SSYK-kompetenser…', 'Genererar rekommendationer…'].map(
              (label, i) => (
                <div key={i} className={`flex items-center gap-3 text-sm ${i <= loadingStep ? 'text-green-600' : 'text-slate-400'}`}>
                  {i <= loadingStep ? (
                    <CheckCircle className="w-4 h-4" />
                  ) : (
                    <Circle className="w-4 h-4" />
                  )}
                  {label}
                </div>
              )
            )}
          </div>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <ResultsView
        result={result}
        onReset={reset}
        onEditStep={editStep}
        onReanalyze={handleAnalyze}
      />
    );
  }

  if (showIntro) {
    return (
      <div className="min-h-screen bg-slate-50">
        {/* Hero */}
        <div className="bg-gradient-to-br from-[var(--marketplace-primary)]/90 via-[var(--marketplace-primary)] to-[var(--marketplace-primary)]/80 text-white">
          <div className="max-w-4xl mx-auto px-6 py-16 md:py-20">
            <div className="flex flex-col md:flex-row items-center gap-10">
              <div className="flex-1">
                <span className="inline-block bg-white/20 text-white text-xs font-semibold px-3 py-1 rounded-full mb-5 tracking-wide uppercase">
                  Strategisk analys
                </span>
                <h1 className="text-3xl md:text-4xl font-bold mb-4 leading-tight">
                  Strategiskt Kompetensindex<span className="text-blue-300">®</span>
                </h1>
                <p className="text-white/80 text-lg leading-relaxed">
                  En analys som hjälper er ledning att identifiera vilka kompetenser organisationen behöver utveckla för att nå sina mål — och var gapet mellan förändringstryck och förmåga att ställa om är som störst.
                </p>
              </div>
              {/* Icon composition */}
              <div className="hidden md:grid grid-cols-2 gap-4 flex-shrink-0">
                {[
                  { icon: <BarChart3 className="w-7 h-7" />, label: 'Index' },
                  { icon: <Brain className="w-7 h-7" />, label: 'AI-analys' },
                  { icon: <Target className="w-7 h-7" />, label: 'Prioritering' },
                  { icon: <Sparkles className="w-7 h-7" />, label: 'Matchning' },
                ].map((item, i) => (
                  <div key={i} className="w-24 h-24 bg-white/15 rounded-2xl flex flex-col items-center justify-center gap-2 text-white">
                    {item.icon}
                    <span className="text-xs font-medium">{item.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Info cards */}
        <div className="max-w-4xl mx-auto px-6 py-12">
          <div className="grid sm:grid-cols-2 gap-5 mb-8">
            {[
              {
                icon: <Users className="w-5 h-5 text-[var(--marketplace-primary)]" />,
                title: 'Vem svarar?',
                text: 'Analysen besvaras av en person med god överblick över organisationens arbetssätt och utvecklingsbehov — vanligtvis HR-chef, VD eller annan verksamhetsansvarig.',
              },
              {
                icon: <FileText className="w-5 h-5 text-[var(--marketplace-primary)]" />,
                title: 'Hur går det till?',
                text: 'Ni besvarar 24 frågor uppdelade i sex områden — från hur snabbt era arbetssätt förändras till hur väl ni har struktur för lärande i vardagen. Skalor, flerval och tre öppna frågor.',
              },
              {
                icon: <Clock className="w-5 h-5 text-[var(--marketplace-primary)]" />,
                title: 'Hur lång tid tar det?',
                text: 'Räkna med cirka 10–15 minuter.',
              },
              {
                icon: <BarChart3 className="w-5 h-5 text-[var(--marketplace-primary)]" />,
                title: 'Vad händer med era svar?',
                text: 'Era svar analyseras med AI-stöd (det ni skriver med egna ord skickas till en AI-tjänst som tar fram förslag på roller och kompetensområden) och sammanställs till en ledningsrapport med index, styrkor, risker och konkreta prioriteringar.',
              },
            ].map((item, i) => (
              <div key={i} className="bg-white rounded-xl border border-slate-200 p-5">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 bg-[var(--marketplace-primary)]/10 rounded-lg flex items-center justify-center">
                    {item.icon}
                  </div>
                  <h3 className="font-semibold text-slate-900">{item.title}</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>

          {/* Datahantering-not */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-8 flex items-start gap-3">
            <span className="text-amber-500 text-lg flex-shrink-0">⚠️</span>
            <p className="text-sm text-amber-800">
              <strong>Datahantering:</strong> Information om hur era svar lagras och behandlas är under utarbetande och kommer att publiceras inom kort.
            </p>
          </div>

          {/* Varför göra analysen — banner */}
          <div className="bg-gradient-to-r from-slate-800 to-slate-900 rounded-2xl p-7 mb-10 flex flex-col md:flex-row items-start md:items-center gap-4">
            <Target className="w-8 h-8 text-[var(--marketplace-primary)] flex-shrink-0" />
            <div>
              <h3 className="font-bold text-white mb-1">Varför göra analysen?</h3>
              <p className="text-slate-300 text-sm leading-relaxed">
                Resultatet ger er ett konkret underlag för att prioritera rätt insatser — och en direkt koppling till relevanta uppdragsutbildningar hos universitet, högskolor och yrkeshögskolor, matchade utifrån era faktiska behov.
              </p>
            </div>
          </div>

          {/* CTA */}
          <div className="flex justify-center">
            <button
              onClick={() => setShowIntro(false)}
              className="inline-flex items-center gap-2 bg-[var(--marketplace-primary)] hover:brightness-90 text-white px-8 py-4 rounded-xl font-semibold text-lg transition-colors shadow-lg shadow-[var(--marketplace-primary)]/20"
            >
              Starta analysen
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Exit confirmation dialog */}
      {showExitDialog && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-sm w-full">
            <h3 className="font-bold text-slate-900 mb-2">Avbryt analysen?</h3>
            <p className="text-slate-600 text-sm mb-5">Dina svar sparas inte om du lämnar nu.</p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => setShowExitDialog(false)}
                className="w-full bg-[var(--marketplace-primary)] hover:brightness-90 text-white py-2.5 rounded-lg font-medium text-sm transition-colors"
              >
                Fortsätt analysen
              </button>
              <button
                onClick={() => navigate('/')}
                className="w-full border border-slate-200 text-slate-600 hover:bg-slate-50 py-2.5 rounded-lg font-medium text-sm transition-colors"
              >
                Lämna ändå
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Progress bar */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setShowExitDialog(true)}
              className="flex items-center gap-1 text-sm text-slate-400 hover:text-slate-600 hover:underline transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Avbryt
            </button>
            <div className="flex items-center justify-between flex-1">
              {STEPS.map((s, i) => (
                <div key={s.id} className="flex items-center">
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                      i < step
                        ? 'bg-green-600 text-white'
                        : i === step
                        ? 'bg-[var(--marketplace-primary)] text-white'
                        : 'bg-slate-200 text-slate-500'
                    }`}>
                      {i < step ? '✓' : i + 1}
                    </div>
                    <span className={`text-xs mt-1 whitespace-nowrap ${
                      i === step ? 'text-[var(--marketplace-primary)] font-semibold' : 'text-slate-400'
                    }`}>
                      {s.label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div className={`h-px w-8 sm:w-16 mx-1 mb-4 ${i < step ? 'bg-green-400' : 'bg-slate-200'}`} />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6 py-10">
        {/* Step 0: Info */}
        {step === 0 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 mb-1">Om er verksamhet</h2>
              <p className="text-slate-500 text-sm">Grundläggande information för att anpassa analysen</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Namn</label>
                <input
                  type="text"
                  value={answers.contactName}
                  onChange={(e) => set('contactName', e.target.value)}
                  placeholder="Ange ditt namn"
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">E-postadress</label>
                <input
                  type="email"
                  value={answers.email}
                  onChange={(e) => set('email', e.target.value)}
                  placeholder="namn@foretag.se"
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Företagets namn</label>
                <input
                  type="text"
                  value={answers.companyName}
                  onChange={(e) => set('companyName', e.target.value)}
                  placeholder="Ange företagsnamn"
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                />
              </div>
              <div ref={sniRef} className="relative">
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Bransch <span className="text-slate-400 font-normal">(SNI)</span>
                </label>
                <input
                  type="text"
                  value={sniQuery}
                  onChange={(e) => handleSniInput(e.target.value)}
                  onFocus={() => { if (sniQuery) { setSniSuggestions(searchSni(sniQuery)); setSniOpen(true); } }}
                  placeholder="Sök bransch eller SNI-kod, t.ex. &quot;IT&quot; eller &quot;J62&quot;"
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                  autoComplete="off"
                />
                {sniOpen && sniSuggestions.length > 0 && (
                  <ul className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                    {sniSuggestions.map((entry) => (
                      <li
                        key={entry.code}
                        onMouseDown={() => selectSni(entry)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--marketplace-primary)]/10 cursor-pointer text-sm"
                      >
                        <span className="font-mono text-xs font-semibold text-[var(--marketplace-primary)] bg-[var(--marketplace-primary)]/10 px-1.5 py-0.5 rounded shrink-0">{entry.code}</span>
                        <span className="text-slate-700">{entry.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {sniQuery && !sniOpen && (
                  <p className="mt-1 text-xs text-slate-400">Tryck Enter eller välj ett förslag ovan</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Antal medarbetare</label>
                <select
                  value={answers.companySize}
                  onChange={(e) => set('companySize', e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                >
                  <option value="" disabled>Välj storlek</option>
                  <option>1–9</option>
                  <option>10–49</option>
                  <option>50–99</option>
                  <option>100–249</option>
                  <option>250–499</option>
                  <option>500–999</option>
                  <option>1 000–4 999</option>
                  <option>5 000+</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Din roll</label>
                <select
                  value={answers.userRole}
                  onChange={(e) => set('userRole', e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
                >
                  <option value="" disabled>Välj roll</option>
                  <option>VD / CEO</option>
                  <option>HR-chef / HR-direktör</option>
                  <option>HR-specialist / HR-generalist</option>
                  <option>Utbildningsansvarig / L&amp;D-chef</option>
                  <option>Avdelningschef / Enhetschef</option>
                  <option>Ekonomichef / CFO</option>
                  <option>Operativ chef / COO</option>
                  <option>Inköpsansvarig</option>
                  <option>Medarbetare utan chefsroll</option>
                  <option>Annan chef</option>
                  <option>Styrelseledamot / Ägare</option>
                  <option>Annat</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Step 1: AF */}
        {step === 1 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.af}`}>
              <h2 className="text-xl font-semibold text-slate-900">Arbetsförändring</h2>
              <p className="text-slate-500 text-sm">I vilken grad förändras er verksamhet?</p>
            </div>
            <QuestionCard id="AF1" question="I vilken grad förändras arbetssätten i er verksamhet idag?">
              <ScaleButtons value={answers.af1} onChange={(v) => set('af1', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="AF2" question="I vilken grad förväntas roller och arbetsuppgifter förändras de kommande två åren?">
              <ScaleButtons value={answers.af2} onChange={(v) => set('af2', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="AF3" question="I vilken grad har arbetet blivit mer komplext det senaste året?">
              <ScaleButtons value={answers.af3} onChange={(v) => set('af3', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="AF4" question="Vilka områden driver störst förändring just nu?" meta="Hjälper oss att ge mer träffsäkra rekommendationer">
              <textarea
                value={answers.af4}
                onChange={(e) => set('af4', e.target.value)}
                placeholder="Beskriv de viktigaste förändringsdrivkrafterna, t.ex. AI, digitalisering, regelverk, kundkrav…"
                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm min-h-[100px] resize-y focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
              />
              <HintBox field="af4" />
              <FreetextAssist field="af4" value={answers.af4} onChange={(v) => set('af4', v)} scaleLevel={scaleLevelOf([answers.af1, answers.af2, answers.af3])} />
            </QuestionCard>
          </div>
        )}

        {/* Step 2: KP */}
        {step === 2 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.lf}`}>
              <h2 className="text-xl font-semibold text-slate-900">Kompetenspåverkan</h2>
              <p className="text-slate-500 text-sm">I vilken grad påverkar kompetensbrist er verksamhet?</p>
            </div>
            <QuestionCard id="KP1" question="I vilken grad påverkar kompetensbrist kvaliteten i arbetet?">
              <ScaleButtons value={answers.pf1} onChange={(v) => set('pf1', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="KP2" question="I vilken grad påverkar kompetensbrist tempo eller produktivitet?">
              <ScaleButtons value={answers.pf2} onChange={(v) => set('pf2', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="KP3" question="I vilken grad påverkar kompetensbrist leveransförmågan?">
              <ScaleButtons value={answers.pf3} onChange={(v) => set('pf3', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="KP4" question="I vilken grad är verksamheten beroende av ett fåtal nyckelpersoner?">
              <ScaleButtons value={answers.pf4} onChange={(v) => set('pf4', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="KP5" question="Vilka arbetsuppgifter undviks, skjuts upp eller tar längre tid på grund av kompetensbrist?">
              <textarea
                value={answers.pf5}
                onChange={(e) => set('pf5', e.target.value)}
                placeholder="T.ex. offerter dröjer, rapporter fördröjs, tekniska ärenden eskaleras uppåt…"
                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm min-h-[100px] resize-y focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
              />
              <HintBox field="pf5" />
              <FreetextAssist field="pf5" value={answers.pf5} onChange={(v) => set('pf5', v)} scaleLevel={scaleLevelOf([answers.pf1, answers.pf2, answers.pf3, answers.pf4])} />
            </QuestionCard>
          </div>
        )}

        {/* Step 3: OK */}
        {step === 3 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.ok}`}>
              <h2 className="text-xl font-semibold text-slate-900">Omställningskapacitet</h2>
              <p className="text-slate-500 text-sm">Hur väl rustad är organisationen att lära och ställa om?</p>
            </div>
            <QuestionCard id="OK1" question="I vilken grad har organisationen tid och struktur för lärande i vardagen?">
              <ScaleButtons value={answers.ok1} onChange={(v) => set('ok1', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="OK2" question="I vilken grad har organisationen förmåga att snabbt lära om och anpassa arbetssätt?">
              <ScaleButtons value={answers.ok2} onChange={(v) => set('ok2', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="OK3" question="I vilken grad upplever ni att organisationen är trygg i förändring?">
              <ScaleButtons value={answers.ok3} onChange={(v) => set('ok3', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="OK4" question="I vilken grad utvecklas arbetssätt över team- eller avdelningsgränser?">
              <ScaleButtons value={answers.ok4} onChange={(v) => set('ok4', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
          </div>
        )}

        {/* Step 4: SR */}
        {step === 4 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.tr}`}>
              <h2 className="text-xl font-semibold text-slate-900">Strategisk riktning</h2>
              <p className="text-slate-500 text-sm">Hur tydlig är er strategiska riktning för kompetensutveckling?</p>
            </div>
            <QuestionCard id="SR1" question="I vilken grad är det tydligt vilka förmågor organisationen behöver utveckla framåt?">
              <ScaleButtons value={answers.tr1} onChange={(v) => set('tr1', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SR2" question="I vilken grad är framtida kompetensbehov kopplade till affärs- eller verksamhetsmål?">
              <ScaleButtons value={answers.tr2} onChange={(v) => set('tr2', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SR3" question="I vilken grad finns en tydlig plan för om kompetens ska rekryteras, kompetensväxlas eller utvecklas internt?">
              <ScaleButtons value={answers.tr3} onChange={(v) => set('tr3', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SR4" question="Vilka kompetenser bedömer ni som mest kritiska de kommande 12–24 månaderna?" meta="Används för kompetensmatchning">
              <textarea
                value={answers.tr4}
                onChange={(e) => set('tr4', e.target.value)}
                placeholder="T.ex. AI och dataanalys, ledarskap i förändring, hållbarhetsrapportering…"
                className="w-full border border-slate-300 rounded-lg px-4 py-3 text-sm min-h-[100px] resize-y focus:outline-none focus:border-[var(--marketplace-primary)] focus:ring-2 focus:ring-[var(--marketplace-primary)]/20"
              />
              <HintBox field="tr4" />
              <FreetextAssist field="tr4" value={answers.tr4} onChange={(v) => set('tr4', v)} scaleLevel={scaleLevelOf([answers.tr1, answers.tr2, answers.tr3])} />
            </QuestionCard>
          </div>
        )}

        {/* Step 5: SI */}
        {step === 5 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.insats}`}>
              <h2 className="text-xl font-semibold text-slate-900">Insatsbehov</h2>
              <p className="text-slate-500 text-sm">Vilka insatser behöver ni prioritera</p>
            </div>
            <QuestionCard id="SI1" question="I vilken grad ser ni behov av rekrytering av ny kompetens?">
              <ScaleButtons value={answers.si1} onChange={(v) => set('si1', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SI2" question="I vilken grad ser ni behov av kompetensväxling för befintliga medarbetare?">
              <ScaleButtons value={answers.si2} onChange={(v) => set('si2', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SI3" question="I vilken grad ser ni behov av kompetensutveckling för befintliga medarbetare?">
              <ScaleButtons value={answers.si3} onChange={(v) => set('si3', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>
            <QuestionCard id="SI4" question="I vilken grad ser ni behov av nya arbetssätt eller processförändringar?">
              <ScaleButtons value={answers.si4} onChange={(v) => set('si4', v)} labelLow="Inte alls" labelHigh="Mycket hög grad" />
            </QuestionCard>

          </div>
        )}

        {/* Step 6: LI — Lärande & insatser */}
        {step === 6 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.larande}`}>
              <h2 className="text-xl font-semibold text-slate-900">Lärande &amp; insatser</h2>
              <p className="text-slate-500 text-sm">Hur vill ni utveckla kompetensen?</p>
            </div>
            <QuestionCard id="LI1" question="Vilken typ av kompetensinsats tror ni skulle ge störst effekt?">
              <MultiSelectChips
                options={['Kort kurs (1–3 dagar)', 'Längre program', 'Workshop', 'Coaching & mentoring', 'Företagsanpassad uppdragsutbildning']}
                selected={answers.li1}
                onChange={(v) => set('li1', v)}
              />
            </QuestionCard>
            <QuestionCard id="LI2" question="Vilket upplägg passar er verksamhet bäst?">
              <MultiSelectChips
                options={['Digitalt/online', 'Fysiskt/på plats', 'Blandat lärande', 'Cohort-baserat', 'Självstudier i egen takt']}
                selected={answers.li2}
                onChange={(v) => set('li2', v)}
              />
            </QuestionCard>
            <QuestionCard id="LI3" question="Vilka yrkesroller vill ni prioritera kompetensutveckling för?" meta="Kopplas mot SSYK 2012 och används för att grunda rapportens kompetensrekommendationer">
              <OccupationPicker
                roles={answers.li3}
                freetext={freetextForAi}
                industry={answers.industry}
                onSuggested={(roles) => setAnswers((prev) => ({ ...prev, aiHelp: { ...prev.aiHelp, roles } }))}
                onChange={(roles) => setAnswers((prev) => ({
                  ...prev,
                  li3: roles,
                  // Yrkesområden härleds ur de valda rollerna (varje roll bär sitt område).
                  li3Fields: fieldsOfRoles(roles, prev.li3Fields ?? []),
                  // Tas en roll bort försvinner dess kompetensbehov också.
                  li3Needs: (prev.li3Needs ?? []).filter((n) => roles.some((r) => r.id === n.roleId)),
                }))}
              />
            </QuestionCard>
          </div>
        )}

        {/* Step 7: LI4 — Kompetensområden per roll */}
        {step === 7 && (
          <div className="space-y-5">
            <div className={`border-l-4 pl-4 ${SECTION_COLORS.larande}`}>
              <h2 className="text-xl font-semibold text-slate-900">Lärande &amp; insatser</h2>
              <p className="text-slate-500 text-sm">Vad behöver stärkas?</p>
            </div>
            <QuestionCard id="LI4" question="Vad behöver stärkas för de här rollerna?" meta="Valfritt. Områdena hör till rollernas kompetenser i SSYK 2012 och styr rapportens rekommendationer">
              <CompetencePicker
                roles={answers.li3}
                needs={answers.li3Needs ?? []}
                freetext={freetextForAi}
                onSuggested={(areas) => setAnswers((prev) => ({ ...prev, aiHelp: { ...prev.aiHelp, areas } }))}
                onFeedback={(feedback) => setAnswers((prev) => ({ ...prev, aiHelp: { ...prev.aiHelp, feedback } }))}
                onChange={(needs) => setAnswers((prev) => ({ ...prev, li3Needs: needs }))}
              />
            </QuestionCard>
          </div>
        )}

        {/* Navigation */}
        <div className="flex justify-between mt-8">
          {step > 0 ? (
            <button
              onClick={() => setStep((s) => s - 1)}
              className="px-6 py-3 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors"
            >
              ← Tillbaka
            </button>
          ) : (
            <div />
          )}

          {step < 7 ? (
            <button
              onClick={() => { setStep((s) => s + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              disabled={!canProceed()}
              className="px-8 py-3 bg-[var(--marketplace-primary)] text-white rounded-lg text-sm font-semibold hover:brightness-90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Nästa →
            </button>
          ) : (
            <button
              onClick={handleAnalyze}
              disabled={!canProceed()}
              className="px-8 py-3 bg-[var(--marketplace-secondary)] text-white rounded-lg text-sm font-semibold hover:brightness-90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Analysera →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
