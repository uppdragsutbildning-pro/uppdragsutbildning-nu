import type { OccupationName } from './jobtechTaxonomy';

export interface GroupSuggestion { roleId: string; groupId: string; reason: string }

// Ber AI föreslå kompetensområden ur rollernas stängda listor. Misslyckas det returneras en tom lista:
// förslagen är en hjälp, aldrig ett krav.
export async function fetchGroupSuggestions(roles: OccupationName[], freetext: string): Promise<GroupSuggestion[]> {
  const body = {
    freetext,
    roles: roles.filter((r) => r.ssyk4Id).map((r) => ({ roleId: r.id, ssyk4Id: r.ssyk4Id, label: r.label })),
  };
  const res = await fetch('/api/suggest-competence-groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('Förslag kunde inte hämtas');
  const data = await res.json();
  return Array.isArray(data?.suggestions) ? data.suggestions : [];
}

export interface RoleSuggestion {
  id: string; label: string; ssyk4Id: string; ssyk4Label: string; fieldId: string; reason: string;
}

export interface RoleSuggestionResult { roles: RoleSuggestion[]; fields: { id: string; label: string }[] }

// Föreslår yrkesroller (och de yrkesområden de hör till) utifrån köparens egna ord. Utan fieldIds väljer
// servern områdena själv.
export async function fetchRoleSuggestions(freetext: string, industry = '', fieldIds: string[] = []): Promise<RoleSuggestionResult> {
  const res = await fetch('/api/suggest-roles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fieldIds, freetext, industry: industry.replace(/^\d+\s*[–-]\s*/, '') }),
  });
  if (!res.ok) throw new Error('Förslag kunde inte hämtas');
  const data = await res.json();
  return {
    roles: Array.isArray(data?.roles) ? data.roles : [],
    fields: Array.isArray(data?.fields) ? data.fields : [],
  };
}
