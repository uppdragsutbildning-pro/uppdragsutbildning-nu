import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';

// Veckovis synk av JobTech Taxonomy (taxonomy.api.jobtechdev.se) till cachetabellerna taxonomy_*.
// Hämtar allt via GraphQL, och lämnar över till SQL-funktionen taxonomy_apply_sync som tillämpar versionen
// atomärt och loggar ändrade/utgångna begrepp i taxonomy_sync_log. Skyddas av CRON_SECRET.

const API = 'https://taxonomy.api.jobtechdev.se/v1/taxonomy';

interface Ref { id: string }
interface GqlConcept {
  id: string;
  preferred_label: string;
  definition?: string | null;
  ssyk_code_2012?: string | null;
  broader?: Ref[];
  related?: Ref[];
}

async function gql(query: string): Promise<GqlConcept[]> {
  const res = await fetch(`${API}/graphql?${new URLSearchParams({ query })}`, { signal: AbortSignal.timeout(45000) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json['taxonomy/error'] || json.errors) {
    throw new Error(`GraphQL-fel (${res.status}): ${JSON.stringify(json?.['taxonomy/error'] ?? json?.errors ?? '').slice(0, 300)}`);
  }
  return json.data.concepts as GqlConcept[];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const versions = await fetch(`${API}/main/versions`, { signal: AbortSignal.timeout(15000) }).then((r) => r.json());
    const latest = [...versions].sort((a: any, b: any) => a['taxonomy/version'] - b['taxonomy/version']).pop();
    if (!latest) throw new Error('Inga taxonomiversioner returnerades');

    const [fields, ssyk4, names, headlines, skills] = await Promise.all([
      gql('{ concepts(type:"occupation-field", limit:1000) { id preferred_label } }'),
      gql('{ concepts(type:"ssyk-level-4", limit:1000) { id preferred_label definition ssyk_code_2012 broader(type:"occupation-field"){id} related(type:"skill"){id} } }'),
      gql('{ concepts(type:"occupation-name", limit:10000) { id preferred_label definition broader(type:"ssyk-level-4"){id} } }'),
      gql('{ concepts(type:"skill-headline", limit:1000) { id preferred_label } }'),
      gql('{ concepts(type:"skill", limit:50000) { id preferred_label broader(type:"skill-headline"){id} } }'),
    ]);

    const concepts: object[] = [];
    const relations: { from_id: string; to_id: string; relation: 'broader' | 'related' }[] = [];
    const add = (type: string, list: GqlConcept[]) => {
      for (const c of list) {
        concepts.push({ id: c.id, type, label: c.preferred_label, definition: c.definition ?? null, ssyk_code: c.ssyk_code_2012 ?? null });
        for (const b of c.broader ?? []) relations.push({ from_id: c.id, to_id: b.id, relation: 'broader' });
        for (const r of c.related ?? []) relations.push({ from_id: c.id, to_id: r.id, relation: 'related' });
      }
    };
    add('occupation-field', fields);
    add('ssyk-level-4', ssyk4);
    add('occupation-name', names);
    add('skill-headline', headlines);
    add('skill', skills);

    const { data, error } = await supabaseAdmin.rpc('taxonomy_apply_sync', {
      p_version: latest['taxonomy/version'],
      p_timestamp: latest['taxonomy/timestamp'],
      p_concepts: concepts,
      p_relations: relations,
    });
    if (error) throw error;
    return res.status(200).json({ ok: true, ...data, relations: relations.length });
  } catch (err) {
    console.error('sync-taxonomy error:', err);
    return res.status(500).json({ error: 'Synk misslyckades', details: String((err as Error)?.message ?? err) });
  }
}
