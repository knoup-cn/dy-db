import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as Dialog from '@radix-ui/react-dialog'
import { Database, Plus, Play, Save, Trash2, PlugZap, FolderOpen, ChevronRight, Terminal, Table2, Circle, Rows3, X, Settings2, RefreshCw, History, Download, Copy, Square, PanelLeftClose, PanelLeftOpen, Search, ArrowDown, ArrowUp } from 'lucide-react'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Textarea } from './components/ui/textarea'
import { Label } from './components/ui/label'
import { Connection, Result, Table, types, empty, initialQuery, currentStatement, tableQuery, schemaQuery, cellText, csv } from './workspace'
import './index.css'
declare global {
  interface Window { dockyard: { ready: Promise<void>; call<T>(method: string, params: unknown, options?: { signal: AbortSignal }): Promise<T>; chooseFile(options: { title: string }): Promise<string> } }
}
async function call<T>(method: string, params: unknown = {}, signal?: AbortSignal) {
  await window.dockyard.ready
  return window.dockyard.call<T>(method, params, signal ? { signal } : undefined)
}
type Console = { id: string; connectionId: string; title: string; query: string; mode: string; result: Result | null; error: string; elapsed?: number; lastQuery?: string; dirty: boolean }
type Entry = { query: string; mode: string; at: string; elapsed: number; error: string }
function App() {
  const [list, setList] = useState<Connection[]>([])
  const [selected, setSelected] = useState('')
  const [tabs, setTabs] = useState<Console[]>([])
  const [activeId, setActiveId] = useState('')
  const [settings, setSettings] = useState<Connection | null>(null)
  const [passwords, setPasswords] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [schemas, setSchemas] = useState<Record<string, Table[]>>({})
  const [schemaErrors, setSchemaErrors] = useState<Record<string, string>>({})
  const [schemaBusy, setSchemaBusy] = useState<string[]>([])
  const schemaPending = useRef(new Set<string>())
  const schemaVersion = useRef<Record<string, number>>({})
  const [history, setHistory] = useState<Record<string, Entry[]>>({})
  const [showHistory, setShowHistory] = useState(false)
  const [sidebar, setSidebar] = useState(true)
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState('')
  const runningRef = useRef('')
  const abort = useRef<AbortController | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const workbench = useRef<HTMLDivElement>(null)
  const [resultHeight, setResultHeight] = useState(260)
  const [context, setContext] = useState<{ id: string; x: number; y: number } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; description: string; action: () => void } | null>(null)
  const active = tabs.find(t => t.id === activeId)
  const connection = list.find(c => c.id === active?.connectionId)
  const chosen = list.find(c => c.id === selected)
  const updateTab = (id: string, patch: Partial<Console>) => setTabs(all => all.map(t => t.id === id ? { ...t, ...patch } : t))
  const refresh = async () => setList((await call<Connection[]>('db.list')) || [])
  useEffect(() => { refresh().catch(e => setMessage(String(e))) }, [])
  useEffect(() => {
    if (!context) return
    const dismiss = () => setContext(null)
    window.addEventListener('click', dismiss)
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss() }
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.context-menu button')?.focus())
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('click', dismiss); window.removeEventListener('keydown', escape) }
  }, [context])
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => { if (tabs.some(t => t.dirty)) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [tabs])
  const openConsole = (c: Connection, query = initialQuery(c.type), title?: string, mode = 'query', autoRun = false) => {
    const id = crypto.randomUUID()
    const tab: Console = { id, connectionId: c.id, title: title || `控制台 ${tabs.filter(t => t.connectionId === c.id).length + 1}`, query, mode, result: null, error: '', dirty: false }
    setTabs(all => [...all, tab])
    setActiveId(id); setSelected(c.id); setShowHistory(false)
    setTimeout(() => editor.current?.focus(), 0)
    if (autoRun) void executeConsole(tab, c, query)
  }
  const activateConnection = (c: Connection) => {
    setSelected(c.id)
    const tab = tabs.find(t => t.connectionId === c.id)
    if (tab) setActiveId(tab.id)
    else openConsole(c)
  }
  const closeTab = (tab: Console) => {
    if (running === tab.id) return
    const close = () => {
      const remaining = tabs.filter(t => t.id !== tab.id)
      setTabs(remaining)
      if (activeId === tab.id) setActiveId(remaining[Math.max(0, tabs.indexOf(tab) - 1)]?.id || '')
      setConfirm(null)
    }
    if (tab.dirty) setConfirm({ title: '关闭查询控制台？', description: '此控制台中的查询草稿将被丢弃。', action: close })
    else close()
  }
  const loadSchema = async (c: Connection) => {
    if (c.type === 'redis' || schemaPending.current.has(c.id)) return
    const version = schemaVersion.current[c.id] || 0
    schemaPending.current.add(c.id)
    setSchemaBusy(ids => [...ids, c.id]); setSchemaErrors(all => ({ ...all, [c.id]: '' }))
    try {
      const result = await call<Result>('db.execute', { connection: c, password: passwords[c.id] || '', query: schemaQuery[c.type], mode: 'query' })
      if ((schemaVersion.current[c.id] || 0) !== version) return
      setSchemas(all => ({ ...all, [c.id]: (result.rows || []).map(row => ({ schema: String(row[0] || ''), name: String(row[1]) })) }))
      if (result.truncated) setSchemaErrors(all => ({ ...all, [c.id]: '仅显示前 500 个对象。' }))
    } catch (e) { if ((schemaVersion.current[c.id] || 0) === version) setSchemaErrors(all => ({ ...all, [c.id]: String(e) })) }
    finally { schemaPending.current.delete(c.id); setSchemaBusy(ids => ids.filter(id => id !== c.id)) }
  }
  const expand = (c: Connection) => {
    const next = !expanded[c.id]
    setExpanded(all => ({ ...all, [c.id]: next }))
    if (next && !schemas[c.id]) void loadSchema(c)
  }
  const execute = async () => {
    if (!active || !connection || runningRef.current) return
    const input = editor.current
    const selection = input ? active.query.slice(input.selectionStart, input.selectionEnd) : ''
    const query = (selection.trim() || (connection.type === 'redis' ? active.query : currentStatement(active.query, input?.selectionStart || 0))).trim()
    if (!query) { updateTab(active.id, { error: '请输入要执行的命令。' }); return }
    await executeConsole(active, connection, query)
  }
  const executeConsole = async (tab: Console, c: Connection, query: string) => {
    if (runningRef.current) return
    const controller = new AbortController(), start = performance.now()
    abort.current = controller; runningRef.current = tab.id; setRunning(tab.id)
    updateTab(tab.id, { error: '', result: null, elapsed: undefined, lastQuery: query })
    let error = ''
    try {
      let args: unknown[] = []
      if (c.type === 'redis') {
        try { args = JSON.parse(query) } catch { throw Error('Redis 命令请输入 JSON 字符串数组，例如 ["GET", "key"]') }
        if (!Array.isArray(args) || !args.length || args.some(a => typeof a !== 'string')) throw Error('Redis 命令必须是非空字符串数组')
      }
      const result = await call<Result>('db.execute', { connection: c, password: passwords[c.id] || '', query, args, mode: tab.mode }, controller.signal)
      updateTab(tab.id, { result, elapsed: Math.round(performance.now() - start) })
    } catch (e) {
      error = controller.signal.aborted ? '执行已取消' : e instanceof Error ? e.message : String(e)
      updateTab(tab.id, { error, elapsed: Math.round(performance.now() - start) })
    } finally {
      const entry = { query, mode: tab.mode, error, at: new Date().toLocaleTimeString(), elapsed: Math.round(performance.now() - start) }
      setHistory(all => ({ ...all, [c.id]: [entry, ...(all[c.id] || [])].slice(0, 50) }))
      abort.current = null; runningRef.current = ''; setRunning('')
    }
  }
  useEffect(() => {
    const shortcuts = (e: KeyboardEvent) => {
      if (settings || confirm || !(e.ctrlKey || e.metaKey)) return
      if (e.key === 'Enter') { e.preventDefault(); void execute() }
      if (e.altKey && e.key.toLowerCase() === 't' && (connection || chosen)) { e.preventDefault(); openConsole((connection || chosen)!) }
      if (e.key.toLowerCase() === 's' && active) { e.preventDefault(); download(active.query, `${active.title}.${connection?.type === 'redis' ? 'json' : 'sql'}`, 'text/plain'); updateTab(active.id, { dirty: false }) }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  })
  const remove = (c: Connection) => setConfirm({ title: `删除数据源“${c.name}”？`, description: '仅删除连接配置并关闭相关控制台，未导出的查询草稿会丢弃。不会删除数据库文件或数据。', action: () => {
    setConfirm(null)
    void call('db.delete', { id: c.id }).then(async () => {
      schemaVersion.current[c.id] = (schemaVersion.current[c.id] || 0) + 1
      setTabs(all => all.filter(t => t.connectionId !== c.id))
      setPasswords(all => { const next = { ...all }; delete next[c.id]; return next })
      if (selected === c.id) setSelected('')
      await refresh()
    }).catch(e => setMessage(String(e)))
  } })
  const menuConnection = list.find(c => c.id === context?.id)
  return <div className="ide-shell flex h-full min-h-0 flex-col">
    <header className="ide-header flex items-center justify-between border-b px-4 py-2">
      <div className="flex items-center gap-3"><div className="app-mark">DB</div><h1 className="text-sm font-semibold">Dockyard <span className="font-normal text-muted-foreground">/ 数据库</span></h1></div>
      <div className="flex gap-1"><Button variant="ghost" size="icon" title="显示/隐藏数据库资源管理器" aria-label="显示/隐藏数据库资源管理器" onClick={() => setSidebar(!sidebar)}>{sidebar ? <PanelLeftClose /> : <PanelLeftOpen />}</Button><Button variant="outline" size="sm" onClick={() => setSettings(empty())}><Plus />新建数据源</Button></div>
    </header>
    <div className="flex min-h-0 flex-1">
      {sidebar && <aside className="connection-sidebar flex w-60 shrink-0 flex-col border-r">
        <div className="tool-heading"><span>数据库资源管理器</span><div className="flex"><Button variant="ghost" size="icon" aria-label="刷新数据源" title="刷新数据源" onClick={() => { refresh().catch(e => setMessage(String(e))); if (chosen) void loadSchema(chosen) }}><RefreshCw /></Button><Button variant="ghost" size="icon" aria-label="添加数据源" onClick={() => setSettings(empty())}><Plus /></Button></div></div>
        <div className="px-2 pb-2"><Input aria-label="搜索数据源和表" placeholder="搜索数据源和表…" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div className="tree-scroll" role="tree" aria-label="数据源">
          {!list.length && <div className="sidebar-empty"><Database size={28} /><p>还没有数据源</p><Button variant="outline" size="sm" onClick={() => setSettings(empty())}><Plus />添加数据源</Button></div>}
          {list.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || schemas[c.id]?.some(t => t.name.toLowerCase().includes(search.toLowerCase()))).map(c => <div key={c.id}>
            <div className={`tree-connection ${selected === c.id ? 'selected' : ''}`} onContextMenu={e => { e.preventDefault(); setSelected(c.id); setContext({ id: c.id, x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 160) }) }}>
              <button aria-label={`${expanded[c.id] ? '折叠' : '展开'} ${c.name}`} aria-expanded={!!expanded[c.id]} onClick={() => expand(c)}><ChevronRight size={13} className={expanded[c.id] ? 'rotate-90' : ''} /></button>
              <button className="tree-name" role="treeitem" aria-selected={selected === c.id} onClick={() => activateConnection(c)} onDoubleClick={() => setSettings(c)} onKeyDown={e => {
                if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); setSelected(c.id); const rect = e.currentTarget.getBoundingClientRect(); setContext({ id: c.id, x: Math.min(rect.left, window.innerWidth - 190), y: Math.min(rect.bottom, window.innerHeight - 160) }) }
              }}><Database size={15} className="text-primary" /><span>{c.name}</span><small>{types[c.type]}</small></button>
            </div>
            {expanded[c.id] && <div className="tree-children">
              <button className="tree-leaf" onClick={() => openConsole(c)}><Terminal size={14} />新建查询控制台</button>
              {c.type === 'redis' ? <p className="tree-note">使用控制台执行 Redis 命令</p> : <>
                {schemaBusy.includes(c.id) && <p className="tree-note">正在加载表结构…</p>}
                {schemaErrors[c.id] && <div className="tree-note text-destructive">{schemaErrors[c.id]}<button className="text-primary block" onClick={() => setSettings(c)}>编辑连接 / 密码</button><button className="text-primary" onClick={() => void loadSchema(c)}>重试</button></div>}
                {schemas[c.id]?.filter(t => t.name.toLowerCase().includes(search.toLowerCase()) || c.name.toLowerCase().includes(search.toLowerCase())).map(t => <button key={t.schema + '.' + t.name} role="treeitem" className="tree-leaf" title="双击查看前 500 行" onDoubleClick={() => openConsole(c, tableQuery(t, c.type), t.name, 'query', true)} onKeyDown={e => { if (e.key === 'Enter') openConsole(c, tableQuery(t, c.type), t.name, 'query', true) }}><Table2 size={14} /><span>{t.schema ? t.schema + '.' : ''}{t.name}</span></button>)}
                {schemas[c.id]?.length === 0 && <p className="tree-note">没有表或视图</p>}
              </>}
            </div>}
          </div>)}
        </div>
        {chosen && <div className="sidebar-actions"><Button variant="outline" size="sm" onClick={() => openConsole(chosen)}><Terminal />控制台</Button><Button variant="ghost" size="icon" aria-label="编辑所选数据源" title="编辑所选数据源" onClick={() => setSettings(chosen)}><Settings2 /></Button></div>}
      </aside>}
      <main className="workbench min-w-0 flex-1" ref={workbench}>
        <div className="console-tabs" role="tablist" aria-label="查询控制台">
          {tabs.map(tab => <div key={tab.id} className={`console-tab ${activeId === tab.id ? 'active' : ''}`}><button role="tab" title={`${list.find(c => c.id === tab.connectionId)?.name || ''} / ${tab.title}`} id={`tab-${tab.id}`} aria-controls={`console-${tab.id}`} aria-selected={activeId === tab.id} onClick={() => { setActiveId(tab.id); setSelected(tab.connectionId) }}><Terminal size={14} /><span>{tab.title}</span>{tab.dirty && <span title="草稿已修改">•</span>}</button><button className="tab-close" aria-label={`关闭 ${tab.title}`} disabled={running === tab.id} onClick={() => closeTab(tab)}><X size={12} /></button></div>)}
          {chosen && <Button variant="ghost" size="icon" aria-label="新建查询控制台" title="新建查询控制台（Ctrl / ⌘ + Alt + T）" onClick={() => openConsole(chosen)}><Plus /></Button>}
        </div>
        {active && connection ? <div className="console-body" id={`console-${active.id}`} role="tabpanel" aria-labelledby={`tab-${active.id}`}>
          <div className="console-toolbar"><Button size="sm" disabled={!!running} title="执行选中内容或光标所在语句（Ctrl / ⌘ + Enter）" onClick={() => void execute()}><Play />执行</Button><Button variant="ghost" size="icon" disabled={!running} onClick={() => abort.current?.abort()} aria-label="停止执行" title="停止执行"><Square /></Button><span className="toolbar-separator" />
            <select aria-label="控制台数据源" value={connection.id} disabled={!!running} onChange={e => {
              const c = list.find(c => c.id === e.target.value)!
              if ((c.type === 'redis') !== (connection.type === 'redis')) { openConsole(c); return }
              updateTab(active.id, { connectionId: c.id, result: null, error: '' }); setSelected(c.id)
            }}>{list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            {connection.type !== 'redis' && <select aria-label="SQL 执行模式" value={active.mode} disabled={running === active.id} onChange={e => updateTab(active.id, { mode: e.target.value })}><option value="query">查询结果</option><option value="exec">执行变更</option></select>}
            <div className="ml-auto flex"><Button variant="ghost" size="icon" aria-label="导出查询文件" title="导出查询文件（Ctrl / ⌘ + S）" onClick={() => { download(active.query, `${active.title}.${connection.type === 'redis' ? 'json' : 'sql'}`, 'text/plain'); updateTab(active.id, { dirty: false }) }}><Save /></Button><Button variant="ghost" size="icon" aria-label="查询历史" title="查询历史" aria-pressed={showHistory} onClick={() => setShowHistory(!showHistory)}><History /></Button><Button variant="ghost" size="icon" aria-label="数据源设置" title="数据源设置" onClick={() => setSettings(connection)}><Settings2 /></Button></div>
          </div>
          <div className="editor-workarea"><div className="code-editor"><div ref={gutter} className="line-numbers" aria-hidden="true">{active.query.split('\n').map((_, i) => <span key={i}>{i + 1}</span>)}</div><Textarea ref={editor} aria-label={connection.type === 'redis' ? 'Redis 命令' : 'SQL 编辑器'} spellCheck={false} wrap="off" className="query-input" value={active.query} disabled={running === active.id} onChange={e => updateTab(active.id, { query: e.target.value, dirty: true })} onScroll={e => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop }} onKeyDown={e => {
            if (e.key === 'Tab') { e.preventDefault(); const input = e.currentTarget, start = input.selectionStart, end = input.selectionEnd; updateTab(active.id, { query: active.query.slice(0, start) + '  ' + active.query.slice(end), dirty: true }); requestAnimationFrame(() => input.setSelectionRange(start + 2, start + 2)) }
          }} /></div>
          {showHistory && <div className="history-panel"><div className="tool-heading">查询历史<Button variant="ghost" size="icon" aria-label="关闭查询历史" onClick={() => setShowHistory(false)}><X /></Button></div><p className="tree-note">当前数据源 · 最近 50 次 · 仅本次会话</p>{!(history[connection.id]?.length) && <p className="tree-note">暂无执行记录</p>}{history[connection.id]?.map((entry, i) => <button key={i} className="history-entry" onClick={() => openConsole(connection, entry.query, undefined, entry.mode)} title="在新控制台中打开"><span>{entry.at} · {entry.elapsed} ms · {entry.error ? '失败' : '成功'}</span><code>{entry.query}</code></button>)}</div>}
          </div>
          <div className="editor-hint">{connection.type === 'redis' ? 'JSON 字符串数组，例如 ["GET", "key"]' : `${active.mode === 'exec' ? '执行变更会直接修改数据库 · ' : ''}Ctrl / ⌘ + Enter 执行选中内容或当前语句`}<span>{types[connection.type]} · 每次请求独立连接</span></div>
          <div className="result-splitter" role="separator" aria-label="调整结果区高度" aria-orientation="horizontal" aria-valuemin={120} aria-valuemax={Math.max(120, (workbench.current?.clientHeight || 600) - 180)} aria-valuenow={resultHeight} tabIndex={0} onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setResultHeight(h => Math.max(120, Math.min((workbench.current?.clientHeight || 600) - 180, h + (e.key === 'ArrowUp' ? 20 : -20)))) } }} onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { const rect = workbench.current!.getBoundingClientRect(); setResultHeight(Math.max(120, Math.min(rect.height - 180, rect.bottom - e.clientY))) } }} onPointerUp={e => e.currentTarget.releasePointerCapture(e.pointerId)} />
          <Results key={active.id + ':' + active.lastQuery + ':' + active.elapsed} tab={active} running={running === active.id} height={resultHeight} onMessage={setMessage} />
        </div> : <div className="welcome"><Database size={42} /><h2>打开查询控制台</h2><p>选择左侧数据源开始查询，或创建新的数据库连接。</p><Button onClick={() => chosen ? openConsole(chosen) : setSettings(empty())}><Plus />{chosen ? '新建查询控制台' : '新建数据源'}</Button><div className="welcome-tips"><span>双击数据源 · 编辑连接</span><span>展开数据源 · 浏览表和视图</span><span>双击表 · 打开数据查询</span><span>Ctrl / ⌘ + Enter · 执行当前语句</span></div></div>}
      </main>
    </div>
    <footer className="status-bar"><span><Circle size={7} fill="currentColor" />{running ? '执行中…' : '就绪'}{message && <span role="status" className="status-message">{message}<button aria-label="关闭消息" onClick={() => setMessage('')}><X size={12} /></button></span>}</span><span>{connection ? `${connection.name} · ${types[connection.type]}` : '数据库工作区'}<span className="status-divider">|</span>UTF-8</span></footer>
    {settings && <ConnectionDialog initial={settings} initialPassword={passwords[settings.id] || ''} onClose={() => setSettings(null)} onSaved={async (saved, password) => {
      await refresh()
      setPasswords(all => ({ ...all, [saved.id]: password })); setSettings(null); setSelected(saved.id)
      schemaVersion.current[saved.id] = (schemaVersion.current[saved.id] || 0) + 1
      setSchemas(all => { const next = { ...all }; delete next[saved.id]; return next }); setExpanded(all => ({ ...all, [saved.id]: false }))
      const changedEngine = settings.id && settings.type !== saved.type
      if (changedEngine) setTabs(all => all.map(t => t.connectionId === saved.id ? { ...t, result: null, error: '数据源类型已更改，请检查此控制台的命令后再执行。' } : t))
      if (!tabs.some(t => t.connectionId === saved.id) || changedEngine) openConsole(saved)
      setMessage('数据源已保存')
    }} />}
    {confirm && <Dialog.Root open onOpenChange={open => { if (!open) setConfirm(null) }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="dialog-content confirm-dialog"><Dialog.Title>{confirm.title}</Dialog.Title><Dialog.Description>{confirm.description}</Dialog.Description><div className="dialog-footer"><Button variant="outline" onClick={() => setConfirm(null)}>取消</Button><Button onClick={confirm.action}>确认</Button></div></Dialog.Content></Dialog.Portal></Dialog.Root>}
    {context && menuConnection && <div className="context-menu" role="menu" onKeyDown={e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(index + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus()
    }} style={{ left: context.x, top: context.y }}><button role="menuitem" onClick={() => openConsole(menuConnection)}><Terminal size={14} />新建查询控制台</button><button role="menuitem" onClick={() => setSettings(menuConnection)}><Settings2 size={14} />编辑数据源</button><button role="menuitem" disabled={menuConnection.type === 'redis'} onClick={() => { setExpanded(all => ({ ...all, [menuConnection.id]: true })); void loadSchema(menuConnection) }}><RefreshCw size={14} />刷新表结构</button><button role="menuitem" disabled={!!running || schemaBusy.includes(menuConnection.id)} className="text-destructive" onClick={() => remove(menuConnection)}><Trash2 size={14} />删除数据源</button></div>}
  </div>
}
function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function Results({ tab, running, height, onMessage }: { tab: Console; running: boolean; height: number; onMessage: (message: string) => void }) {
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<{ column: number; descending: boolean } | null>(null)
  const [cell, setCell] = useState<{ row: number; column: number } | null>(null)
  const result = tab.result
  const rows = (result?.rows || []).map((values, index) => ({ values, index })).filter(row => row.values.some(v => cellText(v).toLowerCase().includes(filter.toLowerCase())))
  if (sort) rows.sort((a, b) => {
    const x = a.values[sort.column], y = b.values[sort.column]
    const order = x === y ? 0 : x === null ? -1 : y === null ? 1 : typeof x === 'number' && typeof y === 'number' ? x - y : cellText(x).localeCompare(cellText(y), undefined, { numeric: true })
    return sort.descending ? -order : order
  })
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); onMessage('已复制到剪贴板') } catch { onMessage('复制失败，请选中文本后使用 Ctrl / ⌘ + C') } }
  return <section className="results-tool" style={{ height }} aria-label="执行结果">
    <div className="result-heading"><Table2 size={14} /><span>结果</span>{tab.elapsed !== undefined && <span className="text-muted-foreground">{tab.elapsed} ms{result?.rows && ` · ${result.rows.length} 行`}{result?.affected !== undefined && ` · 影响 ${result.affected} 行`}</span>}{result?.truncated && <span className="text-destructive">结果已截断</span>}
      {result?.columns && <div className="ml-auto flex items-center gap-1"><Search size={13} /><Input aria-label="筛选查询结果" placeholder="筛选已返回数据…" value={filter} onChange={e => { setFilter(e.target.value); setCell(null) }} /><Button variant="ghost" size="icon" aria-label="复制结果" title={cell ? '复制选中单元格' : '复制当前结果（TSV）'} onClick={() => void copy(cell ? cellText(result.rows![cell.row][cell.column]) : [result.columns!, ...rows.map(r => r.values)].map(row => row.map(cellText).join('\t')).join('\n'))}><Copy /></Button><Button variant="ghost" size="icon" aria-label="导出 CSV" title="导出当前筛选和排序后的结果" onClick={() => download(csv(result.columns!, rows.map(r => r.values)), `${tab.title}.csv`, 'text/csv')}><Download /></Button></div>}
    </div>
    <div className="result-scroll">
      {running ? <div className="result-empty"><RefreshCw className="animate-spin" size={24} /><p>正在执行…</p></div> : tab.error ? <div role="alert" className="query-error"><strong>执行失败</strong><pre>{tab.error}</pre><code>{tab.lastQuery}</code></div> : !result ? <div className="result-empty"><Rows3 size={25} /><p>执行查询以查看结果</p><span>Ctrl / ⌘ + Enter</span></div> : result.columns ? <>
        <table className="data-grid"><thead><tr><th className="row-number">#</th>{result.columns.map((col, i) => <th key={i} aria-sort={sort?.column === i ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => { setSort(sort?.column === i ? sort.descending ? null : { column: i, descending: true } : { column: i, descending: false }); setCell(null) }}>{col}{sort?.column === i && (sort.descending ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button></th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.index}><td className="row-number">{row.index + 1}</td>{row.values.map((v, j) => <td key={j} tabIndex={0} className={`${cell?.row === row.index && cell.column === j ? 'selected-cell' : ''} ${v === null ? 'null-cell' : ''}`} onClick={() => setCell({ row: row.index, column: j })} onFocus={() => setCell({ row: row.index, column: j })} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); void copy(cellText(v)) } }} title={cellText(v)}>{cellText(v)}</td>)}</tr>)}</tbody></table>
        {!rows.length && <p className="tree-note">{filter ? '没有匹配的数据' : '查询成功，返回 0 行'}</p>}
      </> : <pre className="scalar-result">{result.affected !== undefined ? `执行成功，影响 ${result.affected} 行。` : JSON.stringify(Object.prototype.hasOwnProperty.call(result, 'value') ? result.value : result, null, 2)}</pre>}
    </div>
    {result?.truncated && <p className="result-limit">已达到 500 行或 2 MiB 限制，请通过 SQL 缩小查询范围。</p>}
  </section>
}
function ConnectionDialog({ initial, initialPassword, onClose, onSaved }: { initial: Connection; initialPassword: string; onClose: () => void; onSaved: (c: Connection, password: string) => Promise<void> }) {
  const [c, setC] = useState({ ...initial }), [password, setPassword] = useState(initialPassword), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState(false), [discard, setDiscard] = useState(false)
  const dirty = JSON.stringify(c) !== JSON.stringify(initial) || password !== initialPassword
  const patch = (value: Partial<Connection>) => { setC(all => ({ ...all, ...value })); setMessage('') }
  const action = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage(''); setError(false)
    try { await fn() } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); setError(true) } finally { setBusy(false) }
  }
  const dismiss = () => { if (busy) return; if (dirty) setDiscard(true); else onClose() }
  const save = () => action(async () => { const saved = await call<Connection>('db.save', c); await onSaved(saved, password) })
  return <Dialog.Root open onOpenChange={open => { if (!open) dismiss() }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="dialog-content ide-shell" onEscapeKeyDown={e => { e.preventDefault(); dismiss() }} onPointerDownOutside={e => e.preventDefault()}>
    <div className="dialog-title"><Dialog.Title>{c.id ? '数据源设置' : '新建数据源'}</Dialog.Title><Button variant="ghost" size="icon" aria-label="关闭数据源设置" disabled={busy} onClick={dismiss}><X /></Button></div><Dialog.Description>配置连接并测试可用性。密码仅保留在本次会话中。</Dialog.Description>
    {discard ? <div className="discard-prompt"><p>放弃尚未保存的连接设置？</p><div className="dialog-footer"><Button variant="outline" onClick={() => setDiscard(false)}>继续编辑</Button><Button onClick={onClose}>放弃修改</Button></div></div> : <form onSubmit={e => { e.preventDefault(); void save() }}>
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
                        type="button"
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

      {message && <p role={error ? 'alert' : 'status'} className={`dialog-message ${error ? 'text-destructive' : 'text-primary'}`}>{message}</p>}
      <div className="dialog-footer"><Button type="button" variant="outline" disabled={busy} onClick={() => void action(async () => { await call('db.test', { connection: c, password }); setMessage('连接成功') })}><PlugZap />测试连接</Button><div className="ml-auto flex gap-2"><Button type="button" variant="outline" disabled={busy} onClick={dismiss}>取消</Button><Button type="submit" disabled={busy}><Save />{busy ? '处理中…' : '保存并打开'}</Button></div></div>
    </form>}
  </Dialog.Content></Dialog.Portal></Dialog.Root>
}
createRoot(document.getElementById('root')!).render(<App />)
