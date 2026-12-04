// Kompetenstaggar på kurser. Källor:
//  - ssyk: kompetensbegrepp i Arbetsförmedlingens taxonomi (SSYK 2012), samma vokabulär som köparens yrkesval
//  - esco: EU:s kompetenstaxonomi ESCO, som finns i samma API och är bredare på tvärgående kompetenser
// Taggar sparas som [{ id, title, source }] i trainings.ssyk_skills (jsonb). Äldre taggar utan source räknas som ssyk.

import { supabase } from './supabaseClient';

const API_BASE = 'https://taxonomy.api.jobtechdev.se/v1/taxonomy';

export type SkillSource = 'ssyk' | 'esco';
export interface CourseSkillTag {
  id: string;
  title: string;
  source: SkillSource;
  // Hur taggen kom till: föreslagen av AI eller vald manuellt. Båda bekräftas alltid av en person innan de sparas.
  origin?: 'ai' | 'manual';
  // Vem som satte taggen: leverantören själv eller CTC Nordic (admin, å leverantörens vägnar).
  tagged_by?: 'provider' | 'admin';
  // Taxonomiversionen taggen sattes mot, så att den går att följa när JobTech uppdaterar sina begrepp.
  taxonomy_version?: number;
  // När en person bekräftade taggen (ISO-tid). Äldre taggar saknar fältet och räknas som bekräftade.
  confirmed_at?: string;
}

// Förslag från AI-funktionen. confidence visar hur säker uppslaget är: 'high' = begreppets namn motsvarar frasen.
export interface CourseSkillSuggestion extends CourseSkillTag {
  confidence: 'high' | 'medium' | 'low';
  phrase: string;
}

export const MAX_COURSE_SKILLS = 10;

export const SOURCE_LABEL: Record<SkillSource, string> = { ssyk: 'SSYK', esco: 'ESCO' };
const TYPE_BY_SOURCE: Record<SkillSource, string> = { ssyk: 'skill', esco: 'esco-skill' };

type Concept = { 'taxonomy/id': string; 'taxonomy/preferred-label': string };

export function normalizeCourseSkills(raw: unknown): CourseSkillTag[] {
  if (!Array.isArray(raw)) return [];
  const out: CourseSkillTag[] = [];
  for (const r of raw) {
    if (r && typeof r.id === 'string' && typeof r.title === 'string') {
      out.push({
        id: r.id,
        title: r.title,
        source: r.source === 'esco' ? 'esco' : 'ssyk',
        ...(r.origin === 'ai' || r.origin === 'manual' ? { origin: r.origin } : {}),
        ...(typeof r.confirmed_at === 'string' ? { confirmed_at: r.confirmed_at } : {}),
        ...(r.tagged_by === 'provider' || r.tagged_by === 'admin' ? { tagged_by: r.tagged_by } : {}),
        ...(typeof r.taxonomy_version === 'number' ? { taxonomy_version: r.taxonomy_version } : {}),
      });
    }
  }
  return out;
}

async function autocomplete(query: string, source: SkillSource, limit: number, signal?: AbortSignal): Promise<CourseSkillTag[]> {
  const qs = new URLSearchParams({ 'query-string': query, type: TYPE_BY_SOURCE[source], limit: String(limit) });
  const res = await fetch(`${API_BASE}/suggesters/autocomplete?${qs}`, { signal });
  if (!res.ok) throw new Error(`Taxonomy API: ${res.status}`);
  const concepts: Concept[] = await res.json();
  return concepts.map((c) => ({ id: c['taxonomy/id'], title: c['taxonomy/preferred-label'], source }));
}

// Söker i båda vokabulärerna. SSYK först eftersom den ligger närmast köparens yrkesval.
export async function searchCourseSkills(query: string, signal?: AbortSignal): Promise<CourseSkillTag[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const [ssyk, esco] = await Promise.all([
    autocomplete(q, 'ssyk', 6, signal).catch(() => []),
    autocomplete(q, 'esco', 6, signal).catch(() => []),
  ]);
  return [...ssyk, ...esco];
}

export interface SkillSuggestInput {
  title: string;
  description: string;
  targetAudience: string;
  learningOutcomes: string[];
}

// Ber servern föreslå taggar utifrån kursens text. Förslagen är riktiga begrepp ur taxonomin
// (servern slår upp dem), och sparas aldrig här: leverantören väljer vilka som läggs till.
// Stämplar bekräftelsetid på taggar som saknar den. Anropas när en person sparar kursen.
// by/version stämplas bara på nya taggar; redan bekräftade behåller sina värden.
export function stampConfirmed(tags: CourseSkillTag[], opts?: { by?: 'provider' | 'admin'; taxonomyVersion?: number | null }): CourseSkillTag[] {
  const now = new Date().toISOString();
  return tags.map((t) => {
    if (t.confirmed_at) return t;
    return {
      ...t,
      confirmed_at: now,
      ...(opts?.by ? { tagged_by: opts.by } : {}),
      ...(typeof opts?.taxonomyVersion === 'number' ? { taxonomy_version: opts.taxonomyVersion } : {}),
    };
  });
}

export function normalizeSuggestions(raw: unknown): CourseSkillSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: CourseSkillSuggestion[] = [];
  for (const r of raw) {
    if (r && typeof r.id === 'string' && typeof r.title === 'string') {
      out.push({
        id: r.id,
        title: r.title,
        source: r.source === 'esco' ? 'esco' : 'ssyk',
        origin: 'ai',
        confidence: r.confidence === 'high' || r.confidence === 'low' ? r.confidence : 'medium',
        phrase: typeof r.phrase === 'string' ? r.phrase : '',
      });
    }
  }
  return out;
}

export async function suggestCourseSkills(
  input: SkillSuggestInput,
  accessToken: string
): Promise<CourseSkillSuggestion[]> {
  const res = await fetch('/api/suggest-course-skills', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? 'Kunde inte hämta förslag');
  return normalizeSuggestions(data.suggestions);
}

export interface UntaggedCourse {
  id: string;
  title: string;
  description: string;
  target_audience: string | null;
  learning_outcomes: string[];
  is_active: boolean;
  provider_name?: string;
}

// Kurser som saknar kompetenstaggar (utkast och publicerade). Med providerId: leverantörens egna. Utan: alla
// leverantörers (kräver admin, RLS släpper bara igenom admin).
export async function fetchUntaggedCourses(providerId?: string): Promise<UntaggedCourse[]> {
  let q = supabase
    .from('trainings')
    .select('id, title, description, target_audience, learning_outcomes, is_active, ssyk_skills, providers(name)')
    .order('created_at', { ascending: false })
    .limit(providerId ? 500 : 1000);
  if (providerId) q = q.eq('provider_id', providerId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? [])
    .filter((t: any) => normalizeCourseSkills(t.ssyk_skills).length === 0)
    .map((t: any) => ({
      id: t.id,
      title: t.title,
      description: t.description ?? '',
      target_audience: t.target_audience ?? null,
      learning_outcomes: Array.isArray(t.learning_outcomes) ? t.learning_outcomes : [],
      is_active: !!t.is_active,
      provider_name: t.providers?.name ?? undefined,
    }));
}
