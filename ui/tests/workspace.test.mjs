import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import ts from 'typescript'
const source = readFileSync(new URL('../src/workspace.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const { currentStatement, quoteIdentifier, tableQuery, csv } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'))
test('caret chooses one statement and final delimiter remains executable', () => {
  const sql = 'SELECT 1;\nSELECT 2;\n'
  assert.equal(currentStatement(sql, 2), 'SELECT 1;')
  assert.equal(currentStatement(sql, 14), 'SELECT 2;')
  assert.equal(currentStatement(sql, sql.length), 'SELECT 2;')
  assert.equal(currentStatement('', 0), '')
})
test('literal, quoted identifier, comments and dollar strings keep embedded delimiters', () => {
  for (const sql of ["SELECT ';';", 'SELECT "a;b";', 'SELECT `a;b`;', 'SELECT [a;b];', "SELECT 'it''s;ok';", '/* outer; /* nested; */ end */ SELECT 1;', '-- comment;\nSELECT 1;', 'SELECT $$a;b$$;', 'SELECT $body$a;b$body$;']) {
    assert.equal(currentStatement(sql + '\nSELECT 2;', Math.floor(sql.length / 2)), sql)
  }
})
test('table browsing safely quotes schema and dialect identifiers', () => {
  assert.equal(quoteIdentifier('a"b', 'pgsql'), '"a""b"')
  assert.equal(quoteIdentifier('a`b', 'mysql'), '`a``b`')
  assert.equal(tableQuery({ schema: 'public', name: 'odd"name' }, 'pgsql'), 'SELECT * FROM "public"."odd""name" LIMIT 500;')
  assert.equal(tableQuery({ schema: '', name: 'order' }, 'sqlite'), 'SELECT * FROM "order" LIMIT 500;')
})
test('CSV preserves Unicode, quotes, commas, newlines and null', () => {
  assert.equal(csv(['名字', 'value'], [['a,"b\n', null]]), '\ufeff"名字","value"\r\n"a,""b\n",""')
})
