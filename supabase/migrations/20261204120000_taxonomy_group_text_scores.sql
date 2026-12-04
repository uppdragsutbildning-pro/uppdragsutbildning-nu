-- LI3 steg 3: rangordna kompetensområden efter hur väl de passar köparens egna ord.
-- Räknar per (SSYK-grupp, kompetensområde) hur många kompetenser vars namn innehåller något av sökorden.
-- Ren läsfunktion över den publika taxonomicachen, ingen schemaändring.
CREATE OR REPLACE FUNCTION public.taxonomy_group_text_scores(p_pairs JSONB, p_terms TEXT[])
RETURNS TABLE (ssyk4_id TEXT, group_id TEXT, hits INTEGER)
LANGUAGE sql STABLE AS $$
  SELECT p->>'ssyk4Id', p->>'groupId', count(DISTINCT s.id)::int
  FROM jsonb_array_elements(p_pairs) p
  JOIN public.taxonomy_relations r ON r.from_id = p->>'ssyk4Id' AND r.relation = 'related'
  JOIN public.taxonomy_concepts s ON s.id = r.to_id AND s.type = 'skill' AND s.deprecated_in_version IS NULL
  JOIN public.taxonomy_relations rb ON rb.from_id = s.id AND rb.relation = 'broader' AND rb.to_id = p->>'groupId'
  WHERE EXISTS (
    SELECT 1 FROM unnest(p_terms[1:30]) t
    WHERE length(t) >= 5 AND s.label ILIKE '%' || t || '%'
  )
  GROUP BY 1, 2;
$$;

GRANT EXECUTE ON FUNCTION public.taxonomy_group_text_scores(JSONB, TEXT[]) TO anon, authenticated;
