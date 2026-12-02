/** Escapes LIKE wildcards so user input is matched literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Quotes a value for PostgREST's or()/in() syntax (commas, parentheses, quotes are safe). */
export function quoteFilterValue(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&')}"`;
}

/** `col1.ilike."%q%",col2.ilike."%q%"` for use with .or(). */
export function searchFilter(columns: string[], query: string): string {
  const pattern = quoteFilterValue(`%${escapeLike(query)}%`);
  return columns.map((c) => `${c}.ilike.${pattern}`).join(',');
}

/** `(“a”,“b”)` for in-lists inside .or(). */
export function inList(values: string[]): string {
  return `(${values.map(quoteFilterValue).join(',')})`;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

interface PageResult<T> {
  data: T[] | null;
  error: unknown;
}

/** Reads all rows of a query page by page (Supabase caps responses at 1000 rows). */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}
