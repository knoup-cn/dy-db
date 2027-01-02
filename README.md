# Dockyard 数据库应用

支持 SQLite、MySQL、PostgreSQL（类型标识 `pgsql`）和 Redis。驱动随 Go 二进制打包，用户无需安装 Go、下载驱动或安装数据库命令行客户端。远程数据库需要已有服务。

UI 使用 React、Tailwind 和 Radix UI，以 JetBrains DataGrip 的浅色工作区和交互为参考，通过 Dockyard UI bridge 调用 RPC。

## 使用

通过“新建数据源”打开配置弹窗，填写连接并测试。SQLite 选择已有数据库文件；远程数据库填写主机、端口、用户及数据库。密码仅保留在当前页面会话的内存中，按数据源分别管理，不写入配置、查询历史或浏览器存储。TLS 开启后验证服务器证书，使用系统信任库。

单击数据源打开查询控制台，双击编辑连接；展开 SQLite、MySQL 或 PostgreSQL 数据源加载表和视图，双击表查询前 500 行。数据源右键菜单提供新建控制台、编辑、刷新和删除；删除需确认，只删除配置。可以同时打开多个查询标签，各自保留 SQL 草稿和执行结果，关闭修改过的草稿时需确认。

`Ctrl / ⌘ + Enter` 执行选中的内容；没有选中时执行光标所在的 SQL 语句，Redis 则执行整个 JSON 字符串数组，例如 `["GET", "key"]`。`Ctrl / ⌘ + Alt + T` 新建控制台，`Ctrl / ⌘ + S` 导出当前 SQL / JSON 文件。执行变更模式会直接修改数据库；停止按钮取消当前请求。结果区可拖动分隔线或用方向键调整高度，点击列头按升序、降序、原始顺序切换；支持筛选已返回的数据、复制单元格或整表、导出当前筛选和排序后的 CSV。查询历史按数据源保留本次会话最近 50 次执行，可在新控制台中打开。

SQL 每次最多返回 500 行或约 2 MiB 数据，请求超时 15 秒；表结构最多显示 500 个对象。每个请求独立连接，不提供跨请求事务、会话或表格直接编辑。
连接配置写入 `DOCKYARD_PLUGIN_DATA_DIR/connections.json`，由 SDK 的 `pkg/pluginstore` 负责并发安全和原子写入，不写插件安装目录。

## 构建与打包

```sh
cd ui
npm ci
npm test
npm run build
cd ..
go test -race ./...
go vet ./...
python3 scripts/smoke.py
python3 scripts/package.py
```

`scripts/package.py` 默认交叉编译 Linux、Windows、macOS 的 amd64 / arm64 共六个安装包，生成 `dist/SHA256SUMS` 并清理旧 ZIP；只生成单个平台时传 `--os` 和 `--arch`，例如 `python3 scripts/package.py --os linux --arch amd64`。ZIP 包含清单、平台标识和内嵌 UI 的可执行文件；Windows 清单自动改用 `.exe`。

## 开发者模式：构建并重启

源码根目录的 `dockyard-dev.json` 声明 `node scripts/build-dev.mjs`。脚本先检查 TypeScript、构建 UI，再用 Go 编译当前平台的调试后台，输出到 `dist/<os>-<arch>/`，同时生成 `plugin.json`、平台标识和该目录自己的开发构建声明。Windows 自动输出 `dockyard-db.exe`，无需手工改名。

开发机器需先安装 Node.js、Go，并在 `ui` 目录执行 `npm ci`，依赖应匹配执行构建的操作系统。脚本直接运行 Node CLI，避免 Windows UNC 目录经过 `cmd` / `npm.cmd`。

Windows 宿主可以在开发者模式添加源码目录 `\\wsl.localhost\Ubuntu\home\ubuntu\code\knoup\plugins\db`，也可以添加运行目录 `\\wsl.localhost\Ubuntu\home\ubuntu\code\knoup\plugins\db\dist\windows-amd64`。两者均有“构建并重启”入口；源码目录会自动匹配平台产物。点击后由宿主停止旧进程、执行构建，全部成功后重启并刷新页面；构建失败时不会重启。

从 WSL 预先生成 Windows x64 开发产物：

```sh
node scripts/build-dev.mjs --os windows --arch amd64
```

默认运行 `node scripts/build-dev.mjs` 构建本机平台。此脚本用于开发模式，正式安装 ZIP 仍由 `scripts/package.py` 生成。

## RPC

- `db.list`: 返回保存的连接列表。
- `db.save`: 接收连接对象；无 ID 新建，有 ID 更新。
- `db.delete`: `{ "id": "..." }` 删除配置。
- `db.test`: `{ "id": "...", "password": "..." }`，或传 `connection` 对象。
- `db.execute`: 同上，SQL 增加 `query`、可选参数数组 `args` 和 `mode`（`query` / `exec`）；Redis 使用字符串数组 `args`。

连接字段：`id`、`name`、`type`、`host`、`port`、`user`、`database`、`path`、`tls`。SQLite 要求已有普通文件的绝对路径。默认端口为 MySQL 3306、PostgreSQL 5432、Redis 6379。

## 验证范围

已验证 Linux amd64 前端构建、Go 测试与静态检查、SQLite 实际读写、行数限制、取消、配置持久化和真实 stdio/UI 资源协议。其他平台通过同一打包脚本交叉编译，需在对应系统实机验证。

MySQL、PostgreSQL、Redis 的真实服务连接尚未验证：本机 Docker 使用不可用的 `docker-credential-desktop.exe`，阻止测试镜像下载。修复 Docker 配置后可运行：

```sh
docker compose -p dockyard-db-test -f compose.test.yml up -d
DB_TEST_MYSQL=23306 DB_TEST_PGSQL=25432 DB_TEST_REDIS=26379 go test -run TestRemote -v
docker compose -p dockyard-db-test -f compose.test.yml down
```

其他操作系统、TLS 连接和宿主中的真实 iframe 授权流程仍需验证。暂不承诺具体数据库服务版本兼容范围。

## 权限

`network.connect` 用于远程数据库连接；`filesystem.read` 用于读取配置和 SQLite 文件；`filesystem.write` 用于保存配置和修改 SQLite 数据库。首次调用由 Dockyard 确认权限。

## 发布

[Build plugin 工作流](.github/workflows/build.yml) 在推送到 `main`、提交 Pull Request 和推送 `v*` 标签时运行。标签必须与 `plugin.json` 版本一致；六个平台构建成功后自动创建对应 Release，上传六个 `<id>-<version>-<os>-<arch>.zip` 和 `SHA256SUMS`。发布前同步更新 `plugin.json` 与 `ui/package.json` 的版本，再推送代码和对应标签。

源码仓库：https://github.com/knoup-cn/dy-db 。发布后更新 https://github.com/knoup-cn/Dockyard-hub 的 `dockyard-source.json`，条目 ID 为 `db`，仓库为 `knoup-cn/dy-db`，tag 指向实际稳定 Release。构建产物和 node_modules 不提交版本库。

依赖版本固定在 go.mod 和 package-lock.json 中。Dockyard SDK 固定为 `v0.3.0`（`github.com/knoup-cn/dockyard`），随源码保存在 `vendor/`，包含 `pkg/plugin`、`pkg/pluginstore` 与 `pkg/uibridge`；构建无需访问私有仓库或依赖相邻 Dockyard 目录。
