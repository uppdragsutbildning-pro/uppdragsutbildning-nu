import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { fetchRoleSuggestions, type RoleSuggestion, type RoleSuggestionResult } from '../../../lib/competenceSuggestions';
import {
  fetchOccupationFields,
  listOccupationsInField,
  searchOccupationNames,
  type OccupationField,
  type OccupationName,
} from '../../../lib/jobtechTaxonomy';

export const MAX_ROLES = 6;
const MAX_BROWSE_FIELDS = 6;

interface OccupationPickerProps {
  roles: OccupationName[];
  onChange: (roles: OccupationName[]) => void;
  // Köparens egna ord och bransch; med dem tar AI fram rollförslag automatiskt.
  freetext?: string;
  industry?: string;
  // Anropas med id:n på de roller som visades som förslag (för att mäta hur ofta de godtas).
  onSuggested?: (roleIds: string[]) => void;
}

// Samma fritext ger samma förslag: cachen sparar ett AI-anrop när man går fram och tillbaka i enkäten.
const suggestionCache = new Map<string, RoleSuggestionResult>();

// LI3: välj yrkesroller. Först förslag utifrån köparens egna ord (klicka på dem som stämmer), sedan sök bland alla
// roller, och som reserv bläddring per yrkesområde. Varje roll bär med sig sitt område, så inget område behöver väljas först.
export function OccupationPicker({ roles, onChange, freetext = '', industry = '', onSuggested }: OccupationPickerProps) {
  const [allFields, setAllFields] = useState<OccupationField[]>([]);
  const [suggested, setSuggested] = useState<RoleSuggestion[]>([]);
  const [suggestedFields, setSuggestedFields] = useState<OccupationField[]>([]);
  const [sState, setSState] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle');
  const [retry, setRetry] = useState(0);
  const canSuggest = freetext.trim().length >= 15;

  useEffect(() => {
    fetchOccupationFields().then(setAllFields).catch(() => setAllFields([]));
  }, []);

  // Förslagen hämtas automatiskt när det finns fritext att utgå från.
  useEffect(() => {
    if (!canSuggest) { setSState('idle'); setSuggested([]); setSuggestedFields([]); return; }
    const key = `${industry}|${freetext}`;
    const hit = suggestionCache.get(key);
    if (hit) {
      setSuggested(hit.roles); setSuggestedFields(hit.fields); setSState('done');
      onSuggested?.(hit.roles.map((x) => x.id));
      return;
    }
    let active = true;
    setSState('loading');
    fetchRoleSuggestions(freetext, industry)
      .then((r) => {
        if (!active) return;
        suggestionCache.set(key, r);
        setSuggested(r.roles); setSuggestedFields(r.fields); setSState('done');
        onSuggested?.(r.roles.map((x) => x.id));
      })
      .catch(() => { if (active) setSState('failed'); });
    return () => { active = false; };
    // onSuggested ändras vid varje rendering i föräldern och ska inte starta om hämtningen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freetext, industry, canSuggest, retry]);

  const fieldLabel = useMemo(() => new Map(allFields.map((f) => [f.id, f.label])), [allFields]);
  const selectedIds = new Set(roles.map((r) => r.id));
  const full = roles.length >= MAX_ROLES;

  const add = (occ: OccupationName) => {
    if (selectedIds.has(occ.id) || full) return;
    onChange([...roles, occ]);
  };
  const remove = (id: string) => onChange(roles.filter((r) => r.id !== id));
  const toggle = (occ: OccupationName) => (selectedIds.has(occ.id) ? remove(occ.id) : add(occ));
  const toName = (x: RoleSuggestion): OccupationName => ({ id: x.id, label: x.label, ssyk4Id: x.ssyk4Id, ssyk4Label: x.ssyk4Label, fieldId: x.fieldId });

  const addAllSuggested = () => {
    const next = [...roles];
    for (const x of suggested) {
      if (next.length >= MAX_ROLES) break;
      if (!next.some((r) => r.id === x.id)) next.push(toName(x));
    }
    onChange(next);
  };
  const allAdded = suggested.length > 0 && suggested.every((x) => selectedIds.has(x.id));

  return (
    <div className="space-y-6">
      {canSuggest && (
        <div aria-live="polite">
          {sState === 'loading' && (
            <div className="rounded-lg bg-blue-50 p-4 text-sm text-slate-700 flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" aria-hidden="true" />
              Letar efter roller som passar det du skrev tidigare …
            </div>
          )}
          {sState === 'failed' && (
            <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 flex flex-wrap items-center gap-3">
              <span>Vi kunde inte hämta rollförslag just nu. Sök själv nedan.</span>
              <button type="button" onClick={() => setRetry((n) => n + 1)}
                className="min-h-[44px] px-4 rounded-full border border-blue-600 text-blue-700 font-medium hover:bg-blue-100">
                Försök igen
              </button>
            </div>
          )}
          {sState === 'done' && suggested.length === 0 && (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Det du skrev pekade inte tydligt på någon roll. Sök själv nedan.</p>
          )}
          {sState === 'done' && suggested.length > 0 && (
            <div className="rounded-xl bg-blue-50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Vi tror att de här rollerna passar</p>
                  <p className="text-sm text-slate-600 mt-0.5">Klicka på dem som stämmer. Inget är valt åt dig. Förslagen tas fram av en AI-tjänst utifrån det du skrev tidigare.</p>
                </div>
                {!allAdded && !full && (
                  <button type="button" onClick={addAllSuggested}
                    className="min-h-[44px] px-4 rounded-full border border-blue-600 text-blue-700 bg-white font-medium hover:bg-blue-100 shrink-0">
                    Lägg till alla
                  </button>
                )}
              </div>
              <div className="grid gap-2 mt-3">
                {suggested.map((x) => {
                  const on = selectedIds.has(x.id);
                  const disabled = !on && full;
                  return (
                    <button
                      key={x.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={disabled}
                      onClick={() => toggle(toName(x))}
                      className={`flex items-start gap-3 text-left min-h-[44px] rounded-lg border px-4 py-3 transition-colors ${
                        on ? 'bg-blue-100 border-blue-600' : disabled ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed' : 'bg-white border-slate-200 hover:border-blue-400 hover:bg-blue-50'
                      }`}
                    >
                      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden="true">
                        {on && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span>
                        <span className="block text-sm font-medium text-slate-900">{x.label}
                          {fieldLabel.get(x.fieldId) && <span className="ml-2 text-xs font-normal text-slate-500">{fieldLabel.get(x.fieldId)}</span>}
                        </span>
                        <span className="block text-xs text-slate-600 mt-0.5">{x.reason}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div>
        <p className="text-sm font-medium text-slate-700 mb-2">{canSuggest && sState !== 'failed' ? 'Saknas en roll? Sök bland alla yrkesroller' : 'Sök yrkesroll'}</p>
        <RoleSearch fieldId={null} taken={selectedIds} fieldLabel={fieldLabel} disabled={full} onPick={add} />
      </div>

      <Browse
        allFields={allFields}
        suggestedFields={suggestedFields}
        fieldLabel={fieldLabel}
        selectedIds={selectedIds}
        full={full}
        onToggle={toggle}
        onPick={add}
      />

      <div>
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <p className="text-sm font-medium text-slate-700">Valda roller</p>
          <p className="text-sm text-slate-500" aria-live="polite">{roles.length} av {MAX_ROLES}</p>
        </div>
        {roles.length === 0 ? (
          <p className="text-sm text-slate-500">Välj minst en roll för att gå vidare.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {roles.map((occ) => (
              <span key={occ.id} className="inline-flex items-center gap-1 pl-3 pr-1 min-h-[44px] bg-blue-100 border border-blue-600 text-blue-700 rounded-full text-sm">
                {occ.label}
                <button type="button" onClick={() => remove(occ.id)}
                  className="inline-flex items-center justify-center w-11 h-11 -my-1 hover:text-blue-900" aria-label={`Ta bort ${occ.label}`}>
                  <X className="w-4 h-4" />
                </button>
              </span>
            ))}
          </div>
        )}
        {full && <p className="text-xs text-slate-500 mt-2">Du har valt max {MAX_ROLES} roller. Ta bort en för att lägga till en annan.</p>}
      </div>
    </div>
  );
}

// Bläddra efter yrkesområde: som mest sex förslag (eller alla via sök/"Visa alla"), och rollerna i det öppnade området.
function Browse({
  allFields, suggestedFields, fieldLabel, selectedIds, full, onToggle, onPick,
}: {
  allFields: OccupationField[];
  suggestedFields: OccupationField[];
  fieldLabel: Map<string, string>;
  selectedIds: Set<string>;
  full: boolean;
  onToggle: (occ: OccupationName) => void;
  onPick: (occ: OccupationName) => void;
}) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [fieldQuery, setFieldQuery] = useState('');
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [fieldRoles, setFieldRoles] = useState<OccupationName[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!fieldId) { setFieldRoles([]); return; }
    let active = true;
    setLoading(true);
    listOccupationsInField(fieldId, 30).then((r) => { if (active) setFieldRoles(r); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fieldId]);

  const q = fieldQuery.trim().toLowerCase();
  const top = suggestedFields.filter((f) => fieldLabel.has(f.id) || allFields.length === 0).slice(0, MAX_BROWSE_FIELDS);
  const shown = q
    ? allFields.filter((f) => f.label.toLowerCase().includes(q))
    : showAll || top.length === 0 ? allFields : top;

  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-[44px] text-sm text-blue-700 font-medium">
        {open ? 'Dölj yrkesområden' : 'Eller bläddra efter yrkesområde'}
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          <input
            type="text"
            value={fieldQuery}
            onChange={(e) => setFieldQuery(e.target.value)}
            placeholder="Sök yrkesområde, t.ex. ”vård” eller ”IT”"
            aria-label="Sök yrkesområde"
            className="w-full min-h-[44px] border border-slate-300 rounded-lg px-4 py-3 text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
            autoComplete="off"
          />
          <div className="flex flex-wrap gap-2">
            {shown.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFieldId(fieldId === f.id ? null : f.id)}
                aria-pressed={fieldId === f.id}
                className={`min-h-[44px] px-4 py-2 rounded-full text-sm border text-left transition-colors ${
                  fieldId === f.id ? 'bg-blue-100 border-blue-600 text-blue-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'
                }`}
              >
                {f.label}
              </button>
            ))}
            {q && shown.length === 0 && <p className="text-sm text-slate-500">Inga yrkesområden matchar.</p>}
          </div>
          {!q && !showAll && top.length > 0 && allFields.length > top.length && (
            <button type="button" onClick={() => setShowAll(true)} className="min-h-[44px] text-sm text-blue-700 font-medium">
              Visa alla områden ({allFields.length})
            </button>
          )}
          {fieldId && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <p className="text-sm font-semibold text-slate-900">{fieldLabel.get(fieldId)}</p>
              <RoleSearch fieldId={fieldId} taken={selectedIds} fieldLabel={fieldLabel} disabled={full} onPick={onPick} />
              {loading && <p className="text-xs text-slate-500">Hämtar roller …</p>}
              <div className="flex flex-wrap gap-2">
                {fieldRoles.map((occ) => {
                  const on = selectedIds.has(occ.id);
                  return (
                    <button
                      key={occ.id}
                      type="button"
                      onClick={() => onToggle(occ)}
                      aria-pressed={on}
                      disabled={!on && full}
                      className={`min-h-[44px] px-4 py-2 rounded-full text-sm border text-left transition-colors ${
                        on ? 'bg-blue-100 border-blue-600 text-blue-700' : !on && full ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed' : 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50'
                      }`}
                    >
                      {occ.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">Visar ett urval. Använd sökrutan för fler roller i området.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Sökruta med träfflista. fieldId null söker bland alla yrkesroller.
function RoleSearch({
  fieldId, taken, fieldLabel, disabled, onPick,
}: {
  fieldId: string | null;
  taken: Set<string>;
  fieldLabel: Map<string, string>;
  disabled: boolean;
  onPick: (occ: OccupationName) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<OccupationName[]>([]);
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
    if (!query.trim()) { setResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchOccupationNames(fieldId, query)
        .then((r) => { if (!cancelled) setResults(r.filter((x) => !taken.has(x.id))); })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [fieldId, query, taken]);

  const pick = (occ: OccupationName) => {
    onPick(occ);
    setQuery('');
    setResults([]);
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative">
      <input
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => { if (query) setOpen(true); }}
        disabled={disabled}
        placeholder={disabled ? 'Du har valt max antal roller' : 'Sök yrkesroll, t.ex. ”chef” eller ”sjuksköterska”'}
        aria-label={fieldId ? `Sök yrkesroll inom ${fieldLabel.get(fieldId) ?? 'området'}` : 'Sök yrkesroll'}
        className="w-full min-h-[44px] border border-slate-300 rounded-lg px-4 py-3 text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
          {results.map((occ) => (
            <li key={occ.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(occ)}
                className="w-full min-h-[44px] text-left px-4 py-2.5 hover:bg-blue-50 text-sm text-slate-700"
              >
                {occ.label}
                {!fieldId && occ.fieldId && fieldLabel.get(occ.fieldId) && (
                  <span className="ml-2 text-xs text-slate-500">{fieldLabel.get(occ.fieldId)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && !searching && query.trim().length > 0 && results.length === 0 && (
        <p className="mt-1 text-xs text-slate-500">Inga träffar.</p>
      )}
    </div>
  );
}
