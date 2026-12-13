export type Reference = { book: string; passage: string };
type Locale = 'en' | 'zh-CN';
export const books: Record<string, Record<Locale, string>>;
export function validReference(value: unknown): value is Reference;
export function parseReferences(line: string, defaultBook: string): Reference[] | null;
export function displayReference(reference: Reference, locale: Locale): string;
