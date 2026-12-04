import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { fetchUntaggedCourses, type UntaggedCourse } from '../../../lib/courseSkills';
import { ReviewRow } from '../provider/ProviderCourseSkillsReviewPage';

// Adminens genomgång av kurser som saknar kompetenstaggar, över alla leverantörer. CTC Nordic kan tagga å
// leverantörens vägnar (stämplas som tagged_by = admin). Förslagen kommer från AI och inget sparas förrän en
// person har valt taggar och tryckt Spara. Publicerade kurser tas först, eftersom de är de som kan rekommenderas.
export function AdminCourseTaggingPage() {
  const [courses, setCourses] = useState<UntaggedCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState('');
  const [onlyPublished, setOnlyPublished] = useState(false);

  useEffect(() => {
    let active = true;
    fetchUntaggedCourses()
      .then((c) => active && setCourses([...c].sort((a, b) => Number(b.is_active) - Number(a.is_active))))
      .catch((e) => active && setError(e?.message ?? 'Kunde inte hämta kurser'));
    return () => { active = false; };
  }, []);

  const providers = useMemo(
    () => [...new Set((courses ?? []).map((c) => c.provider_name).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b, 'sv')),
    [courses]
  );
  const shown = (courses ?? []).filter((c) => (!provider || c.provider_name === provider) && (!onlyPublished || c.is_active));
  const publishedCount = (courses ?? []).filter((c) => c.is_active).length;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link to="/admin?tab=trainings" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-3">
          <ArrowLeft className="w-4 h-4" />Utbildningar
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Tagga kurser</h1>
        <p className="text-slate-600">
          Kurser utan kompetenser kan inte matchas mot köparnas behov i Strategiskt kompetensindex. Öppna en kurs, välj bland AI-förslagen och spara.
          Taggarna markeras som satta av CTC Nordic.
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && courses === null && <div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" />Hämtar kurser…</div>}

      {courses && courses.length === 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <CheckCircle2 className="w-8 h-8 text-green-600 mx-auto mb-3" />
          <p className="font-semibold text-slate-900">Alla kurser har kompetenser</p>
        </div>
      )}

      {courses && courses.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-500 mr-auto">
              {courses.length} {courses.length === 1 ? 'kurs saknar' : 'kurser saknar'} kompetenser, varav {publishedCount} publicerade
            </p>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Leverantör"
              className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm">
              <option value="">Alla leverantörer</option>
              {providers.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-slate-600 min-h-[40px]">
              <input type="checkbox" checked={onlyPublished} onChange={(e) => setOnlyPublished(e.target.checked)} />
              Bara publicerade
            </label>
          </div>
          <div className="space-y-3">
            {shown.map((c) => (
              <ReviewRow key={c.id} course={c} taggedBy="admin" openPath={`/admin/trainings/${c.id}/edit`}
                onSaved={(id) => setCourses((prev) => (prev ?? []).filter((x) => x.id !== id))} />
            ))}
            {shown.length === 0 && <p className="text-sm text-slate-500">Inga kurser matchar filtret.</p>}
          </div>
        </>
      )}
    </div>
  );
}
