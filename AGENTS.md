# minRAG 技术设计规范

修订日期：2026-12-12

本规范定义 minRAG 的产品范围、系统架构、数据库结构、配置格式、API、文件管理、Codex 会话、Web 界面和验收条件。

## 1. 产品范围和技术栈

- Agent 是用户拥有的独立项目。每个 Agent 有自己的名称、指令、工作目录、模型引用、知识库关联、会话与运行队列。用户可以创建多个 Agent。
- Go、Hertz 和 zorm 提供认证、权限校验、持久化、知识库和 Codex 协议适配。默认使用 SQLite，兼容 PostgreSQL。同一数据库由一个 minRAG 服务实例处理任务。
- 智能体推理和会话执行由 **Codex App Server** 承担。浏览器连接 Hertz，Hertz 通过标准输入输出调用 App Server。对外提供 OpenAI 兼容的文本聊天和模型列表。
- Web 源码放在 `front`，使用 React、TypeScript、Tailwind CSS、Vite 和 shadcn/ui。前端依赖与 shadcn CLI 不写死版本，均以安装时的最新稳定版为起点。所有通用页面组件统一使用 shadcn/ui，界面全局使用淡白色浅色主题。
- 知识库统一管理文件。MarkItDown 用于 Office 转 Markdown。Agent 使用固定的应用业务接口，不包含可编程组件图、通用流水线调度器、组件注册表或反射式实例化。Agent 通过项目内目录链接按需读取授权知识库，链接不可用时回退为有大小上限的文档上下文，建表无需 FTS、向量列、Embedding、Reranker 或数据库扩展。

| 依赖 | 项目版本 |
| --- | --- |
| Go | `go.mod` 使用 `go 1.27`，构建基线 `1.27.4`。SQLite 构建启用 CGO 并安装 C 编译器 |
| Go 直接依赖 | `gitee.com/chunanyong/zorm v1.8.7`、`github.com/cloudwego/hertz v0.10.6`、`github.com/mattn/go-sqlite3 v1.14.53`、`github.com/lib/pq v1.12.3`、`github.com/golang-jwt/jwt/v5 v5.3.0`、`golang.org/x/crypto v0.60.0`、`golang.org/x/sys v0.51.0`、`gopkg.in/yaml.v3 v3.0.1` |
| 前端工具链 | Node.js `22.22.0`、npm `10.9.4`。前端依赖在 `front/package.json` 中使用 `^` 范围声明，最低版本取安装时的最新稳定版，实际安装版本以 `front/package-lock.json` 为准。TypeScript 使用当前 ESLint TypeScript 插件支持的最新版本。包括 React、TypeScript、Vite、React Vite 插件、Tailwind CSS 及其 Vite 插件、shadcn、AI Elements 运行时 `@shadcn/react` 与 `cn`、Markdown 渲染 `streamdown` |
| Codex App Server | Windows x86_64 独立版 。其他环境使用对应平台的构建 |
| MarkItDown | Office 转换可选依赖。Docker 使用 Python 3.12 和 minRAG MarkItDown 仓库提交 `c57a934fb7cd9852afa04cadd9d4180f68738756` |

Go 版本以本表与 `go.sum` 为准，前端依赖以 `front/package.json` 的 `^` 范围和 `front/package-lock.json` 锁定的实际版本为准。使用最新稳定版 shadcn CLI 生成组件源码，生成后与锁文件一起保存。 [shadcn 的 Vite 安装指南](https://ui.shadcn.com/docs/installation/vite) [Codex App Server 协议指南](https://learn.chatgpt.com/docs/app-server)

## 2. 目录和模块

```text
minrag/
├── go.mod                         Go 模块 gitee.com/minrag/minrag
├── go.sum
├── main.go                        参数、数据库、全局设置、HTTP 启动
├── utilDB.go                      zorm 连接、查询和事务
├── minragEntity.go                数据库实体和 JSON 文件元数据
├── auth.go / password.go          登录、JWT、API Key、Argon2id
├── routes.go / response.go        管理接口与响应类型
├── codex.go / responsesProxy.go / runtimeSettings.go  App Server 适配、兼容代理和运行参数解析
├── runs.go / runRoutes.go         队列、运行状态、持久对话和 SSE
├── agentDirectories.go            Agent 工作目录管理与路径校验
├── knowledgeFiles.go              知识库文件操作和 Office 转换
├── frontend.go                    HTML 和静态资源
├── front/
│   ├── package.json / package-lock.json
│   ├── components.json / vite.config.ts
│   └── src/
│       ├── App.tsx / main.tsx / index.css
│       ├── components/ui/
│       └── lib/api.ts / lib/utils.ts
├── minragdatadir/
│   ├── config.yaml
│   ├── minrag.sql
│   ├── minrag.pgsql.sql
│   ├── minrag.db                  初始化后的本地 SQLite 数据库
│   ├── front/                     Vite 构建产物，含 index.html 和 assets/
│   ├── codex-app-server/
│   │   ├── codex-app-server-x86_64-pc-windows-msvc.exe
│   │   ├── agents/
│   │   │   └── <agentID>/          每个 Agent 一个目录
│   │   └── codex-home/            部署级 CODEX_HOME
│   ├── markitdown/                可选转换程序
│   └── users/<userID>/knowledge_bases/<knowledgeBaseID>/
└── AGENTS.md
```

从项目根目录运行服务，所有内置相对路径都以项目根目录为基准。`agents.root_path` 相对于 `minragdatadir`，存 `codex-app-server/agents/<agentID>`，运行前转换为已校验的绝对路径。`settings.codex_home` 默认包含 `minragdatadir/` 前缀。数据库、配置凭据、用户文件、App Server 二进制与运行数据放在部署环境中。`config.yaml` 包含数据库连接参数，可能包含部署专属 DSN，列入 `.gitignore`。版本库记录本文中的无私密信息默认值。

```mermaid
flowchart LR
  Web[Web 工作区] -->|同源 API / SSE| API[Go / Hertz]
  Client[OpenAI 客户端] -->|Bearer API Key| API
  API -->|zorm| DB[(SQLite 或 PostgreSQL)]
  API --> Files[Agent 目录与知识库]
  API -->|JSON-RPC / stdio| Codex[Codex App Server]
  Codex -->|Responses API| Provider[models 指定的模型服务]
  API --> Converter[MarkItDown]
```

## 3. 数据库初始化与配置

### 3.1 数据库连接文件

使用 `minragdatadir/config.yaml`，将 `database` 节点映射为 zorm `DataSourceConfig`。SQLite 默认值如下。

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

启动参数使用 `-config <路径>`，配置文件缺失时使用上述连接默认值。只读取一个 YAML 文档，语法错误、数据库字段未知或类型不匹配时报告启动错误。`database` 节点定义数据库连接，其余全局服务配置存储在 `settings` 表，模型连接存储在 `models` 表。SQLite DSN 的 `mode=rw` 要求先创建数据库。PostgreSQL 在 `database` 中设置 `driverName: postgres`、`dialect: postgresql` 和部署方的 `dsn`。

### 3.2 初始化和更新职责

- `minragdatadir/minrag.sql` 初始化 SQLite，`minragdatadir/minrag.pgsql.sql` 初始化 PostgreSQL。两套 SQL 创建第 4 节的表、约束与索引，插入默认管理员、默认模型和 `settings.id = 'default-setting'`。种子使用 `ON CONFLICT DO NOTHING`，重复执行保留已有配置、模型和管理员密码。
- 初始管理员为 `users.id = 'admin'`、`admin@admin.com`、`system_role = 'admin'`、`status = 1`，密码 `admin`。SQL 写入该密码的 Argon2id PHC 哈希，参数为 `m=65536,t=3,p=2`、32 字节结果和随机盐。部署时设置 `users.password_hash` 与 `settings.jwt_secret`。
- 先执行目标数据库对应的初始化 SQL，再启动 Go 服务。启动时连接数据库、验证所需表和字段，并读取 `settings.id = 'default-setting'`。缺少结构或基础记录时返回初始化错误。升级既有数据库时，需要把知识库的 `files` JSON 迁移到 `knowledge_files` 表，把知识库与目录统一为 `knowledge_bases` 目录树（根节点 `parent_id` 为空且 `root_id = id`），为 `agents`、`models`、`messages`、`agent_runs` 增加 `user_id` 或 `created_at` 等缺失列，并从 `conversations.user_id`、`agents.user_id` 回填消息和任务。
- 日常部署调整使用 `UPDATE settings … WHERE id = 'default-setting'`。调整模型连接使用 `UPDATE models … WHERE id = 'default-model'`，也可添加其他有独立字符串 ID 的模型预设；`models.user_id` 为空字符串表示部署级共享模型，填写用户 ID 则仅该用户可见可用。避免把实际 provider 密钥写入可提交的初始化脚本。

### 3.3 全局设置

数据库的全部主键均为字符串类型，包括全局设置主键 `settings.id = 'default-setting'` 和多对多关联的复合字符串主键。表中配置项使用对应的数据库列名表示，管理接口使用 Bearer JWT。

| 配置名 | 数据库列 | 初始化值 | 生效方式 |
| --- | --- | --- | --- |
| `serverPort` | `server_port` | `:738` | 重启后配置 Hertz 监听地址 |
| `timeout` | `timeout` | `7200`（秒） | 重启后配置 Codex 回合执行超时，从开始执行计算 |
| `jwtSecret` | `jwt_secret` | `QsxHGq.+e}UZcgH*we5QdkDW>e!=UFhS` | 开发初始化值，至少 32 字节。重启后用于 JWT 签发和校验 |
| `basePath` | `base_path` | `/` | 重启后配置页面、静态资源和 API 路由前缀 |
| `proxy` | `proxy` | 空字符串 | 全局网络请求代理，支持 `http`、`https`、`socks5`；空字符串使用系统环境代理。重启后生效 |
| `maxRequestBodySize` | `max_request_body_size` | `125829120`（字节） | 重启后配置 Hertz 请求体上限 |
| App Server 路径 | `codex_executable` | 空字符串 | 重启后生效。Windows 约定位置自动发现见第 6 节 |
| 独立版 App Server | `codex_standalone` | `true` | 重启后生效。SQLite 用 `1`，PostgreSQL 用 `TRUE` |
| Office 转换程序 | `markitdown` | 空字符串 | 重启后生效，填命令或可执行文件路径 |
| App Server 版本 | `app_server_version` | 空字符串 | 记录部署版本 |
| Codex 数据目录 | `codex_home` | `minragdatadir/codex-app-server/codex-home` | 新回合读取 |
| 全局默认模型 | `model_id` | `default-model` | 新回合读取 |
| 审批策略 | `approval_policy` | `never` | 基线由后端固定为 `never`，不弹审批 |
| 沙箱策略 | `sandbox_policy` | `danger-full-access` | 默认最宽松；可设为 `read-only` 或 `workspace-write`，重启后生效。放宽后模型可执行命令或写入文件 |
| 网络访问 | `network_access` | `true` | 重启后配置沙箱网络访问 |

Hertz 的 Keep-Alive 为 600 秒。上传文件的业务上限独立执行。管理 JWT 的有效期为 24 小时。

### 3.4 默认模型及选择规则

| `models` 列 | 初始记录 |
| --- | --- |
| `id` | `default-model` |
| `user_id` | 空字符串（部署级共享模型） |
| `name` | 全局默认模型 |
| `model_name` | `DeepSeek-V4.1-Flash-1017` |
| `base_url` | `https://api.moark.com/v1` |
| `api_key` | 空字符串，由部署方录入实际值 |
| `reasoning_effort` | `high` |
| `service_tier` | 空字符串 |
| `status` | `1` |

从 `agents.model_id` 选择 Agent 指定的模型。该值为空时读取 `settings.model_id`，该配置应指向部署级共享模型。一次回合从选中的同一条激活模型记录取得全部连接参数。模型记录带 `user_id`：空字符串表示部署级共享模型，所有用户可见可用；非空时仅所属用户可见可用。模型列表、Agent 模型选择和回合执行都按当前用户过滤。`base_url` 使用支持 Responses API 的 HTTP(S) 基址，例如以 `/v1` 结尾的地址。校验模型名非空，基址含有效主机，拒绝 URL 中的用户信息、查询参数和片段。配置修改对新执行的回合生效。模型 API Key 通过 App Server 子进程环境变量 `MINRAG_CODEX_API_KEY` 注入，模型列表与报错均隐藏凭据。

## 4. 数据结构与 zorm 约定

| 表名 | 字段与约束 |
| --- | --- |
| `users` | `id` 主键，`email` 唯一，`password_hash`、`system_role`、`status`、`created_at`。角色为 `admin` 或 `user` |
| `api_keys` | `id` 主键，`user_id` 引用用户，`key_hash` 唯一，`name`、`last_used_at`、`expires_at`、`revoked_at`、`created_at` |
| `models` | 第 3.4 节字段，`id` 主键，`user_id` 所属用户（空字符串为部署级共享模型），`name` 唯一 |
| `settings` | 字符串主键 `id = 'default-setting'`，第 3.3 节字段，全局单行 |
| `agents` | `id` 主键，`user_id` 引用用户，`name`、`instructions`、`root_path` 唯一、`model_id`、`status`、`created_at`，另有 `UNIQUE(id, user_id)` |
| `knowledge_bases` | `id` 主键，`root_id` 根知识库 ID，`parent_id` 上级目录（根节点为空）、`user_id` 引用用户、`name`、`description`（仅根节点）、唯一 `root_path`（仅根节点）、`status`、`created_at`，另有 `UNIQUE(id, user_id)` 与 `UNIQUE(user_id, parent_id, name)`。根节点即知识库，子节点为目录 |
| `knowledge_files` | `id` 主键，`knowledge_base_id` 所在目录节点（根节点表示知识库根目录）、`user_id`、`name`、`description`（简介说明）、`relative_path`、`converted_path`、`content_hash`、`size`、`media_type`、`conversion_status`、`converter_version`、`conversion_error`、`uploaded_by`、`created_at`、`updated_at` |
| `agent_knowledge_bases` | `agent_id`、`knowledge_base_id`、`folder_id` 组成主键，另有 `user_id`、`created_at`。两组复合外键分别引用 Agent 和知识库的 ID 与所有者。`folder_id` 为绑定的知识库根节点或目录节点 |
| `conversations` | `id` 主键，`agent_id`、`user_id` 共同引用 Agent 和所有者，另有 `title`、`app_server_thread_id`、`status`、`UNIQUE(id, agent_id)` |
| `messages` | `id` 主键，`conversation_id` 引用会话，`user_id` 所属用户，`app_server_item_id`、`role`、`content`、`created_at` |
| `agent_runs` | `id` 主键，`agent_id` 引用 Agent，`user_id` 所属用户，另有 `conversation_id`、`api_request_id`、`app_server_thread_id`、`app_server_turn_id`、`model_id`、`status`、`created_at`、`started_at`、`finished_at`、`error_summary` |

- 所有列为 `NOT NULL`。全部单列主键及复合主键列使用字符串类型。全局设置的固定主键值为 `'default-setting'`。可选字符串和可空业务引用采用空字符串默认值，非空业务引用在服务层验证。业务资源 `status` 约束为 `0/1`，分别表示禁用或活跃。Agent、知识库归档更新为 `0`。任务记录 `1` 表示待执行或执行中，`0` 表示已结束，具体状态由运行数据区分。
- 知识库归创建它的用户所有，文件保存在本地数据目录。知识库和目录统一存放在 `knowledge_bases` 目录树中，根节点表示知识库，子节点通过 `parent_id` 表示子目录，所有节点共享 `root_id` 和 `user_id`。文件元数据保存在 `knowledge_files`，`knowledge_base_id` 指向所在目录节点。Agent 通过 `agent_knowledge_bases.folder_id` 显式绑定知识库根节点或某个目录节点。
- 索引覆盖 Agent 与知识库的 `(user_id, status)`、消息的 `(conversation_id, created_at, id)`、任务的 `(agent_id, status, created_at, id)`。会话 thread ID 与任务 API request ID 分别对非空值建立部分唯一索引。
- SQLite 将时间保存为文本。PostgreSQL 必填业务时间使用 `TIMESTAMP WITHOUT TIME ZONE`，可选时间用文本表示空值或格式化时间。应用使用部署本地时区，国内部署统一设为 `Asia/Shanghai`。消息和任务时间可保留微秒。对外 OpenAI 响应的 `created` 使用 Unix 秒。
- Go 实体嵌入 `zorm.EntityStruct`，声明 `column`、`json` 标签和 `GetTableName()`。表名在 `minragEntity.go` 集中定义为常量，实体的 `GetTableName()`、查询、联表、子查询和写操作统一引用这些常量。动态选择的表也必须来自代码内定义的常量集合。
- Go 代码使用 `zorm.NewSelectFinder`、`zorm.NewUpdateFinder`、`zorm.NewDeleteFinder` 构造对应语句，用 `Append` 添加条件、排序、联表等片段。所有运行时数据通过 `?` 占位符绑定，保留 Finder 默认的注入检查。辅助函数直接接收 `*zorm.Finder`。
- **业务新增记录使用结构体和 `zorm.Insert(tx, &entity)`**，已有事务直接使用其上下文。批量新增同类结构体可使用 `zorm.InsertSlice`。Go 测试的业务读写遵循相同约定。SQLite 与 PostgreSQL 初始化脚本负责 DDL 和种子数据。
- 关联表插入复用 `AgentKnowledgeBase` 实体，保留复合主键。重复 PUT 返回 `204` 并保留最初的 `created_at`。并发重复 PUT 也返回 `204` 且只创建一条关联；数据库唯一约束负责保持数据一致，非重复冲突正常返回错误。

## 5. 身份认证、所有权与 API

### 5.1 认证和数据边界

- `/api/v1` 除登录外使用 24 小时 HS256 JWT，issuer 为 `minrag`。登录校验用户状态及 Argon2id 密码。每次请求从数据库重新读取当前用户的状态与角色。退出删除浏览器令牌。
- `/v1` 使用应用 API Key。Key 创建时仅返回一次明文，数据库保存 SHA-256 哈希，认证检查所属用户、撤销时间及有效期，成功访问更新 `last_used_at`。上游模型的 `models.api_key` 用于 Codex 请求，两套凭据用途独立。
- 所有者从认证上下文取得。查询、修改、下载、会话续接及运行操作校验完整归属关系，查询、更新和删除语句都带上当前用户 ID。`messages` 与 `agent_runs` 保存所属 `user_id`，消息、任务与级联删除均按用户过滤。跨用户资源按未找到处理。同一用户只能把自己的知识库关联到自己的 Agent，资料按关联关系授权。
- 用户账号由部署管理员创建并按角色授权。界面列出已启用的模型供 Agent 选用。全局模型和设置由部署管理员直接维护数据库。

### 5.2 管理 API

以下路径相对于 `/api/v1`。管理 JSON 成功使用 `{"statusCode":1,"data":…}`，失败使用 `{"statusCode":0,"message":"…"}`，同时返回实际 HTTP 状态。创建返回 `201`，常规查询返回 `200`，修改、归档、绑定和解绑通常返回空体 `204`。文件下载返回二进制，聊天流使用 SSE。

| 方法与路径 | 请求和响应 |
| --- | --- |
| `POST /auth/login` 与 `GET /auth/me` | 登录提交 `{email,password}`，返回 `{token,expires_at}`。当前用户返回 `{id,email,system_role}` |
| `GET /models` | 返回当前用户可用的激活模型预设（部署级共享模型与本人模型）。展示字段为 `id`、`name`、`model`（映射 `model_name`）、`reasoning_effort`、`service_tier`、`status` |
| `GET /agents`、`POST /agents`、`GET /agents/{id}`、`PATCH /agents/{id}`、`DELETE /agents/{id}` | 分页列表、创建、查询、修改、归档。列表按 `created_at`、`id` 倒序，支持 `limit`（默认 10，最大 100）、`before` 游标和 `q` 搜索，返回 `{items,has_more,next_cursor,total}`。输入 `name`、`instructions`、`model_id`。默认模型由空引用表示 |
| `POST /agents/{id}/attachments` 与 `DELETE /agents/{id}/attachments/{attachment}` | 上传或删除对话附件。上传使用 `multipart/form-data` 的 `file` 字段，单文件最多 10 MiB，返回 `id`、`name`、`path`、`media_type`、`size`、`image` |
| `GET /knowledge-bases`、`POST /knowledge-bases`、`GET /knowledge-bases/{id}`、`PATCH /knowledge-bases/{id}`、`DELETE /knowledge-bases/{id}` | 分页列表、创建、查询、编辑、归档知识库根节点。列表按 `created_at`、`id` 倒序，支持 `limit`（默认 10，最大 100）、`before` 游标和 `q` 搜索，返回 `{items,has_more,next_cursor,total}`，每项包含目录 `folders`。创建输入为 `name` 和可选的 `description`；编辑可提交 `name`、`description` |
| `GET /knowledge-bases/{id}/folders` | 分页查询知识库目录树节点。按 `created_at`、`id` 倒序，支持 `limit`（默认 10，最大 100）与 `before` 游标，返回 `{items,has_more,next_cursor,total}`，目录项包含 `id`、`name`、`description`、`parent_id`、`path`、`created_at`、`ancestors` |
| `GET /knowledge-bases/{id}/entries` | 分页查询指定目录下的子目录和文件，按创建时间倒序混合返回。支持 `folder_id`、`limit`（默认 10，最大 100）与 `before` 游标，返回 `{items,has_more,next_cursor,total}`，每项带 `type` 为 `folder` 或 `file` |
| `POST /knowledge-bases/{id}/folders` | 创建子目录，提交 `name` 和可选的 `parent_id`，省略时在根节点下创建 |
| `PATCH /knowledge-bases/{id}/folders/{folder}` | 修改目录名称和简介说明，可提交 `name`、`description`，成功返回 `204`；重命名时同步修改目录下文件的相对路径和 Agent 链接 |
| `DELETE /knowledge-bases/{id}/folders/{folder}` | 删除目录及其全部子目录和文件，并同步移除绑定这些目录的 Agent 链接 |
| `GET /knowledge-bases/{id}/files` 与 `POST /knowledge-bases/{id}/files` | 分页文件元数据列表。按 `created_at`、`id` 倒序，支持 `limit`（默认 10，最大 100）、`before` 游标和 `folder_id`（默认根节点），返回 `{items,has_more,next_cursor,total}`。上传使用 `multipart/form-data` 的 `file` 字段和可选的目标目录参数 `folder_id`，省略时上传到根节点 |
| `GET /knowledge-bases/{id}/files/{file}` 与 `DELETE /knowledge-bases/{id}/files/{file}` | 按文件 ID 下载原件或删除 |
| `PATCH /knowledge-bases/{id}/files/{file}` | 修改文件名称和简介说明，可提交 `name`、`description`，返回更新后的文件元数据；重命名后同步 Agent 索引 |
| `GET /agents/{id}/knowledge-bases` | 返回已关联到 Agent 的知识库目录 `id`、`name`、`folder_id`、`folder_path`，根节点绑定 `folder_path` 为空 |
| `PUT /agents/{id}/knowledge-bases/{kb}` 与 `DELETE /agents/{id}/knowledge-bases/{kb}` | 通过 `folder` 查询参数绑定或解绑知识库根节点或指定目录；省略 `folder` 时使用知识库根节点 |
| `GET /agents/{id}/conversations` 与 `POST /agents/{id}/conversations` | 列出会话和创建会话。创建提交 `{title}`，返回 `{id,title}` |
| `PATCH /agents/{id}/conversations/{conversation}` | 修改会话标题，提交 `{title}`，成功返回 `204` |
| `DELETE /agents/{id}/conversations/{conversation}` | 删除会话及其消息和运行记录；存在执行中或排队任务时返回 `409` |
| `GET /agents/{id}/conversations/{conversation}/messages` | 按创建时间、ID 分页返回 `id`、`role`、`content`、`created_at`。支持 `limit`（默认 20，最大 100）与 `before` 游标，返回 `{messages,has_more,next_cursor}` |
| `POST /agents/{id}/conversations/{conversation}/turns` | 提交 `{content, attachment_ids}`。`content` 最多 512 KiB；无附件时非空，有附件时可为空；附件最多 8 个。浏览器使用 `Accept: text/event-stream`，其他调用方可取得 `202` 和任务状态 |
| `GET /agents/{id}/conversations/{conversation}/turns` | 查询当前排队或执行中的任务 |
| `GET /agents/{id}/runs/{run}` 与 `DELETE /agents/{id}/runs/{run}` | 查询单任务或取消任务 |
| `GET /api-keys`、`POST /api-keys`、`DELETE /api-keys/{id}` | 分页列表、创建、撤销。列表按 `created_at`、`id` 倒序，支持 `limit`（默认 10，最大 100）与 `before` 游标，返回 `{items,has_more,next_cursor,total,active_total}`。创建提交 `{name}`，返回 `{id,key}` |

### 5.3 OpenAI 兼容接口

- `GET /v1/models` 返回 `{"object":"list","data":[…]}`，`data[].id` 为已认证用户可访问的 Agent ID。
- `POST /v1/chat/completions` 接收 `model`、`messages` 和可选 `stream`。`model` 填 Agent ID。消息支持 `system`、`developer`、`user`、`assistant`，每条是非空字符串内容，最后一条是 `user`。按顺序把所有历史映射为带角色标记的文本，映射后的输入最多 1 MiB，在入队前校验长度、字段和所有权。工具、图片、音频、`temperature`、`stream_options` 与私有会话字段等超范围请求返回 `400` 和 `{"error":{"message":"…"}}`。
- 每次 OpenAI 请求启动独立的临时 thread，客户端借助 `messages` 传递完整历史。非流式返回 `chat.completion`，包含 `id`、`object`、`created`、`model` 与 `choices`。流式返回 `chat.completion.chunk` 的 SSE，陆续发送 assistant role 和文本 delta，成功时发送 `finish_reason: "stop"` 及 `data: [DONE]`。响应省略 `usage`。运行失败时，普通调用返回 `502`，SSE 已开始时发送 OpenAI 错误对象。

## 6. Codex App Server、目录与会话

### 6.1 启动和协议

1. Windows 默认安装位置是 `minragdatadir/codex-app-server/codex-app-server-x86_64-pc-windows-msvc.exe`。当 `settings.codex_executable` 为空时自动发现该独立二进制。显式路径优先。独立版直接启动，CLI 模式通过 `codex app-server` 启动，由 `codex_standalone` 决定。
2. 每个回合启动一个使用 stdio 的 App Server 子进程，`cwd` 为当前 Agent 的绝对路径，`CODEX_HOME` 为部署级绝对路径。把 `models` 的基址、模型名和可选 API Key 传给子进程，provider 使用 `wire_api = "responses"`。`settings.proxy` 非空时为子进程注入 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`，并保留本机 `NO_PROXY` 以便访问回环兼容代理。子进程结束后回收管道和进程。
3. 按行读取 JSON-RPC。连接先发送 `initialize` 请求，再发送 `initialized` 通知。用请求 ID 匹配响应，按 thread/turn ID 消费通知，正确处理 `turn/start` 响应到达前的回合通知。
4. 第一次对话调用 `thread/start`，续聊调用 `thread/resume`。持久会话的 thread ID 源自当前用户、Agent、会话对应的数据库记录。创建和恢复都传入经校验的 `cwd`、Agent 指令、模型、审批与沙箱参数。核对 App Server 返回的 thread ID 和实际工作目录。
5. `turn/start` 显式传入 thread ID、cwd、文本（含附件文件说明）、图片（`localImage` 输入项）、`approvalPolicy: "never"` 和来自 `settings.sandbox_policy`、`settings.network_access` 的 `sandboxPolicy`（默认 `{type: "dangerFullAccess", networkAccess: true}`，可配置为 `readOnly` 或 `workspaceWrite`）。可选推理强度传作 `effort`，可选服务档位传给 thread。审批始终固定为 `never`；默认沙箱最宽松且允许网络访问，模型可执行命令或写入文件，仅限受控部署。拒绝客户端传入执行目录或权限参数。
6. 处理 `item/agentMessage/delta`、`item/reasoning/summaryTextDelta`、`item/started`/`item/completed` 中的 reasoning 与工具项、`turn/completed`。持续向客户端投递文本与推理增量及工具步骤，完成后保存最终文本、item ID、thread ID 和 turn ID。未完成、空回复、超时或进程异常转换为任务错误。回复大小上限 10 MiB。诊断信息提供请求阶段及错误码，API 只返回可公开的信息。 [Codex App Server 协议指南](https://learn.chatgpt.com/docs/app-server)

自定义模型在 App Server 配置中使用 provider ID `minrag`。基线传入下列配置，`BASE_URL` 和 `MODEL_NAME` 必须按 TOML 字符串转义。仅在模型配置了 API Key 时添加 `model_providers.minrag.env_key = "MINRAG_CODEX_API_KEY"`，实际值经环境变量传入。Go 使用独立参数和 `exec.CommandContext` 启动子进程。

```toml
model = "MODEL_NAME"
model_provider = "minrag"

[model_providers.minrag]
name = "minRAG"
base_url = "BASE_URL"
wire_api = "responses"
```

模型服务的 Responses 流事件若缺少标准字段（例如消息项的 `response.output_item.added.item.content`、推理项的 `item.summary`），minRAG 会在回环地址启动一次性兼容代理，补齐字段后再交给 App Server，避免文本或推理增量被丢弃。代理只监听 `127.0.0.1`，不记录请求体和凭据。

### 6.2 全局 CODEX_HOME 与 Agent 目录

`minragdatadir/codex-app-server/codex-home` 是**全局目录**。同一部署的 Agent 使用该目录下的运行数据和会话历史，每个 Agent 使用各自的工作目录、应用会话和 thread。`CODEX_HOME` 的全局配置变更可影响所有 Agent。会话归属由 minRAG 按当前资源校验，文件访问边界还取决于实际的 App Server 沙箱和操作系统权限。共享 `CODEX_HOME` 和按 Agent 设置 `cwd` 本身只定义存储与工作位置。

Agent ID 必须可作为单个本地路径段，工作目录必须与按 ID 计算的路径一致。规范化数据根目录，验证目标为目录，拒绝越界路径、符号链接重定向与错误映射。创建 Agent 时生成目录和数据库记录，数据库写入失败时清理本次新建的空目录。

对话附件保存在 Agent 工作目录的 `.minrag/uploads/`，每个附件使用随机 ID 保存原件和同名 `.json` 元数据。图片按 `localImage` 输入项交给 App Server，其他文件在回合文本中附带相对路径，由 Agent 按需读取。单个附件最多 10 MiB，每条消息最多 8 个；服务端校验附件归属、路径边界、普通文件和大小。用户消息保留 `📎 文件名` 作为展示记录。

Agent 绑定的知识库以目录链接保存在 `.minrag/knowledge/`，与上传附件分开。链接目录内的 `INDEX.md` 由服务端生成，只包含授权知识库的文件清单；回合输入只附加简短索引说明，不再默认注入知识库全文。

### 6.3 队列、持久化和流

- 每个会话独立 FIFO；同一会话的回合严格串行，不同会话可并行。OpenAI 兼容接口的临时请求按 Agent 串行。每个 Agent 同时最多执行 20 个回合，全局最多同时执行 100 个回合。进程内原子登记任务并保存 `agent_runs` 台账，每个 Agent 与全局的排队及运行总容量均为 500，超出返回 `429`。
- 同一 Agent 的并发会话共享工作目录和全局 `CODEX_HOME`，命令、文件写入及项目状态可能互相影响；需要强隔离时拆分为不同 Agent。
- 工作区发送消息时选择现有会话，首次发送可先创建应用会话。入队后开始执行，重新验证 Agent、目录、会话与模型，保存用户消息，再调用 App Server。成功后在同一事务中写入 assistant 消息与 run 结束状态。
- 应用 SSE 使用 `data: <JSON>\n\n`，JSON 包含 `id`、`state` 与可选 `delta`、`text`、`error`、`reasoning_delta`、`reasoning`、`step`、`steps`。推理摘要和工具步骤仅用于当前运行过程展示，不写入消息记录，刷新后以持久消息为准。状态为 `queued`、`running`、`completed`、`failed` 或 `cancelled`。执行期间发送心跳，终态后发送 `data: [DONE]`。应用内 SSE 断开后任务继续执行，刷新后可重新查询消息与活动任务。
- 取消对运行上下文生效，终止相关子进程。服务重启后将未完成任务标记为中断，保留已保存的消息，用户可以继续原会话。App Server 历史存在时从对应 thread 恢复，恢复失败时保留应用历史并反馈错误。

## 7. 知识库与文件转换

- 知识库是用户拥有的本地资源，不存在共享、专属或外部目录等分类。知识库根节点和子目录统一存放在 `knowledge_bases` 目录树中，Agent 通过 `agent_knowledge_bases` 绑定根节点或某个目录节点，归属链、知识库状态及关联关系均由服务端判断。
- 文件目录为 `minragdatadir/users/<userID>/knowledge_bases/<knowledgeBaseID>/`。原件按文件 ID 保存在所属目录对应的物理子目录中，逻辑文件名 `name` 用于展示和下载。`knowledge_files` 元数据包括 `id`、`knowledge_base_id`、`user_id`、`name`、`description`、`relative_path`、`converted_path`、`content_hash`、`size`、`media_type`、`conversion_status`、`converter_version`、`conversion_error`、`uploaded_by`、`created_at`、`updated_at`。
- 每文件最多 100 MiB，每库最多 100 个文件，拒绝空文件和同名文件。普通文件校验 UTF-8 文本。配置 MarkItDown 后支持 `.docx`、`.xlsx`、`.pptx`，用临时文件调用转换器，30 秒超时，读取最多 100 MiB 有效 UTF-8 Markdown，保存原件和 `<fileID>.md`。转换失败返回 `422`，转换程序缺失返回 `503`。
- 通过受数据根目录约束的文件操作访问文件。文件列表只返回授权元数据，下载按文件 ID 取原件，删除记录并清理原件及副本。目录支持重命名和递归删除，重命名同步文件相对路径与 Agent 链接；上传写入失败时清理本次写入，防止留下半条记录。
- Agent 绑定且启用的知识库目录以目录链接挂载到 Agent 工作目录的 `.minrag/knowledge/<知识库名称>[-<目录路径>]/`，生成 `INDEX.md` 列出绑定目录及其子目录中的文件，由 Agent 按需读取。Windows 使用无需管理员权限的 junction，其他平台使用目录符号链接；重名目录追加知识库 ID 后缀。绑定、解绑、改名、归档、目录删除及每次回合执行前同步链接，解绑或归档后移除。链接不可用时回退为文本注入：优先读取已转换的 Markdown，单文件最多 16 KiB，合计约 64 KiB，保留来源标识并按数据处理。目录链接让 Agent 对知识库文件具备与 Agent 进程相同的文件权限，默认 `danger-full-access` 部署需自行限制沙箱或做好知识库备份。

## 8. HTTP 启动顺序

1. 解析数据库配置路径，准备 `minragdatadir` 并连接已初始化的库。
2. 读取 `settings.id = 'default-setting'`，检查 JWT 密钥长度与 Codex 可执行路径，并将未结束任务标记为中断。
3. 使用 `server_port`、`base_path`、`max_request_body_size` 与固定 Keep-Alive 初始化 Hertz，注册业务路由及只读静态资源路由。
4. `GET /`、`HEAD /` 以及 `/login`、`/agents`、`/agents/:id`、`/knowledge`、`/knowledge/:id`、`/api-keys` 提供 `minragdatadir/front/index.html`，HTML 使用 `Cache-Control: no-cache`，并按 `base_path` 注入 `<base href>`，使页面路由可直接访问和刷新。`assets/:file` 只提供构建目录中合法的静态文件，哈希资源可长时缓存。构建产物缺失时首页返回 `503`，模型或 App Server 配置缺失时由对应任务入口明确反馈。
5. 资产、接口与部署子路径同源。默认访问 `http://localhost:738/`，自定义 `base_path` 使用对应的带尾斜杠入口。诊断工作区“无法启动对话”时先检查 turn 接口 HTTP 状态、后端 `message`、可执行文件路径、Agent 工作目录、模型启用状态和 Responses 服务配置。

## 9. Web 前端规范

### 9.1 工程与构建

- 从空目录开始时，在项目根目录运行 `npm create vite@latest --yes -- front --template react-ts --no-interactive` 生成 React + TypeScript 骨架。模板生成器与依赖均使用执行命令时的最新稳定版。也可通过 `npx shadcn@latest init --template vite --base radix --preset nova --name front --no-monorepo` 生成骨架，该命令会从 GitHub 获取模板。`nova` 是 CLI 的预设名，组件样式名为 `radix-nova`。
- 在 `front` 建立 React + TypeScript Vite 项目，前端入口为 `index.html` 和 `src/main.tsx`。配置 TypeScript 和 Vite 的 `@/* → src/*` 别名。保存 `package.json`、`package-lock.json`、`components.json`、Vite 和 TypeScript 配置。`build` 命令为 `tsc -b && vite build`，`lint` 命令为 `eslint .`。
- `components.json` 使用 `style: "radix-nova"`、`rsc: false`、`tsx: true`、`iconLibrary: "lucide"`，Tailwind 入口 `src/index.css`、`baseColor: "neutral"`、`cssVariables: true`。别名 `ui`、`components`、`utils`、`lib`、`hooks` 分别指向 `@/components/ui`、`@/components`、`@/lib/utils`、`@/lib`、`@/hooks`。Vite 载入 React 插件与 `@tailwindcss/vite`，CSS 引入 Tailwind、`shadcn/tailwind.css`、`tw-animate-css` 与 Geist。
- 在 `front` 配好上述项目后，用如下命令生成组件，CLI 使用执行时的最新稳定版。组件文件放在 `src/components/ui`。第一次安装使用 `npm install` 产出锁文件，提交锁文件。后续构建使用 `npm ci`。

```powershell
npx shadcn@latest add alert avatar badge button card command dialog dropdown-menu empty field input input-group item label popover scroll-area select separator sheet sonner tabs textarea tooltip
npx shadcn@latest add message bubble message-scroller attachment checkbox trace collapsible
```

- `vite.config.ts` 使用 `base: "./"`，`build.outDir` 指向 `../minragdatadir/front`，`emptyOutDir: true` 替换构建产物。开发服务器将 `/api` 和 `/v1` 代理到 `http://127.0.0.1:738`。部署时浏览器按当前页面路径解析 `api/v1/` 并使用同源请求，支持 `base_path`。
- 页面地址使用同源路径：`/`、`/agents`、`/agents/<agentID>`、`/knowledge`、`/knowledge/<knowledgeBaseID>`、`/api-keys` 与 `/login`，支持直接访问和刷新。服务端按 `base_path` 注入 `<base href>`，浏览器据此解析 `api/v1/` 和 `assets/` 相对地址；前端路由拦截站内导航并使用 History API 更新地址。登录后按 `minrag-token` 保存浏览器会话，启动时调用 `/auth/me` 恢复当前用户，退出时清除会话。常规 API 统一处理 JSON 响应与空体 `204`。文件上传使用 `FormData`，下载携带认证头。
- 使用 `fetch` 发带 Authorization 的 POST SSE。解析跨数据块的事件，按任务 ID 合并流式草稿，完成后以持久消息为准。错误先显示后端 `message`，后端缺少说明时补 HTTP 状态。请求失败时保留输入并允许重试。
- 浏览器 UI 验证脚本位于 `front/tests/chat-ui.mjs`，覆盖回复逐步增长、连续发送后输入区可见和页面运行错误。运行前先启动服务，并临时安装最新稳定版 `playwright-core`：`npm --prefix front install --no-save playwright-core@latest`，然后执行 `npm --prefix front run test:ui`。

### 9.2 界面与交互

- **淡白色、精致且统一**。全局 `color-scheme: light`。页面底色、卡片与弹层、侧栏均使用 `#ffffff`，主文字使用深石板色（`oklch(0.129 0.042 264.695)`），边框使用浅灰（`oklch(0.929 0.013 255.508)`），操作强调色使用深石板色（`oklch(0.208 0.042 265.755)`），与 shadcn-admin 的中性 slate 配色一致。全局单一主色，统一间距、圆角、边框、文字层级和焦点反馈。字体使用 Geist Variable，中文依次回退到苹方和微软雅黑。
- 按钮、表单、输入、弹窗、下拉、标签页、卡片、提示、确认及空状态均复用 shadcn/ui。业务布局组合这些组件。移动端用 Sheet 导航和单列布局，桌面用侧栏和内容区。可见控件应有明确用途，统一提供载入、空列表、错误和禁用反馈。
- 登录页提供账号、密码和表单反馈。总览提供 Agent 和知识库快捷入口。智能体列表支持创建、设置和归档，点击卡片上半部分可直接进入工作区；创建与设置使用相同字段：名称、系统提示词、模型和知识库关联。智能体列表、知识库列表和知识库文件列表按创建时间倒序、每页 10 条从数据库分页查询，滚动到底部自动加载下一页，搜索由服务端匹配。知识库关联使用可搜索的下拉多选，可选择整个知识库或其中某个目录，已选项以标签展示，适配知识库较多的情况。Agent 工作区为对话界面，包含会话列表、对话区和输入区；对话区右上角提供当前会话的重命名与删除操作，删除会话前需要二次确认。知识库支持创建、编辑名称与简介说明、归档；点击知识库卡片进入 `/knowledge/<knowledgeBaseID>` 二级页面，以 Windows 资源管理器形式展示知识库根节点、左侧目录树、面包屑和当前目录的文件夹与文件。左侧目录树按创建时间倒序每页 10 条滚动加载；右侧文件夹与文件按创建时间倒序混合分页、每页 10 条滚动加载。支持新建、编辑（名称和简介说明）、删除文件夹，以及编辑、上传、下载和删除文件。API 密钥页支持创建、一次性复制和撤销，列表按创建时间倒序每页 10 条滚动加载。
- 聊天支持从工作区直接发送首条消息，显示已发送消息、流式回复、进行中状态及错误。输入区提供附件和图片按钮、待发送附件预览与移除、拖入或粘贴图片，附件随回合提交。不同会话可同时发送，每个会话独立维护流式草稿、思考摘要、工具步骤与取消状态；同一会话的回合仍按顺序执行。刷新后读取数据库消息。消息按每页 20 条加载，滚动到顶部或点击“加载更早的消息”时使用游标异步加载更早历史并保持滚动位置。任务查询与取消使用第 5.2 节接口。键盘焦点、发送状态和移动端输入区均纳入验收。对话区参照主流大模型聊天界面：内容居中并限制宽度，助手消息带头像且以无气泡正文展示，用户消息使用右侧气泡，日期分隔使用小标签，消息时间显示到秒，输入区为居中的圆角组合框。对话区使用 shadcn AI Elements 的 `MessageScroller`、`Message`、`Bubble`、`Trace` 与 `InputGroup`；收到增量事件时即时追加，App Server 只返回终态文本时按终态文本渐进展示。助手消息和流式草稿使用 Streamdown 渲染 GFM Markdown（按 shadcn AI Elements 的 `MessageResponse` 模式封装为 `front/src/components/ui/message-response.tsx`），用户消息保留纯文本；`index.css` 引入 `streamdown/styles.css`，并用相对自身位置的 `@source "../node_modules/streamdown/dist/*.js"` 扫描 Streamdown 生成的工具类。这些类若未编译，代码块的复制和下载按钮会继承 `pointer-events: none` 而无法点击。思考摘要和工具步骤使用 `Trace` 折叠展示，仅保留当前运行过程，刷新后以数据库消息为准；思考摘要、工具步骤和助手输出文本按事件到达顺序编入同一条运行时间线，体现思考、输出与命令执行的先后关系。

## 10. 安装、构建与启动

以下命令从项目根目录执行，数据库使用 SQLite，Windows 使用已安装的独立 App Server。

```powershell
sqlite3 .\minragdatadir\minrag.db ".bail on" ".read minragdatadir/minrag.sql"
& .\minragdatadir\codex-app-server\codex-app-server-x86_64-pc-windows-msvc.exe --version
npm --prefix front ci
npm --prefix front run build
go run .
```

初始化 PostgreSQL 时使用 `psql -d minrag -v ON_ERROR_STOP=1 -f minragdatadir/minrag.pgsql.sql`，并在 `config.yaml` 的 `database` 节点填入对应数据源。模型改动可在数据库中查询 `models.id = 'default-model'` 后更新 `model_name`、`base_url`、`api_key`。设置改动更新 `settings.id = 'default-setting'`，按第 3.3 节的生效方式操作。

Docker 部署从已构建的前端产物打包，运行目录为 `/app`。容器内的 `minragdatadir` 使用持久卷，包含初始化数据库、连接配置、前端产物和平台对应的 Codex 程序。Linux App Server 及可选 MarkItDown 路径通过 `settings` 配置。

## 11. 验收

| 验收项 | 通过条件 |
| --- | --- |
| 全新安装 | SQLite 和 PostgreSQL 分别执行自己的初始化 SQL，表和种子齐全。修改设置、默认模型或管理员密码后重复执行 SQL，修改仍有效 |
| 连接配置 | 默认从 `minragdatadir/config.yaml` 读取 `database`。文件缺失时使用 SQLite 默认连接。自定义配置路径和连接字段可生效，错误的 YAML 返回明确的启动错误 |
| 数据库写法 | Go SQL 使用 Finder，主表、联表与子查询均引用表名常量，动态值使用占位符绑定。新增记录使用 zorm 结构体插入。知识库重复关联和并发关联均只保留一行，接口返回 `204` |
| Windows 启动 | `codex_executable` 留空，约定位置的独立版可用。测试管理员登录后，创建 Agent 自动得到 `codex-app-server/agents/<agentID>` |
| 对话 | 真实 App Server 连接配置的 Responses 服务，首条消息收到增量与终态，刷新可见历史，第二条消息恢复同一 thread。验证取消、超时、服务重启和缺失配置反馈；模型支持推理时展示思考摘要，工具步骤按状态展示 |
| Agent 隔离 | 两个 Agent 目录和会话独立；同一会话任务按序，不同会话及不同 Agent 可并发。验证单 Agent 20 个、全局 100 个执行上限和 500 个排队容量。用两个用户验证跨用户 API 及越界文件访问被拒绝。单独验证实际 App Server 沙箱限制其他 Agent 路径的读取与写入 |
| Agent 配置 | 创建和修改 Agent 时保存名称、系统提示词与模型，工作目录按 Agent ID 生成；归档后不再出现在列表中，历史会话和文件仍保留 |
| 数据目录 | 创建两个 Agent 时各自获得正确的工作目录。目录归属和规范化路径检查有效，越界路径及符号链接重定向均被拒绝 |
| 知识库 | 验证创建、改名、归档、多级目录、目录名称与简介说明编辑、递归删除、文件名称与简介说明编辑、上传和下载，文件保存在本地数据目录对应子目录。Office 文件生成 Markdown。验证上传大小限制、转换失败、越权下载与文本注入上限。知识库卡片可进入 `/knowledge/<knowledgeBaseID>` 二级页面，目录树、面包屑和文件夹导航正常，直接访问和刷新可用。左侧目录树和右侧文件夹/文件混合列表均按创建时间倒序每页 10 条滚动加载。知识库或目录绑定后在 Agent 的 `.minrag/knowledge/` 生成目录链接和 `INDEX.md`，Codex 能读取绑定目录及其子目录中的文件；改名、归档、解绑、重命名或删除目录后链接同步更新或移除。链接不可用时回退到文本注入。重复和并发关联只保留一行 |
| 兼容 API | 用应用 API Key 请求模型列表和含历史的非流式及 SSE 聊天。无效 key、非法字段和越权 Agent 被拒绝 |
| 前端 | 首页与自定义路径加载正常，产物为 `minragdatadir/front/index.html` 和 `assets/`。浅色和 shadcn 组件在桌面、移动端及系统深色偏好下保持一致。智能体列表的新建和设置使用相同字段并可保存名称、提示词、模型和知识库关联；工作区标题显示当前会话名称，能发消息，错误可读 |
| 工程 | `go test ./...`、`go vet ./...`、`npm --prefix front run lint` 和 `npm --prefix front run build` 通过 |

协议联调使用临时 SQLite 与本地 Responses 测试服务，验证 Codex 初始化、thread 续接、流式事件、取消及 Agent 文件隔离。部署时再用目标模型配置运行端到端测试。
