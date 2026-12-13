import { books, displayReference, type Reference } from '../functions/scripture.mjs';
import type { Locale } from './plan';

type Dates = { start: string; end: string };
type Title = Record<Locale, string>;
export type Cadence = 'daily' | 'weekly' | 'biweekly';
export type Status = 'draft' | 'published' | 'archived';
export type Cycle = Dates & { id: string; references: Reference[] };
export type ProgramPlan = Dates & { id: string; title: Title; cadence: Cadence; defaultBook: string; cycles: Cycle[] };
export type Program = Dates & { id: string; title: Title; status: Status; revision: number; plans: ProgramPlan[] };

export function preferredSeason(programs: Program[] | undefined, selected: string) {
  return programs?.find((program) => program.id === selected)
    ?? programs?.filter((program) => program.status === 'published').at(-1)
    ?? programs?.at(-1);
}

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function newProgram(): Program {
  return { id: newId(), title: { en: '', 'zh-CN': '' }, start: '', end: '', status: 'draft', revision: 0, plans: [] };
}

export function newPlan(program: Program): ProgramPlan {
  return { id: newId(), title: { en: '', 'zh-CN': '' }, start: program.start, end: program.end, cadence: 'weekly', defaultBook: 'EPH', cycles: [] };
}

export function generateCycles(plan: ProgramPlan): Cycle[] | null {
  const day = 86_400_000;
  const span = { daily: 1, weekly: 7, biweekly: 14 }[plan.cadence] * day;
  const start = Date.parse(plan.start);
  const end = Date.parse(plan.end);
  const count = Math.floor((end - start) / span) + 1;
  if (!Number.isFinite(count) || count < 1 || count > 366) return null;
  if (plan.cycles.slice(count).some((cycle) => cycle.references.length)) return null;
  const format = (date: number) => new Date(date).toISOString().slice(0, 10);
  return Array.from({ length: count }, (_, index) => {
    const previous = plan.cycles[index];
    const first = start + index * span;
    return { id: previous?.id ?? newId(), start: format(first), end: format(Math.min(first + span - day, end)), references: previous?.references ?? [] };
  });
}

export function cycleDates(locale: Locale, start: string, end: string) {
  if (!start || !end || start > end) return '—';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).formatRange(new Date(start), new Date(end));
}

export function referenceLine(references: Reference[], book: string, locale: Locale) {
  return references.map((reference) => reference.book === book ? reference.passage.replace('-', '–') : displayReference(reference, locale)).join('; ');
}

export function bookOptions(locale: Locale) {
  return Object.entries(books).map(([id, title]) => ({ id, title: title[locale] }));
}
