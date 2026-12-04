// Underlag för kortrapporten (3 sidor, gratis för alla som svarar). Samma modell används på skärmen och i PDF:en.
// Allt här är deterministiskt: AI-texterna kommer in via analysen, och citat hämtas alltid ur respondentens
// egna svar (språkligt bearbetade), aldrig ur fri AI-text.

import {
  DIM_KEYS, polishFreetext,
  type Analysis, type DimKey, type Priority, type RecDim,
} from './kompetensindexReport';
import type { MatchedCourse } from './reportCourseMatching';
import type { CPIResult } from '../app/components/pages/KompetensindexPage';

export interface ShortRole { label: string; ssykGroup: string | null }

export interface ShortArea {
  title: string;
  priority: Priority;
  roles: string[];
  // Respondentens egna ord kopplade till området (språkligt bearbetade) och vilken fråga de kommer från.
  quote: string | null;
  quoteFrom: 'AF4' | 'KP5' | 'SR4' | null;
  course: MatchedCourse | null;
  // Förifylld text till »Begär offert«.
  requestQuery: string;
}

export interface ShortAction { title: string; body: string }

export interface ShortReportModel {
  roles: ShortRole[];
  areas: ShortArea[];
  actions: ShortAction[];
  plan: Analysis['roadmap'];
  strongest: DimKey;
  weakest: DimKey;
  insatstyp: string[];
  upplagg: string[];
}

const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const FIELD_OF_DIM: Partial<Record<RecDim, 'af4' | 'pf5' | 'tr4'>> = { AF: 'af4', KP: 'pf5', SR: 'tr4' };
const FROM_LABEL = { af4: 'AF4', pf5: 'KP5', tr4: 'SR4' } as const;

export function clip(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  if (stop > max * 0.5) return cut.slice(0, stop + 1);
  return cut.replace(/\s+\S*$/, '') + '…';
}

export function firstSentence(text: string, max = 150): string {
  const m = text.trim().match(/^.*?[.!?](\s|$)/);
  return clip(m ? m[0] : text, max);
}

export function buildShortReport(result: CPIResult, analysis: Analysis, courseMap: Map<number, MatchedCourse[]>): ShortReportModel {
  const { scores, occupations, answers } = result;
  const strongest = DIM_KEYS.reduce((a, b) => (scores[a] <= scores[b] ? a : b));
  const weakest = DIM_KEYS.reduce((a, b) => (scores[a] >= scores[b] ? a : b));

  const roles: ShortRole[] = (occupations.length > 0
    ? occupations.map((o, i) => ({ label: o.label, ssykGroup: o.ssykGroupLabel ?? answers.li3?.[i]?.ssyk4Label ?? null }))
    : (answers.li3 ?? []).map((o) => ({ label: o.label, ssykGroup: o.ssyk4Label ?? null })));

  const ranked = analysis.recommendations
    .map((rec, idx) => ({ rec, idx }))
    .sort((a, b) => PRIORITY_ORDER[a.rec.priority] - PRIORITY_ORDER[b.rec.priority] || a.idx - b.idx);

  const areas: ShortArea[] = ranked.slice(0, 5).map(({ rec, idx }) => {
    const src = rec.quoteSource ?? FIELD_OF_DIM[rec.dimension];
    const raw = src ? (analysis.quotes?.[src]?.trim() || polishFreetext((answers as unknown as Record<string, string>)[src])) : '';
    const picked = (rec.roleIdx ?? []).filter((n) => n < roles.length).map((n) => roles[n].label);
    return {
      title: rec.title,
      priority: rec.priority,
      roles: picked.length > 0 ? picked : roles.map((r) => r.label),
      quote: raw ? clip(raw, 170) : null,
      quoteFrom: raw && src ? FROM_LABEL[src] : null,
      course: courseMap.get(idx)?.[0] ?? null,
      requestQuery: rec.title.slice(0, 200),
    };
  });

  const actions: ShortAction[] = ranked.slice(0, 3).map(({ rec }) => ({ title: rec.title, body: firstSentence(rec.body) }));

  return {
    roles, areas, actions,
    plan: analysis.roadmap,
    strongest, weakest,
    insatstyp: answers.li1 ?? [],
    upplagg: answers.li2 ?? [],
  };
}
