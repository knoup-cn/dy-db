import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Database, Plus, Play, Save, Trash2, PlugZap, FolderOpen, ChevronRight, Terminal, Table2, Circle, Rows3 } from 'lucide-react'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Textarea } from './components/ui/textarea'
import { Label } from './components/ui/label'
import './index.css'
type Connection = {
  id: string
  name: string
  type: string
  host: string
  port: number
  user: string
  database: string
  path: string
  tls: boolean
}
type Result = {
  columns?: string[]
  rows?: unknown[][]
  truncated?: boolean
  affected?: number
  value?: unknown
  connected?: boolean
}
declare global {
  interface Window {
    dockyard: {
      ready: Promise<void>
      call<T>(method: string, params: unknown, options?: { signal: AbortSignal }): Promise<T>
      chooseFile(options: { title: string }): Promise<string>
    }
  }
}
const empty = (): Connection => ({
  id: '',
  name: '',
  type: 'sqlite',
  host: 'localhost',
  port: 0,
  user: '',
  database: '',
  path: '',
  tls: false,
})
const types: Record<string, string> = {
  sqlite: 'SQLite',
  mysql: 'MySQL',
  pgsql: 'PostgreSQL',
  redis: 'Redis',
}
async function call<T>(method: string, params: unknown = {}) {
  await window.dockyard.ready
  return window.dockyard.call<T>(method, params)
}
function App() {
  const [list, setList] = useState<Connection[]>([]),
    [c, setC] = useState(empty),
    [password, setPassword] = useState(''),
    [query, setQuery] = useState('SELECT 1;'),
    [mode, setMode] = useState('query'),
    [result, setResult] = useState<Result | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [abort, setAbort] = useState<AbortController | null>(null)
  const refresh = async () => setList(await call<Connection[]>('db.list'))
  useEffect(() => {
    refresh().catch((e) => setMessage(String(e)))
  }, [])
  const patch = (v: Partial<Connection>) => {
    setC({ ...c, ...v })
    setResult(null)
  }
  const select = (v: Connection) => {
    setC(v)
    setPassword('')
    setResult(null)
    setMessage('')
    setQuery(v.type === 'redis' ? '["PING"]' : 'SELECT 1;')
  }
  const action = async (fn: () => Promise<void>) => {
    setBusy(true)
    setMessage('')
    try {
      await fn()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setAbort(null)
    }
  }
  const run = async (test: boolean) => {
    let args: unknown[] = []
    if (!test && c.type === 'redis') {
      try {
        args = JSON.parse(query)
      } catch {
        throw Error('Redis 命令请输入 JSON 字符串数组，例如 ["GET", "key"]')
      }
      if (!Array.isArray(args)) throw Error('Redis 命令必须是数组')
    }
    const controller = new AbortController()
    setAbort(controller)
    await window.dockyard.ready
    const r = await window.dockyard.call<Result>(
      test ? 'db.test' : 'db.execute',
      { connection: c, password, query, args, mode },
      { signal: controller.signal },
    )
    setResult(r)
    if (test) setMessage('连接成功')
  }
  return (
    <div className="ide-shell flex h-full min-h-0 flex-col">
      <header className="ide-header flex items-center justify-between border-b px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="app-mark">DB</div>
          <div>
            <h1 className="text-sm font-semibold">Dockyard <span className="font-normal text-muted-foreground">/ 数据库</span></h1>
            <p className="text-xs text-muted-foreground">Database workspace</p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => select(empty())}>
          <Plus className="mr-2 h-4 w-4" />
          新建连接
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="connection-sidebar w-56 shrink-0 overflow-auto border-r p-3">
          <div className="mb-3 px-2 text-xs font-medium text-muted-foreground">
            <span className="flex items-center justify-between"><span>数据库资源管理器</span><span className="connection-count">{list.length}</span></span>
          </div>
          {!list.length && (
            <div className="sidebar-empty"><Database className="h-7 w-7" /><p>还没有数据源</p><span>创建连接，开始探索数据</span><Button variant="outline" size="sm" disabled={busy} onClick={() => select(empty())}><Plus />添加数据源</Button></div>
          )}
          {list.map((v) => (
            <button
              key={v.id}
              disabled={busy}
              onClick={() => select(v)}
              className={`connection-item mb-1 flex w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent ${c.id === v.id ? 'selected' : ''}`}
            >
              <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><Database className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{v.name}</span>
                <span className="text-xs text-muted-foreground">{types[v.type]}</span>
              </span>
            </button>
          ))}
        </aside>
        <main className="workspace min-w-0 flex-1 overflow-auto">
          <div className="workspace-tabs"><span className="active"><Terminal size={14} />{c.name || '新建数据源'}</span><span className="tab-context">{types[c.type]}</span></div>
          <div className="workspace-content space-y-4">
            <section className="connection-panel border bg-card p-5">
              <div className="panel-heading"><div><h2>{c.id ? '数据源设置' : '连接到数据库'}</h2><p>配置数据源，然后打开你的查询控制台。</p></div><span className="engine-badge"><Database size={13} />{types[c.type]}</span></div>
              <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name">连接名称</Label>
                  <Input
                    id="name"
                    placeholder="例如：本地开发数据库"
                    value={c.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="type">数据库类型</Label>
                  <select
                    id="type"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={c.type}
                    onChange={(e) => {
                      patch({ type: e.target.value, port: 0, database: '' })
                      setQuery(e.target.value === 'redis' ? '["PING"]' : 'SELECT 1;')
                    }}
                  >
                    {Object.entries(types).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                {c.type === 'sqlite' ? (
                  <div className="col-span-full space-y-2">
                    <Label htmlFor="path">SQLite 文件路径</Label>
                    <div className="flex gap-2">
                      <Input
                        id="path"
                        placeholder="已有数据库的绝对路径"
                        value={c.path}
                        onChange={(e) => patch({ path: e.target.value })}
                      />
                      <Button
                        variant="outline"
                        aria-label="选择 SQLite 文件"
                        onClick={() =>
                          action(async () => {
                            const path = await window.dockyard.chooseFile({
                              title: '选择 SQLite 数据库',
                            })
                            if (path) patch({ path })
                          })
                        }
                      >
                        <FolderOpen className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="host">主机</Label>
                      <Input
                        id="host"
                        value={c.host}
                        onChange={(e) => patch({ host: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="port">端口</Label>
                      <Input
                        id="port"
                        type="number"
                        min="1"
                        max="65535"
                        placeholder={String(
                          { mysql: 3306, pgsql: 5432, redis: 6379 }[c.type as 'mysql'],
                        )}
                        value={c.port || ''}
                        onChange={(e) => patch({ port: Number(e.target.value) })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="user">用户名</Label>
                      <Input
                        id="user"
                        value={c.user}
                        onChange={(e) => patch({ user: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="password">密码（不保存）</Label>
                      <Input
                        id="password"
                        type="password"
                        autoComplete="off"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="database">
                        {c.type === 'redis' ? '数据库编号（默认 0）' : '数据库名称'}
                      </Label>
                      <Input
                        id="database"
                        value={c.database}
                        onChange={(e) => patch({ database: e.target.value })}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={c.tls}
                        onChange={(e) => patch({ tls: e.target.checked })}
                      />
                      启用 TLS（验证服务器证书）
                    </label>
                  </>
                )}
              </fieldset>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      const saved = await call<Connection>('db.save', c)
                      setC(saved)
                      await refresh()
                      setMessage('连接已保存')
                    })
                  }
                >
                  <Save className="mr-2 h-4 w-4" />
                  保存
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => action(() => run(true))}>
                  <PlugZap className="mr-2 h-4 w-4" />
                  测试连接
                </Button>
                {c.id && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      action(async () => {
                        await call('db.delete', { id: c.id })
                        select(empty())
                        await refresh()
                      })
                    }
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    删除配置
                  </Button>
                )}
              </div>
            </section>
            <section className="editor-panel border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-medium"><Terminal size={15} className="text-primary" />
                  {c.type === 'redis' ? 'Redis 命令' : 'SQL 编辑器'}
                </h2>
                {c.type !== 'redis' && (
                  <select
                    aria-label="SQL 执行模式"
                    disabled={busy}
                    className="rounded-md border bg-background p-2 text-sm"
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="query">查询结果</option>
                    <option value="exec">执行变更</option>
                  </select>
                )}
              </div>
              <div className="code-editor"><div className="line-numbers" aria-hidden="true">{query.split('\n').map((_, i) => <span key={i}>{i + 1}</span>)}</div><Textarea
                aria-label="命令"
                className="query-input min-h-32 font-mono"
                disabled={busy}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !busy) { e.preventDefault(); action(() => run(false)) } }}
              /></div>
              <div className="mt-3 flex items-center gap-3">
                <Button disabled={busy} onClick={() => action(() => run(false))}>
                  <Play className="mr-2 h-4 w-4" />
                  {busy ? '执行中…' : '执行'}<kbd className="run-shortcut">⌘ / Ctrl ↵</kbd>
                </Button>
                {abort && (
                  <Button variant="outline" onClick={() => abort.abort()}>
                    取消
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  {c.type === 'redis'
                    ? '使用 JSON 参数数组，如 ["GET", "key"]'
                    : '最多返回 500 行；执行变更会修改数据库'}
                </p>
              </div>
            </section>
            {message && (
              <p role="status" className="rounded-md border bg-muted p-3 text-sm">
                {message}
              </p>
            )}
            {!result && <section className="result-panel border bg-card"><div className="result-heading"><Table2 size={14} />执行结果</div><div className="result-empty"><Rows3 size={25} /><p>查询结果将在这里显示</p><span>执行 SQL 或 Redis 命令以查看数据</span></div></section>}
            {result && (
              <section className="result-panel overflow-auto border bg-card p-4">
                <h2 className="mb-3 flex items-center gap-2 text-sm font-medium"><Table2 size={14} />执行结果{result.rows && <span className="ml-auto text-xs text-muted-foreground">{result.rows.length} 行</span>}</h2>
                {result.columns ? (
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr>
                        {result.columns.map((col, i) => (
                          <th key={i} className="border-b p-2 font-medium">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows?.map((row, i) => (
                        <tr key={i}>
                          {row.map((v, j) => (
                            <td
                              key={j}
                              className="max-w-md break-all border-b p-2 font-mono text-xs"
                            >
                              {v === null
                                ? 'NULL'
                                : typeof v === 'object'
                                  ? JSON.stringify(v)
                                  : String(v)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <pre className="whitespace-pre-wrap break-all text-xs">
                    {JSON.stringify(result, null, 2)}
                  </pre>
                )}
                {result.truncated && (
                  <p className="mt-3 text-xs text-muted-foreground">结果已截断，请缩小查询范围。</p>
                )}
              </section>
            )}
          </div>
        </main>
      </div>
      <footer className="status-bar"><span><Circle size={7} fill="currentColor" />{busy ? '正在处理…' : '就绪'}</span><span>{types[c.type]}<span className="status-divider">|</span>UTF-8<span className="status-divider">|</span>{c.type === 'redis' ? 'JSON' : 'SQL'}</span></footer>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
