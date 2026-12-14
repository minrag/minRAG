<img src="minragdatadir/public/minrag-logo.png" height="150px" />

<a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./AGENTS.md">设计文档</a>

## 由 Codex App Server 驱动的智能体工作区

minRAG 是一个简洁的智能体工作区。每个用户可以拥有多个智能体，每个智能体有独立的工作目录、会话和知识库。智能体的推理与会话执行由 **Codex App Server** 通过 stdio JSON-RPC 承担，Go/Hertz/zorm 负责认证、归属校验、持久化、知识库文件管理和 OpenAI 兼容接口。

- 多用户、多智能体、多会话。每个会话一个 FIFO 队列，同一会话串行，不同会话及不同 Agent 可并发执行，并带全局与单 Agent 并发上限。
- 全部署共用一个 `CODEX_HOME`；每个 Agent 的 `cwd` 为 `minragdatadir/codex-app-server/agents/<agentID>`。
- 知识库保存在本地，由用户拥有并通过关联关系供智能体使用。Office 文件可选 MarkItDown 转换。
- 提供 OpenAI 兼容的 `/v1/models` 与 `/v1/chat/completions`，使用应用 API Key 认证。
- 默认 SQLite，兼容 PostgreSQL，两套初始化 SQL 保持同一结构。

## 环境要求

| 依赖 | 版本 |
| --- | --- |
| Go | 1.27（构建基线 1.27.4，启用 CGO） |
| Node.js / npm | 22.22.0 / 10.9.4 |
| Codex App Server | Windows x86_64 独立版 ，位于 `minragdatadir/codex-app-server/` |
| MarkItDown | 可选，用于转换 `.docx`、`.xlsx`、`.pptx` |

## 快速开始

```powershell
# 1. 初始化 SQLite（PostgreSQL 使用 minragdatadir/minrag.pgsql.sql）
sqlite3 .\minragdatadir\minrag.db ".bail on" ".read minragdatadir/minrag.sql"

# 2. 构建前端到 minragdatadir/front
npm --prefix front ci
npm --prefix front run build

# 3. 在项目根目录启动
go run .
```

访问 `http://127.0.0.1:738/`。测试管理员为 `admin@admin.com` / `admin`，正式部署前请修改密码与 `settings.jwt_secret`。

## 配置

`minragdatadir/config.yaml` 只定义数据库连接，文件缺失时使用默认 SQLite 连接。

```yaml
database:
  dsn: "file:minragdatadir/minrag.db?mode=rw&_foreign_keys=on&_busy_timeout=5000"
  driverName: sqlite3
  dialect: sqlite
  maxOpenConns: 1
  maxIdleConns: 1
  connMaxLifetimeSecond: 600
  slowSQLMillis: -1
```

PostgreSQL 使用 `driverName: postgres`、`dialect: postgresql` 和部署方 DSN。全局服务配置在 `settings` 表（`id = 'default-setting'`），模型连接在 `models` 表。开始对话前先写入上游模型凭据：

```sql
UPDATE models SET api_key = '<模型服务 API Key>' WHERE id = 'default-model';
```

字段说明见 [AGENTS.md](./AGENTS.md)。

## OpenAI 兼容接口

在 Web 界面创建 API Key 后调用：

```bash
curl http://127.0.0.1:738/v1/chat/completions \
  -H "Authorization: Bearer minrag_xxx" \
  -H "Content-Type: application/json" \
  -d '{"model":"<agentID>","messages":[{"role":"user","content":"你好"}]}'
```

`GET /v1/models` 返回当前用户拥有的 Agent 列表。

## 目录结构

```text
main.go                  启动: 参数、数据库、全局设置、HTTP
utilDB.go                zorm 连接、config.yaml、事务
minragEntity.go          数据库实体、表名常量、文件元数据 JSON
auth.go / password.go    登录、JWT、API Key、Argon2id
routes.go / response.go  管理接口与响应
codex.go / runtimeSettings.go  App Server JSON-RPC 适配
runs.go / runRoutes.go   每个会话的 FIFO 队列、SSE、OpenAI 兼容
agentDirectories.go      Agent 工作目录创建与路径校验
knowledgeFiles.go        知识库文件与 MarkItDown
frontend.go              单页应用与静态资源
front/                   React + TypeScript + Tailwind 4 + shadcn/ui
minragdatadir/           SQL、配置、Codex 程序、前端产物、用户数据
```

## 许可证

GNU Affero General Public License v3.0，见 [LICENSE](./LICENSE)。

## 版权软著说明
* 本minRAG软件著作权登记号2025SR0616004
* 本minRAG软件著作权归我们所有,禁止进行二次的软著申请,侵权必究
* 开发者使用minRAG开发的程序版权归开发者所有
* 请保留版权,而无任何其他的限制.也就是说,您必须在您的发行版里包含原许可协议的声明,无论您是以二进制发布的还是以源代码发布
* 开源版遵循AGPL-3.0开源协议发布,并提供免费使用,但不允许修改后和衍生的代码做为闭源的商业软件发布和销售!
