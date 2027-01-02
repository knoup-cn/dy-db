#!/usr/bin/env node
// Build from either the source directory or its dist/<os>-<arch> runtime directory.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const options = process.argv.slice(2)
function option(name, fallback) {
  const index = options.indexOf(name)
  return index < 0 ? fallback : options[index + 1]
}
const os = option('--os', { win32: 'windows', linux: 'linux', darwin: 'darwin' }[process.platform])
const arch = option('--arch', { x64: 'amd64', arm64: 'arm64' }[process.arch])
if (!['windows', 'linux', 'darwin'].includes(os) || !['amd64', 'arm64'].includes(arch)) {
  throw new Error('Supported targets: --os windows|linux|darwin --arch amd64|arm64')
}
function run(command, args, cwd, env = process.env) {
  console.log(`\n> ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
const ui = join(root, 'ui')
// Run Node CLIs directly so Windows UNC paths do not pass through cmd/npm.cmd.
run(process.execPath, [join(ui, 'node_modules/typescript/bin/tsc'), '--project', join(ui, 'tsconfig.json')], ui)
run(process.execPath, [join(ui, 'node_modules/vite/bin/vite.js'), 'build'], ui)
const manifest = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'))
const binary = manifest.runtime.command.replace(/\.exe$/, '') + (os === 'windows' ? '.exe' : '')
const destination = join(root, 'dist', `${os}-${arch}`)
mkdirSync(destination, { recursive: true })
run('go', ['build', '-buildvcs=false', '-gcflags=all=-N -l', '-o', join(destination, binary), '.'], root, { ...process.env, GOOS: os, GOARCH: arch, CGO_ENABLED: '0' })
manifest.runtime.command = binary
writeFileSync(join(destination, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n')
writeFileSync(join(destination, 'dockyard-package.json'), JSON.stringify({ os, arch }) + '\n')
// Also expose Build & Restart when this platform directory is loaded directly.
writeFileSync(join(destination, 'dockyard-dev.json'), JSON.stringify({ version: 1, build: [{ name: '构建界面和后台并重启', command: 'node', args: ['../../scripts/build-dev.mjs', '--os', os, '--arch', arch], cwd: '.', timeoutSeconds: 600 }] }, null, 2) + '\n')
console.log(`\nDeveloper runtime: ${destination}`)
