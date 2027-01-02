export type Connection = { id: string; name: string; type: string; host: string; port: number; user: string; database: string; path: string; tls: boolean }
export type Result = { columns?: string[]; rows?: unknown[][]; truncated?: boolean; affected?: number; value?: unknown; connected?: boolean }
export type Table = { schema: string; name: string }
export const types: Record<string, string> = { sqlite: 'SQLite', mysql: 'MySQL', pgsql: 'PostgreSQL', redis: 'Redis' }
export const empty = (): Connection => ({ id: '', name: '', type: 'sqlite', host: 'localhost', port: 0, user: '', database: '', path: '', tls: false })
export const initialQuery = (type: string) => type === 'redis' ? '["PING"]' : 'SELECT 1;'
export const cellText = (v: unknown): string => v === null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)
export function quoteIdentifier(name: string, type: string) {
  const quote = type === 'mysql' ? '`' : '"'
  return quote + name.replaceAll(quote, quote + quote) + quote
}
export function tableQuery(table: Table, type: string) {
  return `SELECT * FROM ${table.schema ? quoteIdentifier(table.schema, type) + '.' : ''}${quoteIdentifier(table.name, type)} LIMIT 500;`
}
export const schemaQuery: Record<string, string> = {
  sqlite: "SELECT '' AS schema_name, name AS table_name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
  mysql: 'SELECT table_schema AS schema_name, table_name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name',
  pgsql: "SELECT table_schema AS schema_name, table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY table_schema, table_name",
}
// Ignore delimiters inside SQL literals, identifiers, comments and PostgreSQL dollar strings.
export function currentStatement(sql: string, cursor: number): string {
  let start = 0, quote = '', dollar = '', line = false, block = 0
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i], next = sql[i + 1]
    if (line) { if (char === '\n') line = false; continue }
    if (block) { if (char === '/' && next === '*') { block++; i++ } else if (char === '*' && next === '/') { block--; i++ } continue }
    if (dollar) { if (sql.startsWith(dollar, i)) { i += dollar.length - 1; dollar = '' } continue }
    if (quote) {
      if (char === '\\' && quote !== ']') { i++; continue }
      if (char === quote) { if (next === quote) i++; else quote = '' }
      continue
    }
    if (char === '-' && next === '-') { line = true; i++; continue }
    if (char === '/' && next === '*') { block = 1; i++; continue }
    if (char === "'" || char === '"' || char === '`' || char === '[') { quote = char === '[' ? ']' : char; continue }
    if (char === '$') {
      const match = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)
      if (match) { dollar = match[0]; i += dollar.length - 1; continue }
    }
    if (char === ';') {
      if (cursor <= i) return sql.slice(start, i + 1).trim()
      start = i + 1
    }
  }
  const last = sql.slice(start).trim()
  // A caret after the final delimiter still refers to the final statement.
  return last || (start > 0 ? currentStatement(sql.slice(0, start), start - 1) : '')
}
export function csv(columns: string[], rows: unknown[][]) {
  const encode = (v: unknown) => '"' + (v === null ? '' : cellText(v)).replaceAll('"', '""') + '"'
  return '\ufeff' + [columns, ...rows].map(row => row.map(encode).join(',')).join('\r\n')
}
