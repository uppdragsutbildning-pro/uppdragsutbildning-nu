import { supabase } from './supabase';

const API_BASE = 'https://taxonomy.api.jobtechdev.se/v1/taxonomy';
const TTL_MS = 24 * 60 * 60 * 1000;

export interface OccupationField {
  id: string;
  label: string;
}

export interface OccupationName {
  id: string;
  label: string;
  // Fylls i när begreppet finns i den cachade taxonomin (taxonomy_*). Äldre svar saknar fälten.
  ssyk4Id?: string;
  ssyk4Label?: string;
  fieldId?: string;
}

export interface OccupationSkill {
  id: string;
  title: string;
}

export interface OccupationDetails {
  id: string;
  label: string;
  definition: string;
  ssykGroupLabel: string | null;
  skills: OccupationSkill[];
}

type Concept = {
  'taxonomy/id': string;
  'taxonomy/type': string;
  'taxonomy/preferred-label': string;
  'taxonomy/definition'?: string;
};

type CacheEntry<T> = { data: T; ts: number };
const memoryCache = new Map<string, CacheEntry<unknown>>();
const STORAGE_PREFIX = 'jobtech_taxonomy_cache_v1:';

function readCache<T>(key: string): T | undefined {
  const mem = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (mem && Date.now() - mem.ts < TTL_MS) return mem.data;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (Date.now() - parsed.ts >= TTL_MS) return undefined;
    memoryCache.set(key, parsed);
    return parsed.data;
  } catch {
    return undefined;
  }
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { data, ts: Date.now() };
  memoryCache.set(key, entry);
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // localStorage kan vara otillgängligt (privat läge/quota) - cachen blir då bara in-memory för sessionen.
  }
}

async function getConcepts(params: Record<string, string>): Promise<Concept[]> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API_BASE}/main/concepts?${qs}`);
  if (!res.ok) throw new Error(`JobTech Taxonomy API error: ${res.status}`);
  return res.json();
}

// Taxonomiversionen som cachen senast synkades mot. Sparas på varje svar så att data går att aggregera
// även när taxonomin uppdateras. Null om cachen inte finns (ännu).
let versionPromise: Promise<number | null> | null = null;
export function getTaxonomyVersion(): Promise<number | null> {
  if (!versionPromise) {
    versionPromise = Promise.resolve(supabase.rpc('taxonomy_current_version'))
      .then(({ data, error }) => (error || typeof data !== 'number' ? null : data))
      .catch(() => null);
  }
  return versionPromise;
}

// Yrkesområden (steg 1). Läses ur cachen; är den tom eller otillgänglig används API:t direkt som reserv.
export async function fetchOccupationFields(): Promise<OccupationField[]> {
  const key = 'occupation-fields';
  const cached = readCache<OccupationField[]>(key);
  if (cached) return cached;

  let fields: OccupationField[] = [];
  try {
    const { data, error } = await supabase.rpc('taxonomy_occupation_fields');
    if (!error && Array.isArray(data)) fields = (data as OccupationField[]).map((f) => ({ id: f.id, label: f.label }));
  } catch {
    // faller tillbaka på API:t nedan
  }

  if (fields.length === 0) {
    const concepts = await getConcepts({ type: 'occupation-field', limit: '100' });
    fields = concepts.map((c) => ({ id: c['taxonomy/id'], label: c['taxonomy/preferred-label'] }));
  }
  fields.sort((a, b) => a.label.localeCompare(b.label, 'sv'));
  writeCache(key, fields);
  return fields;
}

interface CachedOccupation {
  id: string; label: string; ssyk4_id: string; ssyk4_label: string; field_id: string;
}

async function cachedOccupations(args: { p_ids?: string[]; p_field_id?: string; p_query?: string; p_limit?: number }): Promise<CachedOccupation[]> {
  try {
    const { data, error } = await supabase.rpc('taxonomy_occupations', args);
    if (error || !Array.isArray(data)) return [];
    return data as CachedOccupation[];
  } catch {
    return [];
  }
}

const toName = (o: CachedOccupation): OccupationName => ({ id: o.id, label: o.label, ssyk4Id: o.ssyk4_id, ssyk4Label: o.ssyk4_label, fieldId: o.field_id });

// Rollsök (steg 2). Söker först i den cachade taxonomin: den är en publicerad version, så varje träff har SSYK-grupp,
// yrkesområde och kompetenser. JobTechs autocomplete kan returnera begrepp som ännu inte publicerats i någon
// version, och de går inte att koppla till kompetensgrupper. API:t används därför bara om cachen är tom (ej synkad).
// fieldId null = sök bland alla yrkesområden (varje träff bär med sig sitt område).
export async function searchOccupationNames(fieldId: string | null, query: string): Promise<OccupationName[]> {
  if (!query.trim()) return [];
  const cached = await cachedOccupations({ ...(fieldId ? { p_field_id: fieldId } : {}), p_query: query.trim(), p_limit: 10 });
  if (cached.length > 0) return cached.map(toName);
  if ((await getTaxonomyVersion()) !== null) return []; // cachen finns men har ingen träff
  if (!fieldId) return []; // API-reserven kräver ett område

  try {
    const qs = new URLSearchParams({
      'query-string': query,
      type: 'occupation-name',
      'related-ids': fieldId,
      relation: 'related',
      limit: '10',
    }).toString();
    const res = await fetch(`${API_BASE}/suggesters/autocomplete?${qs}`);
    if (!res.ok) throw new Error(`JobTech Taxonomy API error: ${res.status}`);
    const concepts: Concept[] = await res.json();
    return concepts.map((c) => ({ id: c['taxonomy/id'], label: c['taxonomy/preferred-label'], fieldId }));
  } catch {
    return [];
  }
}

// Ett urval roller i ett yrkesområde (för bläddring), i bokstavsordning. Tomt om cachen inte är synkad.
export async function listOccupationsInField(fieldId: string, limit = 30): Promise<OccupationName[]> {
  const cached = await cachedOccupations({ p_field_id: fieldId, p_limit: limit });
  return cached.map(toName);
}

async function fetchOneOccupationDetails(id: string): Promise<OccupationDetails> {
  const key = `occupation-details:${id}`;
  const cached = readCache<OccupationDetails>(key);
  if (cached) return cached;

  const [selfConcepts, essential, optional, broader] = await Promise.all([
    getConcepts({ id }),
    getConcepts({ 'related-ids': id, relation: 'essential' }).catch(() => []),
    getConcepts({ 'related-ids': id, relation: 'optional' }).catch(() => []),
    getConcepts({ 'related-ids': id, relation: 'broader' }).catch(() => []),
  ]);

  const self = selfConcepts[0];
  const label = self?.['taxonomy/preferred-label'] ?? id;
  const definition = self?.['taxonomy/definition'] ?? '';

  const ssykGroup = broader.find((c) => c['taxonomy/type'] === 'ssyk-level-4');
  const ssykGroupLabel = ssykGroup?.['taxonomy/preferred-label'] ?? null;

  const seen = new Set<string>();
  const skills: OccupationSkill[] = [];
  for (const c of [...essential, ...optional]) {
    if (seen.has(c['taxonomy/id'])) continue;
    seen.add(c['taxonomy/id']);
    skills.push({ id: c['taxonomy/id'], title: c['taxonomy/preferred-label'] });
  }

  const details: OccupationDetails = { id, label, definition, ssykGroupLabel, skills };
  writeCache(key, details);
  return details;
}

export async function fetchOccupationDetails(ids: string[]): Promise<OccupationDetails[]> {
  return Promise.all(ids.map((id) => fetchOneOccupationDetails(id)));
}

// ── LI3 steg 3: kompetensgrupper per yrkesroll ──────────────────────────
// Ett behov är en kompetensgrupp (JobTech skill-headline) kopplad till en roll, och kan fördjupas till
// enskilda kompetenser (skill). Alla val sparas med concept-id.

export interface CompetenceGroup { id: string; label: string; skillCount: number }
export interface GroupSkill { id: string; label: string }

export interface CompetenceNeed {
  roleId: string;
  ssyk4Id: string;
  groupId: string;
  groupLabel: string;
  // Tom/saknas = hela gruppen. Annars bara de valda kompetenserna.
  skills?: GroupSkill[];
  // Område som köparen lagt till själv (utöver rollens föreslagna). groupId är då ett taxonomi-id (grupp utanför rollen),
  // `egen:skill:<id>` (område uppkallat efter en enskild kompetens) eller `egen:<text>` (fritext utan taxonomikoppling).
  custom?: boolean;
}

// Högst tre områden ur rollens egna grupper, och högst fem totalt inklusive egna.
export const MAX_NEEDS_PER_ROLE = 3;
export const MAX_TOTAL_NEEDS_PER_ROLE = 5;

export interface CompetenceHit { kind: 'group' | 'skill'; id: string; label: string; groupId?: string; groupLabel?: string }

// Sök kompetensgrupper och kompetenser i hela taxonomin (för egna områden).
export async function searchCompetences(query: string): Promise<CompetenceHit[]> {
  if (query.trim().length < 2) return [];
  try {
    const { data, error } = await supabase.rpc('taxonomy_search_competences', { p_query: query.trim(), p_limit: 12 });
    if (error || !Array.isArray(data)) return [];
    return (data as { kind: 'group' | 'skill'; id: string; label: string; group_id: string | null; group_label: string | null }[])
      .map((r) => ({ kind: r.kind, id: r.id, label: r.label, groupId: r.group_id ?? undefined, groupLabel: r.group_label ?? undefined }));
  } catch {
    return [];
  }
}

// Alla kompetenser i en kompetensgrupp, oberoende av yrkesroll.
export async function fetchHeadlineSkills(groupId: string): Promise<GroupSkill[]> {
  try {
    const { data, error } = await supabase.rpc('taxonomy_headline_skills', { p_group_id: groupId });
    if (error || !Array.isArray(data)) return [];
    return data as GroupSkill[];
  } catch {
    return [];
  }
}

// Kompetensgrupper för en uppsättning SSYK-grupper (ur cachen). Tomt svar = cachen saknar data, steget kan hoppas över.
export async function fetchRoleCompetenceGroups(ssyk4Ids: string[]): Promise<Record<string, CompetenceGroup[]>> {
  const out: Record<string, CompetenceGroup[]> = {};
  if (ssyk4Ids.length === 0) return out;
  try {
    const { data, error } = await supabase.rpc('taxonomy_role_competence_groups', { p_ssyk4_ids: ssyk4Ids });
    if (error || !Array.isArray(data)) return out;
    for (const r of data as { ssyk4_id: string; group_id: string; group_label: string; skill_count: number }[]) {
      (out[r.ssyk4_id] ??= []).push({ id: r.group_id, label: r.group_label, skillCount: r.skill_count });
    }
  } catch {
    // tomt svar nedan
  }
  return out;
}

export async function fetchGroupSkills(ssyk4Id: string, groupId: string): Promise<GroupSkill[]> {
  try {
    const { data, error } = await supabase.rpc('taxonomy_group_skills', { p_ssyk4_id: ssyk4Id, p_group_id: groupId });
    if (error || !Array.isArray(data)) return [];
    return data as GroupSkill[];
  } catch {
    return [];
  }
}

// Alla kompetens-id:n som behoven täcker. Behov med valda enskilda kompetenser ger bara dem, övriga hela gruppen.
export async function resolveNeedSkillIds(needs: CompetenceNeed[]): Promise<string[]> {
  const ids = new Set<string>();
  const wholeGroups: { ssyk4Id: string; groupId: string }[] = [];
  const customGroups: string[] = [];
  for (const n of needs) {
    if (n.skills && n.skills.length > 0) n.skills.forEach((s) => ids.add(s.id));
    else if (n.custom) {
      // Fritext saknar taxonomikoppling. En grupp utanför rollen löses upp till alla sina kompetenser.
      if (!n.groupId.startsWith('egen:')) customGroups.push(n.groupId);
    } else wholeGroups.push({ ssyk4Id: n.ssyk4Id, groupId: n.groupId });
  }
  for (const g of customGroups) (await fetchHeadlineSkills(g)).forEach((sk) => ids.add(sk.id));
  if (wholeGroups.length > 0) {
    try {
      const { data, error } = await supabase.rpc('taxonomy_group_skill_ids', { p_pairs: wholeGroups });
      if (!error && Array.isArray(data)) (data as { skill_id: string }[]).forEach((r) => ids.add(r.skill_id));
    } catch {
      // behoven utan upplösning ger inga id:n, matchningen faller då tillbaka på rollens kompetenser
    }
  }
  return [...ids];
}

// ── Rangordning av kompetensområden (LI3 steg 3) ────────────────────────

export interface GroupInsight {
  // Antal kompetenser i området vars namn nämns i köparens egna ord.
  textHits: number;
  // Alla kompetens-id:n i området för rollen (används för att räkna matchande kurser).
  skillIds: Set<string>;
}

export const insightKey = (ssyk4Id: string, groupId: string) => `${ssyk4Id}|${groupId}`;

// Hämtar per område vilka kompetenser det innehåller och hur många som nämns i sökorden.
export async function fetchGroupInsights(
  pairs: { ssyk4Id: string; groupId: string }[],
  terms: string[]
): Promise<Map<string, GroupInsight>> {
  const out = new Map<string, GroupInsight>();
  if (pairs.length === 0) return out;
  for (const p of pairs) out.set(insightKey(p.ssyk4Id, p.groupId), { textHits: 0, skillIds: new Set() });
  try {
    const [ids, scores] = await Promise.all([
      supabase.rpc('taxonomy_group_skill_ids', { p_pairs: pairs }),
      terms.length > 0 ? supabase.rpc('taxonomy_group_text_scores', { p_pairs: pairs, p_terms: terms }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (!ids.error && Array.isArray(ids.data)) {
      for (const r of ids.data as { ssyk4_id: string; group_id: string; skill_id: string }[]) {
        out.get(insightKey(r.ssyk4_id, r.group_id))?.skillIds.add(r.skill_id);
      }
    }
    if (!scores.error && Array.isArray(scores.data)) {
      for (const r of scores.data as { ssyk4_id: string; group_id: string; hits: number }[]) {
        const g = out.get(insightKey(r.ssyk4_id, r.group_id));
        if (g) g.textHits = r.hits;
      }
    }
  } catch {
    // utan insikter visas områdena i ursprunglig ordning
  }
  return out;
}
