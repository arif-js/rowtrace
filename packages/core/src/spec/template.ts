/** Matches {{ column }} placeholders. Column names may contain anything but braces. */
const PLACEHOLDER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function extractPlaceholders(template: string): string[] {
  const seen = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER_RE)) seen.add(m[1]!);
  return [...seen];
}

export function formatTemplateValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object')
    return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  return String(value);
}

export function renderTemplate(template: string, row: Record<string, unknown>): string {
  return template.replace(PLACEHOLDER_RE, (_m, name: string) => formatTemplateValue(row[name]));
}

/** Placeholders that do not match any available column. */
export function unknownPlaceholders(template: string, columns: string[]): string[] {
  const set = new Set(columns);
  return extractPlaceholders(template).filter((p) => !set.has(p));
}
