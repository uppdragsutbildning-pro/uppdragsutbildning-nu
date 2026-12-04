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

// Föreslår yrkesroller inom redan valda yrkesområden.
export async function fetchRoleSuggestions(fieldIds: string[], freetext: string): Promise<RoleSuggestion[]> {
  const res = await fetch('/api/suggest-roles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fieldIds, freetext }),
  });
  if (!res.ok) throw new Error('Förslag kunde inte hämtas');
  const data = await res.json();
  return Array.isArray(data?.roles) ? data.roles : [];
}
