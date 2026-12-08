import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { fetchGroupSuggestions, type GroupSuggestion } from '../../../lib/competenceSuggestions';
import { useMarketplace } from '../../../lib/marketplaceContext';
import { GENERIC, loadCoursesForReport, type ReportCourse } from '../../../lib/reportCourseMatching';
import {
  fetchGroupInsights,
  insightKey,
  type GroupInsight,
  fetchGroupSkills,
  fetchHeadlineSkills,
  searchCompetences,
  MAX_TOTAL_NEEDS_PER_ROLE,
  type CompetenceHit,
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
// Samma roller och text ger samma förslag: cachen sparar ett AI-anrop när man går fram och tillbaka.
const suggestionCache = new Map<string, GroupSuggestion[]>();
const MAX_SHOWN = 6;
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
  const [retry, setRetry] = useState(0);
  // Förslagen hämtas automatiskt när steget visas. Nya roller eller ny text gör gamla förslag inaktuella.
  useEffect(() => {
    setFeedback(null);
    if (roles.length === 0 || freetext.trim().length < 15) { setSuggestions([]); setSuggestState('idle'); return; }
    const key = `${roleKey}|${freetext}`;
    const hit = suggestionCache.get(key);
    if (hit) { setSuggestions(hit); setSuggestState('done'); onSuggested?.(hit.map((x) => ({ roleId: x.roleId, groupId: x.groupId }))); return; }
    let active = true;
    setSuggestions([]);
    setSuggestState('loading');
    fetchGroupSuggestions(roles, freetext)
      .then((s) => {
        if (!active) return;
        suggestionCache.set(key, s);
        setSuggestions(s); setSuggestState('done');
        onSuggested?.(s.map((x) => ({ roleId: x.roleId, groupId: x.groupId })));
      })
      .catch(() => { if (active) setSuggestState('failed'); });
    return () => { active = false; };
    // onSuggested ändras vid varje rendering i föräldern och ska inte starta om hämtningen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleKey, freetext, retry]);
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
      <p className="text-sm text-slate-600">
        Vilka områden behöver stärkas? Högst {MAX_NEEDS_PER_ROLE} av rollens områden, och högst {MAX_TOTAL_NEEDS_PER_ROLE} med egna. Du kan hoppa över steget, då utgår rapporten från rollernas kompetenser.
      </p>
      {!loaded && <p className="text-sm text-slate-500" aria-live="polite">Hämtar kompetensområden …</p>}
      {loaded && freetext.trim().length >= 15 && (
        <div className="rounded-lg bg-blue-50 p-4 text-sm text-slate-700" aria-live="polite">
          {suggestState === 'loading' && (
            <span className="flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" aria-hidden="true" />
              Tar fram förslag utifrån det du skrev tidigare …
            </span>
          )}
          {suggestState === 'failed' && (
            <span className="flex flex-wrap items-center gap-3">
              <span>Vi kunde inte hämta förslag just nu. Välj själv nedan.</span>
              <button type="button" onClick={() => setRetry((n) => n + 1)}
                className="min-h-[44px] px-4 rounded-full border border-blue-600 text-blue-700 font-medium hover:bg-blue-100">
                Försök igen
              </button>
            </span>
          )}
          {suggestState === 'done' && suggestions.length === 0 && 'Det du skrev pekade inte tydligt på något område. Välj själv nedan.'}
          {suggestState === 'done' && suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <span>Vi har markerat områden som passar. <strong>Klicka på dem som stämmer.</strong> Inget är valt åt dig. Förslagen tas fram av en AI-tjänst utifrån det du skrev tidigare.</span>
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
  const proposalNeeds = needs.filter((n) => !n.custom);
  const customNeeds = needs.filter((n) => n.custom);
  const totalFull = needs.length >= MAX_TOTAL_NEEDS_PER_ROLE;
  // För rollens egna områden gäller både taket på tre och totaltaket på fem (inklusive egna).
  const full = proposalNeeds.length >= MAX_NEEDS_PER_ROLE || totalFull;
  const byGroup = new Map(proposalNeeds.map((n) => [n.groupId, n]));
  const [deepen, setDeepen] = useState<string | null>(null);
  const [skills, setSkills] = useState<GroupSkill[]>([]);
  const [loadingSkills, setLoadingSkills] = useState(false);

  const [showAll, setShowAll] = useState(false);
  const scored = groups.map((g, i) => ({ g, i, s: suggested.has(g.id), h: hits(g.id), c: courseCount?.(g.id) ?? 0, broad: BROAD.test(g.label) }));
  scored.sort((a, b) => (Number(b.s) - Number(a.s)) || (b.h - a.h) || (b.c - a.c) || (Number(a.broad) - Number(b.broad)) || (a.i - b.i));
  const isRec = (x: (typeof scored)[number]) => x.s || (!x.broad && (x.h > 0 || x.c > 0));
  const hasRec = scored.some(isRec);
  // Valda områden visas alltid, även om de annars ligger i den hopfällda listan.
  const wanted = scored.filter((x) => hasRec ? isRec(x) : !x.broad).slice(0, MAX_SHOWN);
  // Få träffar: fyll upp till fyra synliga områden så att valet inte ser avskalat ut.
  for (const x of scored) { if (wanted.length >= 4) break; if (!x.broad && !wanted.includes(x)) wanted.push(x); }
  const primary = scored.filter((x) => byGroup.has(x.g.id) || wanted.includes(x));
  const rest = scored.filter((x) => !primary.includes(x));

  const toggle = (g: CompetenceGroup) => {
    if (byGroup.has(g.id)) {
      onChange(needs.filter((n) => n.groupId !== g.id));
      if (deepen === g.id) setDeepen(null);
    } else if (!full) {
      onChange([...needs, { roleId: role.id, ssyk4Id: role.ssyk4Id!, groupId: g.id, groupLabel: g.label }]);
    }
  };

  const addCustom = (n: { groupId: string; groupLabel: string; skills?: GroupSkill[] }) => {
    if (totalFull || needs.some((x) => x.groupId === n.groupId)) return;
    onChange([...needs, { roleId: role.id, ssyk4Id: role.ssyk4Id!, custom: true, ...n }]);
  };
  const addFromHit = (h: CompetenceHit) => {
    if (h.kind === 'group') {
      const own = groups.find((g) => g.id === h.id);
      if (own) { if (!byGroup.has(own.id)) toggle(own); return; } // finns redan bland rollens områden
      addCustom({ groupId: h.id, groupLabel: h.label });
    } else {
      // En enskild kompetens blir ett eget område med kompetensens namn.
      addCustom({ groupId: `egen:skill:${h.id}`, groupLabel: h.label, skills: [{ id: h.id, label: h.label }] });
    }
  };
  const addFromText = (text: string) => {
    const label = text.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (label.length < 2) return;
    addCustom({ groupId: `egen:${label.toLowerCase().replace(/[^a-z0-9åäö]+/g, '-').replace(/^-|-$/g, '') || 'omrade'}`, groupLabel: label });
  };
  const removeCustom = (groupId: string) => onChange(needs.filter((n) => n.groupId !== groupId));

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
        role="checkbox"
        aria-checked={on}
        onClick={() => toggle(g)}
        disabled={disabled}
        className={`flex items-start gap-3 w-full min-h-[44px] rounded-lg border px-4 py-3 text-left text-sm transition-colors ${
          on
            ? 'bg-blue-100 border-blue-600 text-blue-800'
            : disabled
              ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
              : x.s
                ? 'bg-blue-50 border-blue-300 text-slate-800 hover:border-blue-500'
                : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400 hover:bg-blue-50'
        }`}
      >
        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden="true">
          {on && <Check className="w-3.5 h-3.5" />}
        </span>
        <span>
          <span className="block font-medium">
            {g.label}
            {x.s && <span className="ml-2 text-xs font-semibold text-blue-700">Föreslagen</span>}
          </span>
          {x.s && <span className="block text-xs text-slate-600 font-normal mt-0.5">{suggested.get(g.id)}</span>}
          {courseCount && (
            <span className="block text-xs text-slate-500 font-normal mt-0.5">{x.c > 0 ? `${x.c} ${x.c === 1 ? 'kurs' : 'kurser'}` : 'ingen kurs än'}</span>
          )}
        </span>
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
        <span className="text-xs text-slate-500 shrink-0">{needs.length} av {MAX_TOTAL_NEEDS_PER_ROLE} valda</span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-3">
          {hasRec && <p className="text-xs text-slate-500">Områden som passar dina svar eller har kurser står först.</p>}
          {full && <p className="text-xs text-slate-500">
            {totalFull ? `Du har valt max ${MAX_TOTAL_NEEDS_PER_ROLE} områden.` : `Du har valt max ${MAX_NEEDS_PER_ROLE} av rollens områden.`} Ta bort ett för att välja ett annat.
          </p>}
          <div className="grid gap-2">
            {primary.map((x) => <Chip key={x.g.id} x={x} />)}
          </div>
          {rest.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}
                className="min-h-[44px] text-sm text-blue-700 font-medium">
                {showAll ? 'Dölj övriga områden' : `Visa alla områden (${rest.length} till)`}
              </button>
              {showAll && <div className="grid gap-2 mt-1">{rest.map((x) => <Chip key={x.g.id} x={x} />)}</div>}
            </div>
          )}

          {customNeeds.length > 0 && (
            <div className="grid gap-2">
              {customNeeds.map((n) => (
                <button
                  key={n.groupId}
                  type="button"
                  role="checkbox"
                  aria-checked
                  onClick={() => removeCustom(n.groupId)}
                  className="flex items-start gap-3 w-full min-h-[44px] rounded-lg border border-blue-600 bg-blue-100 px-4 py-3 text-left text-sm text-blue-800"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border bg-blue-600 border-blue-600 text-white" aria-hidden="true">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-medium">{n.groupLabel}<span className="ml-2 text-xs font-semibold text-blue-700">Eget område</span></span>
                </button>
              ))}
            </div>
          )}

          <AddOwn disabled={totalFull} onHit={addFromHit} onText={addFromText} />

          {needs.length > 0 && (
            <div className="border-t border-slate-100 pt-2">
              <p className="text-xs text-slate-500 mb-1">Förfina (valfritt): välj specifika kompetenser i ett område. Annars gäller hela området (för egna områden utan val: bara namnet).</p>
              {needs.map((n) => {
                const g = groups.find((x) => x.id === n.groupId);
                if (!g) return n.custom ? <CustomRefine key={n.groupId} need={n} onToggleSkill={(sk) => toggleSkill(n.groupId, sk)} /> : null;
                return (
                  <div key={n.groupId}>
                    <button
                      type="button"
                      onClick={() => openDeepen(g)}
                      aria-expanded={deepen === g.id}
                      className="min-h-[44px] text-sm text-blue-700 underline underline-offset-2 text-left"
                    >
                      {deepen === g.id ? 'Dölj' : 'Förfina'} {g.label.toLowerCase()}
                      {n.skills ? ` (${n.skills.length} valda)` : ''}
                    </button>
                    {deepen === g.id && (
                      <div className="mt-1 mb-2 rounded-lg bg-slate-50 p-3">
                        {loadingSkills && <p className="text-xs text-slate-500">Hämtar …</p>}
                        <div className="flex flex-wrap gap-2">
                          {skills.map((sk) => {
                            const on = n.skills?.some((x) => x.id === sk.id) ?? false;
                            return (
                              <button
                                key={sk.id}
                                type="button"
                                onClick={() => toggleSkill(n.groupId, sk)}
                                aria-pressed={on}
                                className={`min-h-[44px] px-3 py-2 rounded-full text-sm border text-left ${
                                  on ? 'bg-blue-100 border-blue-600 text-blue-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'
                                }`}
                              >
                                {sk.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => { onChange([]); setDeepen(null); }}
            className="min-h-[44px] px-4 text-sm text-slate-600 underline underline-offset-2"
          >
            Hoppa över – använd rollens standardkompetenser
          </button>
        </div>
      )}
    </div>
  );
}

// "Saknas något?": sök bland alla kompetensgrupper och kompetenser, eller lägg till ett eget område med egna ord.
function AddOwn({ disabled, onHit, onText }: { disabled: boolean; onHit: (h: CompetenceHit) => void; onText: (t: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CompetenceHit[]>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    let cancelled = false;
    const timer = setTimeout(() => { searchCompetences(query).then((r) => { if (!cancelled) setResults(r); }); }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const done = () => { setQuery(''); setResults([]); setOpen(false); };
  const text = query.trim();
  return (
    <div ref={boxRef} className="relative border-t border-slate-100 pt-3">
      <p className="text-sm font-medium text-slate-700 mb-2">Saknas något? Lägg till eget område eller kompetens</p>
      <input
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => { if (query) setOpen(true); }}
        disabled={disabled}
        placeholder={disabled ? 'Du har valt max antal områden' : 'T.ex. ”AI”, ”dataanalys” eller ”generativ AI”'}
        aria-label="Lägg till eget område eller kompetens"
        className="w-full min-h-[44px] border border-slate-300 rounded-lg px-4 py-3 text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
        autoComplete="off"
      />
      {open && text.length >= 2 && !disabled && (
        <ul className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-72 overflow-y-auto">
          {results.map((h) => (
            <li key={`${h.kind}:${h.id}`}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onHit(h); done(); }}
                className="w-full min-h-[44px] text-left px-4 py-2.5 hover:bg-blue-50 text-sm text-slate-700">
                {h.label}
                <span className="ml-2 text-xs text-slate-500">{h.kind === 'group' ? 'Område' : `Kompetens${h.groupLabel && !BROAD.test(h.groupLabel) ? ` · ${h.groupLabel}` : ''}`}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onText(text); done(); }}
              className="w-full min-h-[44px] text-left px-4 py-2.5 hover:bg-blue-50 text-sm font-medium text-blue-700 border-t border-slate-100">
              Lägg till ”{text}” som eget område
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

// Förfina ett eget område: valda kompetenser, kompetenserna i gruppen (om området är en taxonomigrupp) och sök i hela taxonomin.
function CustomRefine({ need, onToggleSkill }: { need: CompetenceNeed; onToggleSkill: (s: GroupSkill) => void }) {
  const [open, setOpen] = useState(false);
  const [groupSkills, setGroupSkills] = useState<GroupSkill[]>([]);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<GroupSkill[]>([]);
  const isTaxonomyGroup = !need.groupId.startsWith('egen:');

  useEffect(() => {
    if (!open || !isTaxonomyGroup) return;
    let active = true;
    fetchHeadlineSkills(need.groupId).then((r) => { if (active) setGroupSkills(r); });
    return () => { active = false; };
  }, [open, need.groupId, isTaxonomyGroup]);

  useEffect(() => {
    if (query.trim().length < 2) { setFound([]); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      searchCompetences(query).then((r) => { if (!cancelled) setFound(r.filter((h) => h.kind === 'skill').map((h) => ({ id: h.id, label: h.label }))); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const chosen = need.skills ?? [];
  const isOn = (id: string) => chosen.some((x) => x.id === id);
  const Pill = ({ sk }: { sk: GroupSkill }) => (
    <button type="button" onClick={() => onToggleSkill(sk)} aria-pressed={isOn(sk.id)}
      className={`min-h-[44px] px-3 py-2 rounded-full text-sm border text-left ${isOn(sk.id) ? 'bg-blue-100 border-blue-600 text-blue-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'}`}>
      {sk.label}
    </button>
  );
  const shownFound = found.filter((f) => !isOn(f.id) && !groupSkills.some((g) => g.id === f.id));
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="min-h-[44px] text-sm text-blue-700 underline underline-offset-2 text-left">
        {open ? 'Dölj' : 'Förfina'} {need.groupLabel} (eget område){chosen.length > 0 ? ` (${chosen.length} valda)` : ''}
      </button>
      {open && (
        <div className="mt-1 mb-2 rounded-lg bg-slate-50 p-3 space-y-3">
          {chosen.length > 0 && <div className="flex flex-wrap gap-2">{chosen.map((sk) => <Pill key={sk.id} sk={sk} />)}</div>}
          {groupSkills.filter((g) => !isOn(g.id)).length > 0 && (
            <div className="flex flex-wrap gap-2">{groupSkills.filter((g) => !isOn(g.id)).map((sk) => <Pill key={sk.id} sk={sk} />)}</div>
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sök kompetens att lägga till"
            aria-label={`Sök kompetens för ${need.groupLabel}`}
            className="w-full min-h-[44px] border border-slate-300 rounded-lg px-4 py-3 text-base sm:text-sm bg-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
            autoComplete="off"
          />
          {shownFound.length > 0 && <div className="flex flex-wrap gap-2">{shownFound.map((sk) => <Pill key={sk.id} sk={sk} />)}</div>}
          {!isTaxonomyGroup && chosen.length === 0 && (
            <p className="text-xs text-slate-500">Väljer du inga kompetenser gäller bara områdets namn. Då kan vi inte koppla kurser automatiskt.</p>
          )}
        </div>
      )}
    </div>
  );
}
