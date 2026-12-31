# Dockyard 数据库应用

支持 SQLite、MySQL、PostgreSQL（类型标识 `pgsql`）和 Redis。驱动随 Go 二进制打包，用户无需安装 Go、下载驱动或安装数据库命令行客户端。远程数据库需要已有服务。

UI 使用 Dockyard 的 React、Tailwind、shadcn 风格组件及相同配色、字体，通过当前 Dockyard UI bridge 调用 RPC。

## 使用

新建连接，填写配置并测试连接。SQLite 选择已有数据库文件；远程数据库填写主机、端口、用户及数据库。密码只用于当前请求，不保存；切换连接后重新输入。TLS 开启后验证服务器证书，使用系统信任库。

保存连接后可执行 SQL。查询模式返回表格；执行变更模式返回影响行数，会直接修改数据库。Redis 命令使用 JSON 字符串数组，例如 `["GET", "key"]`。SQL 每次最多返回 500 行或约 2 MiB 数据，请求超时 15 秒，支持取消。每个请求独立连接，不提供跨请求事务或会话。

连接配置写入 `DOCKYARD_PLUGIN_DATA_DIR/connections.json`，不写插件安装目录。

## 构建与打包

```sh
cd ui
npm ci
npm run build
cd ..
go test ./...
go vet ./...
go build -buildvcs=false -trimpath -ldflags=-s -o /tmp/dockyard-db .
python3 smoke.py /tmp/dockyard-db
python3 package.py linux amd64 /tmp/dockyard-db
```

ZIP 包含清单、平台标识和可执行文件，UI 内嵌。其他平台需要先设置对应 `GOOS`、`GOARCH` 编译，再将目标平台传给打包脚本。

## RPC

- `db.list`: 返回保存的连接列表。
- `db.save`: 接收连接对象；无 ID 新建，有 ID 更新。
- `db.delete`: `{ "id": "..." }` 删除配置。
- `db.test`: `{ "id": "...", "password": "..." }`，或传 `connection` 对象。
- `db.execute`: 同上，SQL 增加 `query`、可选参数数组 `args` 和 `mode`（`query` / `exec`）；Redis 使用字符串数组 `args`。

连接字段：`id`、`name`、`type`、`host`、`port`、`user`、`database`、`path`、`tls`。SQLite 要求已有普通文件的绝对路径。默认端口为 MySQL 3306、PostgreSQL 5432、Redis 6379。

## 验证范围

已验证 Linux amd64 前端构建、Go 测试与静态检查、SQLite 实际读写、行数限制、取消、配置持久化和真实 stdio/UI 资源协议。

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

源码仓库：https://github.com/knoup-cn/dy-db 。稳定 Release 使用 `v0.1.0`，上传 `db-linux-amd64.zip`；同一系统和架构仅上传一个匹配安装包。构建产物和 node_modules 不提交版本库。发布后更新 https://github.com/knoup-cn/Dockyard-hub 的 `dockyard-source.json`，条目 ID 为 `db`，仓库为 `knoup-cn/dy-db`，tag 指向实际稳定 Release。

当前发布平台为 Linux amd64，其他平台待验证后提供。依赖版本固定在 go.mod 和 package-lock.json 中。

Dockyard SDK 固定为 `v0.2.0`（`github.com/knoup-cn/dockyard`），随源码保存在 `vendor/`，包含 `pkg/plugin` 与 `pkg/uibridge`；构建无需访问私有仓库或依赖相邻 Dockyard 目录。
