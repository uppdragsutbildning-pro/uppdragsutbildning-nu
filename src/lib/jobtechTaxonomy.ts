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

// Rollsök (steg 2) med JobTechs autocomplete. Träffarna kopplas mot cachen för att få SSYK-grupp och område,
// och bara roller i det valda yrkesområdet visas. Svarar inte autocomplete-API:t söks cachen direkt.
export async function searchOccupationNames(fieldId: string, query: string): Promise<OccupationName[]> {
  if (!query.trim()) return [];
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
    const hits = concepts.map((c) => ({ id: c['taxonomy/id'], label: c['taxonomy/preferred-label'] }));
    if (hits.length === 0) return [];

    const enriched = new Map((await cachedOccupations({ p_ids: hits.map((h) => h.id) })).map((o) => [o.id, o]));
    // Cachen känner till roller men inte just den här träffen, eller träffen ligger i ett annat område: släng den.
    // Känner cachen inte alls till träffen (ännu osynkad) behålls den utan SSYK-grupp.
    return hits
      .filter((h) => !enriched.has(h.id) || enriched.get(h.id)!.field_id === fieldId)
      .map((h) => (enriched.has(h.id) ? toName(enriched.get(h.id)!) : { ...h, fieldId }));
  } catch {
    return (await cachedOccupations({ p_field_id: fieldId, p_query: query, p_limit: 10 })).map(toName);
  }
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
