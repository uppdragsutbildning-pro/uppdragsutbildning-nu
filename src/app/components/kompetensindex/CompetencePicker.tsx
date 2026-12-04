import { useEffect, useMemo, useState } from 'react';
import {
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
}

// LI3 steg 3 (valfritt): välj upp till tre kompetensområden per yrkesroll. Områdena är JobTech-kompetensgrupper som
// hör till rollens SSYK-grupp. Man kan fördjupa ett område till enskilda kompetenser, eller hoppa över rollen.
export function CompetencePicker({ roles, needs, onChange }: CompetencePickerProps) {
  const [groups, setGroups] = useState<Record<string, CompetenceGroup[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [openRole, setOpenRole] = useState<string | null>(null);

  const ssykIds = useMemo(() => [...new Set(roles.map((r) => r.ssyk4Id).filter((x): x is string => !!x))], [roles]);
  const key = ssykIds.join(',');

  useEffect(() => {
    let active = true;
    setLoaded(false);
    fetchRoleCompetenceGroups(ssykIds).then((g) => { if (active) { setGroups(g); setLoaded(true); } });
    return () => { active = false; };
  }, [key]);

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
      {usable.map((role) => (
        <RoleNeeds
          key={role.id}
          role={role}
          groups={groups[role.ssyk4Id!]}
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
  role, groups, needs, expanded, onToggle, onChange,
}: {
  role: OccupationName;
  groups: CompetenceGroup[];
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
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => {
              const on = byGroup.has(g.id);
              const disabled = !on && full;
              return (
                <button
                  key={g.id}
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
                </button>
              );
            })}
          </div>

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
