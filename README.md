<img src="minragdatadir/public/minrag-logo.png" height="150px" />

<a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./AGENTS.md">Design</a>

## Agent Workspace, Powered by Codex App Server

minRAG is a compact agent workspace. Each user owns multiple agents; every agent has its own working directory, sessions and knowledge bases. Agent reasoning and conversation execution are delegated to the **Codex App Server** over JSON-RPC on stdio, while Go/Hertz/zorm provide authentication, ownership checks, persistence, knowledge base storage and the OpenAI-compatible API.

- Multi-user, multi-agent, multi-conversation. One FIFO queue per agent, different agents run concurrently.
- A single deployment-level `CODEX_HOME`; every agent gets its own `cwd` under `minragdatadir/codex-app-server/agents/<agentID>`.
- Knowledge bases are stored locally and owned by users; agents reference them through explicit links. Office files can be converted with MarkItDown.
- OpenAI-compatible `/v1/models` and `/v1/chat/completions`, authenticated with application API keys.
- SQLite by default, PostgreSQL supported with the same schema.

## Requirements

| Dependency | Version |
| --- | --- |
| Go | 1.27 (build baseline 1.27.4, CGO enabled) |
| Node.js / npm | 22.22.0 / 10.9.4 |
| Codex App Server | Windows x86_64 standalone  in `minragdatadir/codex-app-server/` |
| MarkItDown | Optional, for `.docx`, `.xlsx`, `.pptx` conversion |

## Quick Start

```powershell
# 1. Initialize SQLite (or use minragdatadir/minrag.pgsql.sql with psql)
sqlite3 .\minragdatadir\minrag.db ".bail on" ".read minragdatadir/minrag.sql"

# 2. Build the frontend into minragdatadir/front
npm --prefix front ci
npm --prefix front run build

# 3. Run from the project root
go run .
```

Open `http://127.0.0.1:738/`. The test administrator is `admin@admin.com` / `admin`; replace the password and `settings.jwt_secret` before deployment.

## Configuration

`minragdatadir/config.yaml` only defines the database connection. Missing file means the default SQLite connection.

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

For PostgreSQL use `driverName: postgres`, `dialect: postgresql` and a deployment DSN. Global service settings live in the `settings` table (`id = 'default-setting'`); model providers live in `models`. Set the upstream credential before chatting:

```sql
UPDATE models SET api_key = '<your-model-api-key>' WHERE id = 'default-model';
```

See [AGENTS.md](./AGENTS.md) for every field.

## OpenAI-Compatible API

Create an API key in the web UI, then call:

```bash
curl http://127.0.0.1:738/v1/chat/completions \
  -H "Authorization: Bearer minrag_xxx" \
  -H "Content-Type: application/json" \
  -d '{"model":"<agentID>","messages":[{"role":"user","content":"Hello"}]}'
```

`GET /v1/models` lists the agents owned by the authenticated user.

## Project Layout

```text
main.go                  startup: config, database, settings, HTTP
utilDB.go                zorm connection, config.yaml, transactions
minragEntity.go          entities, table constants, knowledge file JSON
auth.go / password.go    login, JWT, API keys, Argon2id
routes.go / response.go  admin API and response envelope
codex.go / runtimeSettings.go  App Server JSON-RPC adapter
runs.go / runRoutes.go   per-agent FIFO queue, SSE, OpenAI compatibility
agentDirectories.go      agent directory creation and path validation
knowledgeFiles.go        knowledge base files and MarkItDown
frontend.go              SPA and static assets
front/                   React + TypeScript + Tailwind 4 + shadcn/ui
minragdatadir/           SQL, config, Codex binary, frontend build, user data
```

## License

GNU Affero General Public License v3.0. See [LICENSE](./LICENSE).
