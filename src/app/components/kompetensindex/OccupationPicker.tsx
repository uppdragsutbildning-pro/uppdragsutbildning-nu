import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  fetchOccupationFields,
  searchOccupationNames,
  type OccupationField,
  type OccupationName,
} from '../../../lib/jobtechTaxonomy';

export const MAX_FIELDS = 3;

interface OccupationPickerProps {
  fields: OccupationField[];
  roles: OccupationName[];
  onChange: (fields: OccupationField[], roles: OccupationName[]) => void;
}

// LI3 steg 1: välj upp till tre yrkesområden som chips. Steg 2: sök yrkesroller per valt område.
// Varje val är ett JobTech concept-id. Tas ett område bort försvinner dess roller också.
export function OccupationPicker({ fields, roles, onChange }: OccupationPickerProps) {
  const [allFields, setAllFields] = useState<OccupationField[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    fetchOccupationFields().then(setAllFields).catch(() => setLoadFailed(true));
  }, []);

  const selectedIds = new Set(fields.map((f) => f.id));
  const full = fields.length >= MAX_FIELDS;

  const toggleField = (f: OccupationField) => {
    if (selectedIds.has(f.id)) {
      onChange(fields.filter((x) => x.id !== f.id), roles.filter((r) => r.fieldId !== f.id));
    } else if (!full) {
      onChange([...fields, f], roles);
    }
  };

  const addRole = (fieldId: string, occ: OccupationName) => {
    if (roles.some((r) => r.id === occ.id)) return;
    onChange(fields, [...roles, { ...occ, fieldId }]);
  };
  const removeRole = (id: string) => onChange(fields, roles.filter((r) => r.id !== id));

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <p className="text-sm font-medium text-slate-700">1. Välj yrkesområden</p>
          <p className="text-sm text-slate-500" aria-live="polite">{fields.length} av {MAX_FIELDS} valda</p>
        </div>
        {loadFailed && <p className="text-sm text-red-600">Yrkesområdena kunde inte hämtas. Ladda om sidan och försök igen.</p>}
        <div className="flex flex-wrap gap-2">
          {allFields.map((f) => {
            const on = selectedIds.has(f.id);
            const disabled = !on && full;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => toggleField(f)}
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
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {fields.length > 0 && (
        <div className="space-y-4">
          <p className="text-sm font-medium text-slate-700">2. Välj yrkesroller i varje område (minst en per område)</p>
          {fields.map((f) => (
            <FieldRoles
              key={f.id}
              field={f}
              roles={roles.filter((r) => r.fieldId === f.id)}
              allRoles={roles}
              onAdd={(occ) => addRole(f.id, occ)}
              onRemove={removeRole}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function FieldRoles({
  field, roles, allRoles, onAdd, onRemove,
}: {
  field: OccupationField;
  roles: OccupationName[];
  allRoles: OccupationName[];
  onAdd: (occ: OccupationName) => void;
  onRemove: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<OccupationName[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!query.trim()) { setSuggestions([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchOccupationNames(field.id, query)
        .then((results) => {
          if (cancelled) return;
          const taken = new Set(allRoles.map((s) => s.id));
          setSuggestions(results.filter((r) => !taken.has(r.id)));
        })
        .catch(() => { if (!cancelled) setSuggestions([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [field.id, query, allRoles]);

  const pick = (occ: OccupationName) => {
    onAdd(occ);
    setQuery('');
    setSuggestions([]);
    setOpen(false);
  };

  return (
    <div className="border border-slate-200 rounded-xl p-4 bg-white">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <p className="text-sm font-semibold text-slate-900">{field.label}</p>
        <p className="text-xs text-slate-500">{roles.length === 0 ? 'Välj minst en roll' : `${roles.length} valda`}</p>
      </div>

      <div ref={boxRef} className="relative">
        <input
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { if (query) setOpen(true); }}
          placeholder='Sök yrkesroll, t.ex. "chef" eller "sjuksköterska"'
          aria-label={`Sök yrkesroll inom ${field.label}`}
          className="w-full min-h-[44px] border border-slate-300 rounded-lg px-4 py-3 text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
          autoComplete="off"
        />
        {open && suggestions.length > 0 && (
          <ul className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {suggestions.map((occ) => (
              <li key={occ.id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(occ)}
                  className="w-full min-h-[44px] text-left px-4 py-2.5 hover:bg-blue-50 text-sm text-slate-700"
                >
                  {occ.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        {open && !searching && query.trim().length > 0 && suggestions.length === 0 && (
          <p className="mt-1 text-xs text-slate-500">Inga träffar i det här området.</p>
        )}
      </div>

      {roles.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {roles.map((occ) => (
            <span
              key={occ.id}
              className="inline-flex items-center gap-1 pl-3 pr-1 min-h-[44px] bg-blue-100 border border-blue-600 text-blue-700 rounded-full text-sm"
            >
              {occ.label}
              <button
                type="button"
                onClick={() => onRemove(occ.id)}
                className="inline-flex items-center justify-center w-11 h-11 -my-1 hover:text-blue-900"
                aria-label={`Ta bort ${occ.label}`}
              >
                <X className="w-4 h-4" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
