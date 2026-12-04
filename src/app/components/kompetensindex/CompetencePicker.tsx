import { useEffect, useMemo, useState } from 'react';
import { fetchGroupSuggestions, type GroupSuggestion } from '../../../lib/competenceSuggestions';
import { useMarketplace } from '../../../lib/marketplaceContext';
import { GENERIC, loadCoursesForReport, type ReportCourse } from '../../../lib/reportCourseMatching';
import {
  fetchGroupInsights,
  insightKey,
  type GroupInsight,
  fetchGroupSkills,
  fetchRoleCompetenceGroups,
  MAX_NEEDS_PER_ROLE,
  type CompetenceGroup,
  type CompetenceNeed,
  type GroupSkill,
  type OccupationName,
} from '../../../lib/jobtechTaxonomy';

interface CompetencePickerProps {
  roles: OccupationName[];
  needs: CompetenceNeed[];
  onChange: (needs: CompetenceNeed[]) => void;
  // Köparens egna ord (tidigare fritextsvar) som används för att föreslå relevanta områden.
  freetext?: string;
  // För mätning: vilka områden som visades som förslag, och om köparen tyckte att de stämde.
  onSuggested?: (pairs: { roleId: string; groupId: string }[]) => void;
  onFeedback?: (v: 'ja' | 'nej') => void;
}

const STOP = new Set(['inom', 'under', 'behöver', 'verksamhet', 'verksamheten', 'organisationen', 'kommer', 'vilka', 'vilken', 'också', 'några', 'skulle', 'finns', 'arbeta', 'arbetet', 'andra', 'denna', 'dessa', 'måste', 'vill']);
const BROAD = /^(övriga|certifikat|yrkesbevis|allmänna|examen|körkort|språk)/i;

function searchTerms(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-zåäö0-9]+/)) {
    if (raw.length >= 5 && !STOP.has(raw) && !GENERIC.has(raw)) out.add(raw);
  }
  return [...out].slice(0, 30);
}

// LI3 steg 3 (valfritt): välj upp till tre kompetensområden per yrkesroll. Områdena är JobTech-kompetensgrupper som
// hör till rollens SSYK-grupp. Man kan fördjupa ett område till enskilda kompetenser, eller hoppa över rollen.
export function CompetencePicker({ roles, needs, onChange, freetext = '', onSuggested, onFeedback }: CompetencePickerProps) {
  const [groups, setGroups] = useState<Record<string, CompetenceGroup[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [insights, setInsights] = useState<Map<string, GroupInsight>>(new Map());
  const [courses, setCourses] = useState<ReportCourse[]>([]);
  const { marketplace } = useMarketplace();
  const [suggestions, setSuggestions] = useState<GroupSuggestion[]>([]);
  const [feedback, setFeedback] = useState<'ja' | 'nej' | null>(null);
  const [suggestState, setSuggestState] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle');
  const roleKey = roles.map((r) => r.id).join(',');
  // Nya roller eller ny text gör gamla förslag inaktuella.
  useEffect(() => { setSuggestions([]); setSuggestState('idle'); setFeedback(null); }, [roleKey, freetext]);
  const runSuggest = () => {
    setSuggestState('loading');
    fetchGroupSuggestions(roles, freetext)
      .then((s) => { setSuggestions(s); setSuggestState('done'); onSuggested?.(s.map((x) => ({ roleId: x.roleId, groupId: x.groupId }))); })
      .catch(() => setSuggestState('failed'));
  };
  const terms = useMemo(() => searchTerms(freetext), [freetext]);
  const termKey = terms.join(',');

  useEffect(() => {
    let active = true;
    loadCoursesForReport(marketplace).then((c) => { if (active) setCourses(c); }).catch(() => {});
    return () => { active = false; };
  }, [marketplace?.id]);

  const ssykIds = useMemo(() => [...new Set(roles.map((r) => r.ssyk4Id).filter((x): x is string => !!x))], [roles]);
  const key = ssykIds.join(',');

  useEffect(() => {
    let active = true;
    setLoaded(false);
    fetchRoleCompetenceGroups(ssykIds).then((g) => { if (active) { setGroups(g); setLoaded(true); } });
    return () => { active = false; };
  }, [key]);

  useEffect(() => {
    if (!loaded) return;
    const pairs = Object.entries(groups).flatMap(([ssyk4Id, gs]) => gs.map((g) => ({ ssyk4Id, groupId: g.id })));
    let active = true;
    fetchGroupInsights(pairs, terms).then((m) => { if (active) setInsights(m); });
    return () => { active = false; };
  }, [loaded, groups, termKey]);

  // Kurskopplingar visas bara när katalogen har taggade kurser, annars vore "ingen kurs än" vilseledande.
  const anyTagged = useMemo(() => courses.some((c) => (c.ssyk_skills ?? []).some((t) => t.source === 'ssyk')), [courses]);
  const courseCount = (ssyk4Id: string, groupId: string) => {
    const ids = insights.get(insightKey(ssyk4Id, groupId))?.skillIds;
    if (!ids || ids.size === 0) return 0;
    return courses.filter((c) => (c.ssyk_skills ?? []).some((t) => t.source === 'ssyk' && ids.has(t.id))).length;
  };

  if (roles.length === 0) return null;

  const usable = roles.filter((r) => r.ssyk4Id && (groups[r.ssyk4Id]?.length ?? 0) > 0);
  if (loaded && usable.length === 0) {
    return (
      <p className="mt-6 text-sm text-slate-500">
        Kompetensområden kan inte visas för de valda rollerna just nu. Du kan analysera direkt, rapporten utgår då från rollernas kompetenser.
      </p>
    );
  }

  const current = openRole !== null && usable.some((r) => r.id === openRole) ? openRole : (openRole === '' ? '' : usable[0]?.id ?? null);

  return (
    <div className="mt-8 space-y-4">
      <div>
        <p className="text-sm font-medium text-slate-700">3. Välj kompetensområden per roll (valfritt)</p>
        <p className="text-sm text-slate-500 mt-1">
          Vilka områden behöver stärkas? Högst {MAX_NEEDS_PER_ROLE} per roll. Hoppar du över steget utgår rapporten från rollens kompetenser.
        </p>
      </div>
      {!loaded && <p className="text-sm text-slate-500" aria-live="polite">Hämtar kompetensområden …</p>}
      {loaded && freetext.trim().length >= 15 && (
        <div className="rounded-lg bg-blue-50 p-3 text-sm text-slate-700" aria-live="polite">
          {suggestState === 'done' ? (
            suggestions.length > 0
              ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span>Vi har markerat områden som passar dina svar. Inget är valt åt dig, granska och välj själv.</span>
                  {feedback ? <span className="text-slate-500">Tack för svaret.</span> : (
                    <span className="inline-flex items-center gap-2">
                      <span className="font-medium">Stämmer förslagen?</span>
                      {(['ja', 'nej'] as const).map((v) => (
                        <button key={v} type="button" onClick={() => { setFeedback(v); onFeedback?.(v); }}
                          className="min-h-[44px] px-4 rounded-full border border-blue-600 text-blue-700 hover:bg-blue-100">
                          {v === 'ja' ? 'Ja' : 'Nej'}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              )
              : 'Dina svar pekade inte tydligt på något område. Välj själv nedan.'
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span>Vill du ha förslag utifrån vad du skrev tidigare? Dina svar skickas till AI-tjänsten.</span>
              <button type="button" onClick={runSuggest} disabled={suggestState === 'loading'}
                className="min-h-[44px] px-4 rounded-full border border-blue-600 text-blue-700 font-medium hover:bg-blue-100 disabled:opacity-60">
                {suggestState === 'loading' ? 'Hämtar förslag …' : suggestState === 'failed' ? 'Försök igen' : 'Föreslå områden'}
              </button>
              {suggestState === 'failed' && <span className="text-slate-500">Kunde inte hämta förslag just nu.</span>}
            </div>
          )}
        </div>
      )}
      {usable.map((role) => (
        <RoleNeeds
          key={role.id}
          role={role}
          groups={groups[role.ssyk4Id!]}
          suggested={new Map(suggestions.filter((x) => x.roleId === role.id).map((x) => [x.groupId, x.reason]))}
          hits={(g) => insights.get(insightKey(role.ssyk4Id!, g))?.textHits ?? 0}
          courseCount={anyTagged ? (g) => courseCount(role.ssyk4Id!, g) : undefined}
          needs={needs.filter((n) => n.roleId === role.id)}
          expanded={current === role.id}
          onToggle={() => setOpenRole(current === role.id ? '' : role.id)}
          onChange={(roleNeeds) => onChange([...needs.filter((n) => n.roleId !== role.id), ...roleNeeds])}
        />
      ))}
    </div>
  );
}

function RoleNeeds({
  role, groups, suggested, hits, courseCount, needs, expanded, onToggle, onChange,
}: {
  role: OccupationName;
  groups: CompetenceGroup[];
  suggested: Map<string, string>;
  hits: (groupId: string) => number;
  courseCount?: (groupId: string) => number;
  needs: CompetenceNeed[];
  expanded: boolean;
  onToggle: () => void;
  onChange: (needs: CompetenceNeed[]) => void;
}) {
  const full = needs.length >= MAX_NEEDS_PER_ROLE;
  const byGroup = new Map(needs.map((n) => [n.groupId, n]));
  const [deepen, setDeepen] = useState<string | null>(null);
  const [skills, setSkills] = useState<GroupSkill[]>([]);
  const [loadingSkills, setLoadingSkills] = useState(false);

  const [showAll, setShowAll] = useState(false);
  const scored = groups.map((g, i) => ({ g, i, s: suggested.has(g.id), h: hits(g.id), c: courseCount?.(g.id) ?? 0, broad: BROAD.test(g.label) }));
  scored.sort((a, b) => (Number(b.s) - Number(a.s)) || (b.h - a.h) || (b.c - a.c) || (Number(a.broad) - Number(b.broad)) || (a.i - b.i));
  const isRec = (x: (typeof scored)[number]) => x.s || (!x.broad && (x.h > 0 || x.c > 0));
  const hasRec = scored.some(isRec);
  // Valda områden visas alltid, även om de annars ligger i den hopfällda listan.
  const primary = scored.filter((x) => byGroup.has(x.g.id) || (hasRec ? isRec(x) : !x.broad));
  const rest = scored.filter((x) => !primary.includes(x));

  const toggle = (g: CompetenceGroup) => {
    if (byGroup.has(g.id)) {
      onChange(needs.filter((n) => n.groupId !== g.id));
      if (deepen === g.id) setDeepen(null);
    } else if (!full) {
      onChange([...needs, { roleId: role.id, ssyk4Id: role.ssyk4Id!, groupId: g.id, groupLabel: g.label }]);
    }
  };

  const openDeepen = (g: CompetenceGroup) => {
    if (deepen === g.id) { setDeepen(null); return; }
    setDeepen(g.id);
    setSkills([]);
    setLoadingSkills(true);
    fetchGroupSkills(role.ssyk4Id!, g.id).then(setSkills).finally(() => setLoadingSkills(false));
  };

  const toggleSkill = (groupId: string, s: GroupSkill) => {
    onChange(needs.map((n) => {
      if (n.groupId !== groupId) return n;
      const has = n.skills?.some((x) => x.id === s.id);
      const next = has ? (n.skills ?? []).filter((x) => x.id !== s.id) : [...(n.skills ?? []), s];
      return { ...n, skills: next.length > 0 ? next : undefined };
    }));
  };

  const Chip = ({ x }: { x: (typeof scored)[number] }) => {
    const g = x.g;
    const on = byGroup.has(g.id);
    const disabled = !on && full;
    return (
      <button
        type="button"
        onClick={() => toggle(g)}
        disabled={disabled}
        aria-pressed={on}
        className={`min-h-[44px] px-4 py-2 rounded-full text-sm border transition-colors text-left ${
          on
            ? 'bg-blue-100 border-blue-600 text-blue-700'
            : disabled
              ? 'bg-slate-50 border-slate-200 text-slate-300 cursor-not-allowed'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'
        }`}
      >
        {g.label}
        {x.s && <span className="ml-2 text-xs font-semibold text-blue-700">Föreslagen</span>}
        {x.s && <span className="block text-xs text-slate-600 font-normal">{suggested.get(g.id)}</span>}
        {courseCount && (
          <span className="block text-xs text-slate-500">{x.c > 0 ? `${x.c} ${x.c === 1 ? 'kurs' : 'kurser'}` : 'ingen kurs än'}</span>
        )}
      </button>
    );
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full min-h-[44px] flex items-baseline justify-between gap-3 text-left p-4"
      >
        <span className="text-sm font-semibold text-slate-900">{role.label}</span>
        <span className="text-xs text-slate-500 shrink-0">{needs.length} av {MAX_NEEDS_PER_ROLE} valda</span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-3">
          {hasRec && <p className="text-xs text-slate-500">Områden som passar dina svar eller har kurser står först.</p>}
          <div className="flex flex-wrap gap-2">
            {primary.map((x) => <Chip key={x.g.id} x={x} />)}
          </div>
          {rest.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}
                className="min-h-[44px] text-sm text-blue-700 font-medium">
                {showAll ? 'Dölj övriga områden' : `Visa alla områden (${rest.length} till)`}
              </button>
              {showAll && <div className="flex flex-wrap gap-2 mt-1">{rest.map((x) => <Chip key={x.g.id} x={x} />)}</div>}
            </div>
          )}

          {needs.map((n) => {
            const g = groups.find((x) => x.id === n.groupId);
            if (!g) return null;
            return (
              <div key={n.groupId} className="rounded-lg bg-slate-50 p-3">
                <button
                  type="button"
                  onClick={() => openDeepen(g)}
                  className="min-h-[44px] text-sm text-blue-700 font-medium text-left"
                >
                  {deepen === g.id ? 'Dölj kompetenser' : 'Välj specifika kompetenser'} i {g.label.toLowerCase()}
                  {n.skills ? ` (${n.skills.length} valda)` : ''}
                </button>
                {deepen === g.id && (
                  <div className="mt-2">
                    {loadingSkills && <p className="text-xs text-slate-500">Hämtar …</p>}
                    <div className="flex flex-wrap gap-2">
                      {skills.map((s) => {
                        const on = n.skills?.some((x) => x.id === s.id) ?? false;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggleSkill(n.groupId, s)}
                            aria-pressed={on}
                            className={`min-h-[44px] px-3 py-2 rounded-full text-sm border text-left ${
                              on ? 'bg-blue-100 border-blue-600 text-blue-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-slate-500 mt-2">Väljer du inga enskilda kompetenser gäller hela området.</p>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => { onChange([]); setDeepen(null); }}
            className="min-h-[44px] px-4 text-sm text-slate-600 underline underline-offset-2"
          >
            Vet ej – hoppa över
          </button>
        </div>
      )}
    </div>
  );
}
