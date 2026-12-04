import type { CourseSkillTag } from './courseSkills';
import { stampConfirmed } from './courseSkills';

export interface ParsedCourseRow {
  _id: string;
  title: string;
  description: string;
  courseCode: string;
  categoryName: string;
  categoryId: string | null;
  format: 'online' | 'onsite' | 'hybrid' | '';
  duration: string;
  credits: number;
  targetAudience: string;
  trainingType: 'custom' | 'scheduled' | 'both' | '';
  learningOutcomes: string[];
  instructorName: string;
  instructorTitle: string;
  instructorBio: string;
  // Kompetenstaggar (SSYK/ESCO) som leverantören bekräftat i förhandsgranskningen.
  skills: CourseSkillTag[];
  _errors: string[];
  _include: boolean;
}

export interface RawCourseInput {
  title?: string;
  description?: string;
  courseCode?: string;
  category?: string;
  format?: string;
  duration?: string;
  credits?: number | string;
  targetAudience?: string;
  trainingType?: string;
  learningOutcomes?: string[] | string;
  instructorName?: string;
  instructorTitle?: string;
  instructorBio?: string;
}

export interface SimpleCategory {
  id: string;
  name: string;
}

// Excel-mallens rubriker (svenska) → normaliserad form
export function fromExcelRow(row: Record<string, unknown>): RawCourseInput {
  const get = (key: string) => (row[key] != null ? String(row[key]) : '');
  return {
    title: get('Titel'),
    description: get('Beskrivning'),
    courseCode: get('Kurskod'),
    category: get('Kategori'),
    format: get('Format'),
    duration: get('Längd'),
    credits: get('Poäng (hp)'),
    targetAudience: get('Målgrupp'),
    trainingType: get('Typ'),
    learningOutcomes: get('Lärandemål')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean),
    instructorName: get('Lärare namn'),
    instructorTitle: get('Lärare titel'),
    instructorBio: get('Lärare bio'),
  };
}

// AI-extraherat JSON (engelska nycklar, satta av prompten i api/extract-course-from-pdf.ts) → normaliserad form
export function fromExtractedCourse(row: Record<string, unknown>): RawCourseInput {
  return {
    title: row.title as string | undefined,
    description: row.description as string | undefined,
    courseCode: row.courseCode as string | undefined,
    category: row.category as string | undefined,
    format: row.format as string | undefined,
    duration: row.duration as string | undefined,
    credits: row.credits as number | string | undefined,
    targetAudience: row.targetAudience as string | undefined,
    trainingType: row.trainingType as string | undefined,
    learningOutcomes: Array.isArray(row.learningOutcomes) ? (row.learningOutcomes as string[]) : [],
    instructorName: row.instructorName as string | undefined,
    instructorTitle: row.instructorTitle as string | undefined,
    instructorBio: row.instructorBio as string | undefined,
  };
}

function normalizeFormat(value?: string): 'online' | 'onsite' | 'hybrid' | '' {
  const v = (value || '').trim().toLowerCase();
  // AI-extraktionen från PDF kan svara på svenska eller med synonymer
  // (t.ex. "distans", "campus") trots att prompten ber om online/onsite/hybrid.
  if (['online', 'distans', 'digital', 'webb', 'på distans', 'distansutbildning'].includes(v)) return 'online';
  if (['onsite', 'på plats', 'campus', 'på campus', 'närstudier', 'klassrum', 'fysisk'].includes(v)) return 'onsite';
  if (['hybrid', 'blended', 'blandad', 'flexibel'].includes(v)) return 'hybrid';
  return '';
}

function normalizeTrainingType(value?: string): 'custom' | 'scheduled' | 'both' | '' {
  const v = (value || '').trim().toLowerCase();
  if (v === 'custom' || v === 'skräddarsydd') return 'custom';
  if (v === 'scheduled' || v === 'schemalagd') return 'scheduled';
  if (v === 'both' || v === 'både') return 'both';
  return '';
}

// Kategori-baserad standardbild för importerade kurser (ingen bilduppladdning
// finns ännu). Samma bilder som redan används för exempelkurserna i varje
// kategori, för visuell konsekvens.
const CATEGORY_DEFAULT_IMAGES: Record<string, string> = {
  'ai & teknik': 'https://images.unsplash.com/photo-1776039325240-02916820bfeb?w=800',
  'ledarskap': 'https://images.unsplash.com/photo-1776039325240-02916820bfeb?w=800',
  'hälsa & vård': 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=800',
  'hållbarhet': 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=800',
  'industri & tillverkning': 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=800',
  'digital transformation': 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800',
  'hr & personal': 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800',
  'offentlig sektor': 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800',
};
const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800';

export function defaultImageForCategory(categoryName: string): string {
  return CATEGORY_DEFAULT_IMAGES[categoryName.trim().toLowerCase()] || FALLBACK_IMAGE;
}

export function resolveCategory(name: string, categories: SimpleCategory[]): string | null {
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return null;
  const match = categories.find((c) => c.name.trim().toLowerCase() === trimmed);
  return match ? match.id : null;
}

export function validateRow(row: Omit<ParsedCourseRow, '_errors' | '_include'>): string[] {
  const errors: string[] = [];
  if (!row.title) errors.push('Titel saknas');
  if (!row.description) errors.push('Beskrivning saknas');
  if (!row.format) errors.push('Ogiltigt format (online/onsite/hybrid)');
  if (!row.trainingType) errors.push('Ogiltig typ (custom/scheduled/both)');
  if (!row.categoryId) errors.push('Kategori kunde inte matchas');
  return errors;
}

let idCounter = 0;

export function buildParsedRow(raw: RawCourseInput, categories: SimpleCategory[]): ParsedCourseRow {
  const categoryName = (raw.category || '').trim();
  const base = {
    _id: `row-${++idCounter}`,
    title: (raw.title || '').trim(),
    description: (raw.description || '').trim(),
    courseCode: (raw.courseCode || '').trim(),
    categoryName,
    categoryId: resolveCategory(categoryName, categories),
    format: normalizeFormat(raw.format),
    duration: (raw.duration || '').trim(),
    credits: Number(raw.credits) || 0,
    targetAudience: (raw.targetAudience || '').trim(),
    trainingType: normalizeTrainingType(raw.trainingType),
    learningOutcomes: Array.isArray(raw.learningOutcomes)
      ? raw.learningOutcomes.map((s) => String(s).trim()).filter(Boolean)
      : [],
    instructorName: (raw.instructorName || '').trim(),
    instructorTitle: (raw.instructorTitle || '').trim(),
    instructorBio: (raw.instructorBio || '').trim(),
    skills: [] as CourseSkillTag[],
  };
  const errors = validateRow(base);
  return { ...base, _errors: errors, _include: errors.length === 0 };
}

export function revalidateRow(row: ParsedCourseRow): ParsedCourseRow {
  const errors = validateRow(row);
  return { ...row, _errors: errors };
}

export function toTrainingInsertPayload(row: ParsedCourseRow, providerId: string, slug: string) {
  return {
    title: row.title,
    slug,
    description: row.description,
    course_code: row.courseCode || null,
    provider_id: providerId,
    category_id: row.categoryId,
    format: row.format,
    duration: row.duration,
    credits: row.credits,
    target_audience: row.targetAudience,
    image_url: defaultImageForCategory(row.categoryName),
    training_type: row.trainingType,
    is_popular: false,
    featured: false,
    learning_outcomes: row.learningOutcomes,
    instructor_name: row.instructorName || null,
    instructor_title: row.instructorTitle || null,
    instructor_bio: row.instructorBio || null,
    ssyk_skills: stampConfirmed(row.skills ?? [], { by: 'provider' }),
    is_active: false,
  };
}
