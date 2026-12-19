/**
 * Escapes PostgreSQL `LIKE` / `ILIKE` wildcard metacharacters (`\`, `%`, `_`)
 * so user-supplied search input matches literal characters.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
