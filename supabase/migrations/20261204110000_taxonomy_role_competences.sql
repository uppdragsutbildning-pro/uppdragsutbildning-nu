-- LI3 steg 3: kompetensgrupper per yrkesroll, ur den cachade JobTech-taxonomin.
-- Kedjan i cachen: yrkesroll (ssyk-level-4) --related--> kompetens (skill) --broader--> kompetensgrupp (skill-headline).
-- Bara läsfunktioner, inga schemaändringar. Kurstaggar ligger kvar i trainings.ssyk_skills (jsonb).

-- Kompetensgrupper kopplade till valda SSYK-grupper, med antal kompetenser per grupp.
CREATE OR REPLACE FUNCTION public.taxonomy_role_competence_groups(p_ssyk4_ids TEXT[])
RETURNS TABLE (ssyk4_id TEXT, group_id TEXT, group_label TEXT, skill_count INTEGER)
LANGUAGE sql STABLE AS $$
  SELECT r.from_id, h.id, h.label, count(DISTINCT s.id)::int
  FROM public.taxonomy_relations r
  JOIN public.taxonomy_concepts s ON s.id = r.to_id AND s.type = 'skill' AND s.deprecated_in_version IS NULL
  JOIN public.taxonomy_relations rb ON rb.from_id = s.id AND rb.relation = 'broader'
  JOIN public.taxonomy_concepts h ON h.id = rb.to_id AND h.type = 'skill-headline' AND h.deprecated_in_version IS NULL
  WHERE r.relation = 'related' AND r.from_id = ANY (p_ssyk4_ids)
  GROUP BY r.from_id, h.id, h.label
  ORDER BY r.from_id, count(DISTINCT s.id) DESC, h.label;
$$;

-- Kompetenser i en grupp för en yrkesroll (valfri fördjupning).
CREATE OR REPLACE FUNCTION public.taxonomy_group_skills(p_ssyk4_id TEXT, p_group_id TEXT)
RETURNS TABLE (id TEXT, label TEXT)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT s.id, s.label
  FROM public.taxonomy_relations r
  JOIN public.taxonomy_concepts s ON s.id = r.to_id AND s.type = 'skill' AND s.deprecated_in_version IS NULL
  JOIN public.taxonomy_relations rb ON rb.from_id = s.id AND rb.relation = 'broader' AND rb.to_id = p_group_id
  WHERE r.relation = 'related' AND r.from_id = p_ssyk4_id
  ORDER BY s.label;
$$;

-- Alla kompetens-id:n som en kompetensgrupp täcker för en yrkesroll. Används vid kursmatchning i rapporten.
CREATE OR REPLACE FUNCTION public.taxonomy_group_skill_ids(p_pairs JSONB)
RETURNS TABLE (ssyk4_id TEXT, group_id TEXT, skill_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT p->>'ssyk4Id', p->>'groupId', s.id
  FROM jsonb_array_elements(p_pairs) p
  JOIN public.taxonomy_relations r ON r.from_id = p->>'ssyk4Id' AND r.relation = 'related'
  JOIN public.taxonomy_concepts s ON s.id = r.to_id AND s.type = 'skill'
  JOIN public.taxonomy_relations rb ON rb.from_id = s.id AND rb.relation = 'broader' AND rb.to_id = p->>'groupId';
$$;

GRANT EXECUTE ON FUNCTION public.taxonomy_role_competence_groups(TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_group_skills(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxonomy_group_skill_ids(JSONB) TO anon, authenticated;
