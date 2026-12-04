-- Cache av Arbetsförmedlingens JobTech Taxonomy (taxonomy.api.jobtechdev.se) för Strategiskt kompetensindex.
--
-- Begreppen hämtas inte live vid varje svar utan läses in av ett schemalagt jobb (api/sync-taxonomy.ts) och
-- läses sedan härifrån. Varje svar i enkäten sparar concept-id + taxonomiversion, så att data går att
-- aggregera även när taxonomin uppdateras.
--
-- Begreppstyper som cachas: occupation-field (yrkesområde), ssyk-level-4 (SSYK-grupp), occupation-name
-- (yrkesbenämning), skill-headline (kompetensgrupp), skill (kompetensbegrepp).
-- Relationer som cachas: occupation-name → ssyk-level-4 (broader), ssyk-level-4 → occupation-field (broader),
-- ssyk-level-4 → skill (related), skill → skill-headline (broader).
--
-- Rent additivt: nya tabeller och funktioner, inga befintliga tabeller rörs. Skrivning sker bara via service
-- role (synkjobbet); klienter har bara läsrätt (och sync_log bara för admin).

-- ── Versioner ───────────────────────────────────────────────────────────
CREATE TABLE public.taxonomy_versions (
  version INTEGER PRIMARY KEY,
  taxonomy_timestamp TIMESTAMPTZ,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_current BOOLEAN NOT NULL DEFAULT false
);
-- Högst en aktuell version.
CREATE UNIQUE INDEX taxonomy_versions_one_current ON public.taxonomy_versions (is_current) WHERE is_current;

-- ── Begrepp ─────────────────────────────────────────────────────────────
CREATE TABLE public.taxonomy_concepts (
  id TEXT PRIMARY KEY,                  -- JobTechs concept-id, t.ex. 'UMGQ_Hmq_ccz'
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  definition TEXT,
  ssyk_code TEXT,                       -- SSYK 2012-kod för ssyk-level-4
  first_seen_version INTEGER NOT NULL,
  last_seen_version INTEGER NOT NULL,
  -- Satt när begreppet försvunnit ur taxonomin (utgånget). Raden behålls så att gamla svar kan tolkas.
  deprecated_in_version INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX taxonomy_concepts_type_idx ON public.taxonomy_concepts (type) WHERE deprecated_in_version IS NULL;
CREATE INDEX taxonomy_concepts_label_idx ON public.taxonomy_concepts (type, lower(label) text_pattern_ops);

-- ── Relationer ──────────────────────────────────────────────────────────
CREATE TABLE public.taxonomy_relations (
  from_id TEXT NOT NULL REFERENCES public.taxonomy_concepts(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES public.taxonomy_concepts(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK (relation IN ('broader', 'related')),
  PRIMARY KEY (from_id, to_id, relation)
);
CREATE INDEX taxonomy_relations_to_idx ON public.taxonomy_relations (to_id, relation);

-- ── Synklogg: ändrade och utgångna begrepp ──────────────────────────────
CREATE TABLE public.taxonomy_sync_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  from_version INTEGER,
  to_version INTEGER NOT NULL,
  added_count INTEGER NOT NULL DEFAULT 0,
  changed_count INTEGER NOT NULL DEFAULT 0,
  deprecated_count INTEGER NOT NULL DEFAULT 0,
  -- [{ id, type, change: 'added'|'changed'|'deprecated', label, old_label }] (högst 500 poster)
  details JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- ── RLS ─────────────────────────────────────────────────────────────────
ALTER TABLE public.taxonomy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxonomy_concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxonomy_relations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxonomy_sync_log ENABLE ROW LEVEL SECURITY;

-- Taxonomin är publik information. Anonyma besökare (Quick Scan) måste kunna läsa den.
CREATE POLICY "Anyone can read taxonomy versions" ON public.taxonomy_versions FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anyone can read taxonomy concepts" ON public.taxonomy_concepts FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anyone can read taxonomy relations" ON public.taxonomy_relations FOR SELECT TO anon, authenticated USING (true);
-- coalesce: is_admin() ger NULL för oinloggade, och NULL får aldrig tolkas som tillåtet.
CREATE POLICY "Admins can read taxonomy sync log" ON public.taxonomy_sync_log FOR SELECT TO authenticated USING (coalesce(is_admin(), false));
-- Ingen INSERT/UPDATE/DELETE-policy: bara service role (synkjobbet) skriver.

-- ── Läsfunktioner för enkäten ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.taxonomy_current_version()
RETURNS INTEGER LANGUAGE sql STABLE AS $$
  SELECT version FROM public.taxonomy_versions WHERE is_current LIMIT 1;
$$;

-- Yrkesområden (steg 1).
CREATE OR REPLACE FUNCTION public.taxonomy_occupation_fields()
RETURNS TABLE (id TEXT, label TEXT) LANGUAGE sql STABLE AS $$
  SELECT c.id, c.label FROM public.taxonomy_concepts c
  WHERE c.type = 'occupation-field' AND c.deprecated_in_version IS NULL
  ORDER BY c.label;
$$;

-- Yrkesbenämningar med SSYK-grupp och yrkesområde. Används både för sök i ett område (reservväg när
-- autocomplete-API:t inte svarar) och för att koppla ihop träffar från autocomplete med SSYK-grupp och område.
-- p_ids: begränsa till dessa benämningar. p_field_id: begränsa till ett yrkesområde. p_query: delsträng i namnet.
CREATE OR REPLACE FUNCTION public.taxonomy_occupations(
  p_ids TEXT[] DEFAULT NULL,
  p_field_id TEXT DEFAULT NULL,
  p_query TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20
)
RETURNS TABLE (id TEXT, label TEXT, ssyk4_id TEXT, ssyk4_label TEXT, ssyk_code TEXT, field_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT o.id, o.label, g.id, g.label, g.ssyk_code, f.id
  FROM public.taxonomy_concepts o
  JOIN public.taxonomy_relations ro ON ro.from_id = o.id AND ro.relation = 'broader'
  JOIN public.taxonomy_concepts g ON g.id = ro.to_id AND g.type = 'ssyk-level-4'
  JOIN public.taxonomy_relations rg ON rg.from_id = g.id AND rg.relation = 'broader'
  JOIN public.taxonomy_concepts f ON f.id = rg.to_id AND f.type = 'occupation-field'
  WHERE o.type = 'occupation-name' AND o.deprecated_in_version IS NULL
    AND (p_ids IS NULL OR o.id = ANY (p_ids))
    AND (p_field_id IS NULL OR f.id = p_field_id)
    AND (p_query IS NULL OR o.label ILIKE '%' || p_query || '%')
  ORDER BY (o.label ILIKE p_query || '%') DESC, o.label
  LIMIT greatest(1, least(coalesce(p_limit, 20), 200));
$$;

GRANT EXECUTE ON FUNCTION public.taxonomy_current_version() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_occupation_fields() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_occupations(TEXT[], TEXT, TEXT, INTEGER) TO anon, authenticated;

-- ── Synk: tillämpa en hämtad taxonomiversion atomärt ────────────────────
-- Anropas bara av api/sync-taxonomy.ts med service role. Allt sker i en transaktion, så läsare ser aldrig
-- en halv synk. p_concepts: [{id,type,label,definition,ssyk_code}], p_relations: [{from_id,to_id,relation}].
-- Begrepp som saknas i den nya hämtningen markeras utgångna (raden behålls). Skyddsspärr: om hämtningen
-- har under hälften så många begrepp som cachen (t.ex. ett halvt API-svar) avbryts allt.
CREATE OR REPLACE FUNCTION public.taxonomy_apply_sync(
  p_version INTEGER,
  p_timestamp TIMESTAMPTZ,
  p_concepts JSONB,
  p_relations JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  prev_version INTEGER;
  existing_active INTEGER;
  incoming_count INTEGER;
  n_added INTEGER;
  n_changed INTEGER;
  n_deprecated INTEGER;
  details JSONB;
BEGIN
  IF p_version IS NULL OR jsonb_typeof(p_concepts) <> 'array' OR jsonb_typeof(p_relations) <> 'array' THEN
    RAISE EXCEPTION 'Invalid input' USING ERRCODE = '22023';
  END IF;

  SELECT version INTO prev_version FROM taxonomy_versions WHERE is_current;

  -- Rensa eventuella kvarvarande temptabeller (om funktionen anropas två gånger i samma transaktion).
  DROP TABLE IF EXISTS _tx_in, _tx_rel, _tx_changes;

  CREATE TEMP TABLE _tx_in ON COMMIT DROP AS
    SELECT DISTINCT ON (id) id, type, label, definition, ssyk_code
    FROM jsonb_to_recordset(p_concepts) AS x(id TEXT, type TEXT, label TEXT, definition TEXT, ssyk_code TEXT)
    WHERE id IS NOT NULL AND type IS NOT NULL AND label IS NOT NULL;
  CREATE TEMP TABLE _tx_rel ON COMMIT DROP AS
    SELECT DISTINCT from_id, to_id, relation
    FROM jsonb_to_recordset(p_relations) AS x(from_id TEXT, to_id TEXT, relation TEXT)
    WHERE relation IN ('broader', 'related');

  SELECT count(*) INTO incoming_count FROM _tx_in;
  SELECT count(*) INTO existing_active FROM taxonomy_concepts WHERE deprecated_in_version IS NULL;
  IF existing_active > 0 AND incoming_count < existing_active / 2 THEN
    RAISE EXCEPTION 'Sync avbruten: % begrepp hämtades men % finns i cachen', incoming_count, existing_active USING ERRCODE = '22023';
  END IF;

  -- Logg: tillagda, ändrade (namn/definition/kod, eller återaktiverade) och utgångna begrepp.
  CREATE TEMP TABLE _tx_changes ON COMMIT DROP AS
    SELECT i.id, i.type, 'added'::text AS change, i.label, NULL::text AS old_label
      FROM _tx_in i LEFT JOIN taxonomy_concepts c ON c.id = i.id WHERE c.id IS NULL
    UNION ALL
    SELECT i.id, i.type, 'changed', i.label, c.label
      FROM _tx_in i JOIN taxonomy_concepts c ON c.id = i.id
      WHERE c.label IS DISTINCT FROM i.label OR c.definition IS DISTINCT FROM i.definition
         OR c.ssyk_code IS DISTINCT FROM i.ssyk_code OR c.deprecated_in_version IS NOT NULL
    UNION ALL
    SELECT c.id, c.type, 'deprecated', c.label, NULL
      FROM taxonomy_concepts c LEFT JOIN _tx_in i ON i.id = c.id
      WHERE c.deprecated_in_version IS NULL AND i.id IS NULL;

  SELECT count(*) FILTER (WHERE change = 'added'),
         count(*) FILTER (WHERE change = 'changed'),
         count(*) FILTER (WHERE change = 'deprecated')
    INTO n_added, n_changed, n_deprecated FROM _tx_changes;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO details
    FROM (SELECT * FROM _tx_changes WHERE change <> 'added' ORDER BY change, type, label LIMIT 500) t;

  INSERT INTO taxonomy_concepts (id, type, label, definition, ssyk_code, first_seen_version, last_seen_version, deprecated_in_version, updated_at)
    SELECT id, type, label, definition, ssyk_code, p_version, p_version, NULL, now() FROM _tx_in
  ON CONFLICT (id) DO UPDATE SET
    type = EXCLUDED.type, label = EXCLUDED.label, definition = EXCLUDED.definition, ssyk_code = EXCLUDED.ssyk_code,
    last_seen_version = EXCLUDED.last_seen_version, deprecated_in_version = NULL, updated_at = now();

  UPDATE taxonomy_concepts c SET deprecated_in_version = p_version, updated_at = now()
    WHERE c.deprecated_in_version IS NULL AND NOT EXISTS (SELECT 1 FROM _tx_in i WHERE i.id = c.id);

  -- Relationer: lägg till nya, ta bort de som inte längre finns.
  INSERT INTO taxonomy_relations (from_id, to_id, relation)
    SELECT r.from_id, r.to_id, r.relation FROM _tx_rel r
    WHERE EXISTS (SELECT 1 FROM taxonomy_concepts WHERE id = r.from_id) AND EXISTS (SELECT 1 FROM taxonomy_concepts WHERE id = r.to_id)
  ON CONFLICT DO NOTHING;
  DELETE FROM taxonomy_relations t
    WHERE NOT EXISTS (SELECT 1 FROM _tx_rel r WHERE r.from_id = t.from_id AND r.to_id = t.to_id AND r.relation = t.relation);

  UPDATE taxonomy_versions SET is_current = false WHERE is_current;
  INSERT INTO taxonomy_versions (version, taxonomy_timestamp, synced_at, is_current)
    VALUES (p_version, p_timestamp, now(), true)
  ON CONFLICT (version) DO UPDATE SET is_current = true, synced_at = now(), taxonomy_timestamp = EXCLUDED.taxonomy_timestamp;

  INSERT INTO taxonomy_sync_log (from_version, to_version, added_count, changed_count, deprecated_count, details)
    VALUES (prev_version, p_version, n_added, n_changed, n_deprecated, details);

  RETURN jsonb_build_object('from_version', prev_version, 'to_version', p_version,
    'added', n_added, 'changed', n_changed, 'deprecated', n_deprecated, 'concepts', incoming_count);
END;
$$;

REVOKE ALL ON FUNCTION public.taxonomy_apply_sync(INTEGER, TIMESTAMPTZ, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_apply_sync(INTEGER, TIMESTAMPTZ, JSONB, JSONB) TO service_role;
