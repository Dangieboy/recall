/** Parses "a, b c" into a clean, de-duplicated tag list (Anki-style: no spaces in tags). */
export function parseTags(input: string): string[] {
  return [...new Set(input.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}
