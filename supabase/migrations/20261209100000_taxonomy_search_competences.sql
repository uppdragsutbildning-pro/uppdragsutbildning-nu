-- LI4: sök bland ALLA kompetensgrupper och kompetenser i den cachade JobTech-taxonomin (inte bara de som hör till en roll),
-- så att köparen kan lägga till egna områden, och lista alla kompetenser i en grupp. Bara läsfunktioner, inga schemaändringar.

-- Sök kompetensgrupper (skill-headline) och enskilda kompetenser (skill) på namn.
-- Korta sökord (under 4 tecken, t.ex. "AI") matchas som hela ord så att de inte ger brus ("Paintball" för "ai").
-- Breda grupper som "Övriga kompetenser" tas inte med som områden. Träffar som börjar på sökordet kommer först.
CREATE OR REPLACE FUNCTION public.taxonomy_search_competences(p_query TEXT, p_limit INTEGER DEFAULT 12)
RETURNS TABLE (kind TEXT, id TEXT, label TEXT, group_id TEXT, group_label TEXT)
LANGUAGE sql STABLE AS $$
  WITH q AS (
    SELECT btrim(coalesce(p_query, '')) AS t,
           replace(replace(replace(btrim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') AS like_t,
           regexp_replace(btrim(coalesce(p_query, '')), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') AS re_t
  ),
  hits AS (
    SELECT 'group'::text AS kind, h.id, h.label, NULL::text AS group_id, NULL::text AS group_label, 0 AS ord
    FROM public.taxonomy_concepts h, q
    WHERE h.type = 'skill-headline' AND h.deprecated_in_version IS NULL
      AND length(q.t) >= 2
      AND (CASE WHEN length(q.t) < 4 THEN h.label ~* ('\m' || q.re_t || '\M') ELSE h.label ILIKE '%' || q.like_t || '%' END)
      AND h.label !~* '^(övriga|allmänna|certifikat|yrkesbevis|examen|körkort)'
    UNION ALL
    SELECT 'skill', s.id, s.label, hh.id, hh.label, 1
    FROM (
      SELECT DISTINCT ON (s0.id) s0.id, s0.label
      FROM public.taxonomy_concepts s0, q
      WHERE s0.type = 'skill' AND s0.deprecated_in_version IS NULL
        AND length(q.t) >= 2
        AND (CASE WHEN length(q.t) < 4 THEN s0.label ~* ('\m' || q.re_t || '\M') ELSE s0.label ILIKE '%' || q.like_t || '%' END)
      ORDER BY s0.id
    ) s
    LEFT JOIN LATERAL (
      SELECT h.id, h.label
      FROM public.taxonomy_relations rb
      JOIN public.taxonomy_concepts h ON h.id = rb.to_id AND h.type = 'skill-headline'
      WHERE rb.from_id = s.id AND rb.relation = 'broader'
      ORDER BY h.label
      LIMIT 1
    ) hh ON true
  )
  SELECT hits.kind, hits.id, hits.label, hits.group_id, hits.group_label
  FROM hits, q
  ORDER BY (hits.label ILIKE q.like_t || '%') DESC, hits.ord, hits.label
  LIMIT greatest(1, least(coalesce(p_limit, 12), 30));
$$;

-- Alla kompetenser i en kompetensgrupp, oberoende av yrkesroll. Används för att fördjupa ett eget område
-- och för att koppla kurser till det.
CREATE OR REPLACE FUNCTION public.taxonomy_headline_skills(p_group_id TEXT)
RETURNS TABLE (id TEXT, label TEXT)
LANGUAGE sql STABLE AS $$
  SELECT s.id, s.label
  FROM public.taxonomy_relations rb
  JOIN public.taxonomy_concepts s ON s.id = rb.from_id AND s.type = 'skill' AND s.deprecated_in_version IS NULL
  WHERE rb.relation = 'broader' AND rb.to_id = p_group_id
  ORDER BY s.label
  LIMIT 300;
$$;

GRANT EXECUTE ON FUNCTION public.taxonomy_search_competences(TEXT, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_headline_skills(TEXT) TO anon, authenticated;
