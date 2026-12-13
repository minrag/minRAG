CREATE TABLE IF NOT EXISTS users (
 id TEXT NOT NULL PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 system_role TEXT NOT NULL CHECK (system_role IN ('admin', 'user')),
 status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (0, 1)), created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
);
-- 默认测试管理员，登录邮箱 admin@admin.com，密码 admin
-- 正式部署前请替换此测试密码。重复执行脚本会保留已有账号。
INSERT INTO users (id, email, password_hash, system_role, status, created_at)
VALUES ('admin', 'admin@admin.com', '$argon2id$v=19$m=65536,t=3,p=2$mzDK3zRHSmn0Xv26ejrAdw$9Ame+DWVcZZDvZHXEmA082GkoOOCdFQEWjCrVPZ1X5g', 'admin', 1, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS api_keys (
 id TEXT NOT NULL PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), key_hash TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL, last_used_at TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '',
 revoked_at TEXT NOT NULL DEFAULT '', created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
);
CREATE TABLE IF NOT EXISTS models (
 id TEXT NOT NULL PRIMARY KEY, user_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL UNIQUE, model_name TEXT NOT NULL,
 base_url TEXT NOT NULL DEFAULT '', api_key TEXT NOT NULL DEFAULT '',
 reasoning_effort TEXT NOT NULL DEFAULT '', service_tier TEXT NOT NULL DEFAULT '', status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (0, 1))
);
CREATE TABLE IF NOT EXISTS settings (
 id TEXT NOT NULL PRIMARY KEY CHECK (id = 'default-setting'), server_port TEXT NOT NULL DEFAULT ':738',
 timeout INTEGER NOT NULL DEFAULT 7200,
 jwt_secret TEXT NOT NULL DEFAULT 'QsxHGq.+e}UZcgH*we5QdkDW>e!=UFhS',
 base_path TEXT NOT NULL DEFAULT '/', proxy TEXT NOT NULL DEFAULT '',
 max_request_body_size INTEGER NOT NULL DEFAULT 125829120,
 codex_executable TEXT NOT NULL DEFAULT '', codex_standalone BOOLEAN NOT NULL DEFAULT TRUE,
 markitdown TEXT NOT NULL DEFAULT '', app_server_version TEXT NOT NULL DEFAULT '', codex_home TEXT NOT NULL,
 model_id TEXT NOT NULL DEFAULT '',
 approval_policy TEXT NOT NULL DEFAULT 'never', sandbox_policy TEXT NOT NULL DEFAULT 'danger-full-access',
 network_access BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO models (id, user_id, name, model_name, base_url, api_key, reasoning_effort)
VALUES ('default-model', '', '全局默认模型', 'DeepSeek-V4.1-Flash-1017', 'https://api.moark.com/v1', '', 'high')
ON CONFLICT (id) DO NOTHING;
INSERT INTO settings (id, server_port, timeout, jwt_secret, base_path, proxy, max_request_body_size,
 codex_executable, codex_standalone, markitdown, app_server_version, codex_home, model_id, approval_policy, sandbox_policy, network_access)
VALUES ('default-setting', ':738', 7200, 'QsxHGq.+e}UZcgH*we5QdkDW>e!=UFhS', '/', '', 125829120,
 '', TRUE, '', '', 'minragdatadir/codex-app-server/codex-home', 'default-model', 'never', 'danger-full-access', TRUE)
ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS agents (
 id TEXT NOT NULL PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
 instructions TEXT NOT NULL DEFAULT '', root_path TEXT NOT NULL UNIQUE,
 model_id TEXT NOT NULL DEFAULT '', status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (0, 1)),
 created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
 UNIQUE (id, user_id)
);
CREATE TABLE IF NOT EXISTS knowledge_bases (
 id TEXT NOT NULL PRIMARY KEY, root_id TEXT NOT NULL, parent_id TEXT NOT NULL DEFAULT '',
 user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '', root_path TEXT NOT NULL DEFAULT '',
 status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (0, 1)), created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
 UNIQUE (id, user_id), UNIQUE (user_id, parent_id, name),
 FOREIGN KEY (root_id, user_id) REFERENCES knowledge_bases(id, user_id)
);
CREATE TABLE IF NOT EXISTS knowledge_files (
 id TEXT NOT NULL PRIMARY KEY, knowledge_base_id TEXT NOT NULL, user_id TEXT NOT NULL,
 name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', relative_path TEXT NOT NULL,
 converted_path TEXT NOT NULL DEFAULT '', content_hash TEXT NOT NULL, size BIGINT NOT NULL,
 media_type TEXT NOT NULL, conversion_status TEXT NOT NULL, converter_version TEXT NOT NULL DEFAULT '',
 conversion_error TEXT NOT NULL DEFAULT '', uploaded_by TEXT NOT NULL,
 created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
 FOREIGN KEY (knowledge_base_id, user_id) REFERENCES knowledge_bases(id, user_id)
);
CREATE TABLE IF NOT EXISTS agent_knowledge_bases (
 agent_id TEXT NOT NULL, knowledge_base_id TEXT NOT NULL, folder_id TEXT NOT NULL, user_id TEXT NOT NULL,
 created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, PRIMARY KEY (agent_id, knowledge_base_id, folder_id),
 FOREIGN KEY (agent_id, user_id) REFERENCES agents(id, user_id),
 FOREIGN KEY (knowledge_base_id, user_id) REFERENCES knowledge_bases(id, user_id)
);
CREATE TABLE IF NOT EXISTS conversations (
 id TEXT NOT NULL PRIMARY KEY, agent_id TEXT NOT NULL, user_id TEXT NOT NULL,
 app_server_thread_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (0, 1)),
 FOREIGN KEY (agent_id, user_id) REFERENCES agents(id, user_id), UNIQUE (id, agent_id)
);
CREATE TABLE IF NOT EXISTS messages (
 id TEXT NOT NULL PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
 user_id TEXT NOT NULL DEFAULT '', app_server_item_id TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, content TEXT NOT NULL, created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_runs (
 id TEXT NOT NULL PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id), conversation_id TEXT NOT NULL DEFAULT '',
 user_id TEXT NOT NULL DEFAULT '', api_request_id TEXT NOT NULL DEFAULT '', app_server_thread_id TEXT NOT NULL DEFAULT '', app_server_turn_id TEXT NOT NULL DEFAULT '',
 model_id TEXT NOT NULL DEFAULT '', status INTEGER NOT NULL CHECK (status IN (0, 1)), created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
 started_at TEXT NOT NULL DEFAULT '', finished_at TEXT NOT NULL DEFAULT '', error_summary TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS agents_owner_idx ON agents(user_id, status);
CREATE INDEX IF NOT EXISTS knowledge_bases_owner_idx ON knowledge_bases(user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_bases_root_path_idx ON knowledge_bases(root_path) WHERE parent_id = '';
CREATE INDEX IF NOT EXISTS knowledge_bases_tree_idx ON knowledge_bases(root_id, parent_id, name);
CREATE INDEX IF NOT EXISTS knowledge_files_kb_idx ON knowledge_files(knowledge_base_id, name);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS agent_runs_fifo_idx ON agent_runs(agent_id, status, created_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_thread_id_idx ON conversations(app_server_thread_id) WHERE app_server_thread_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS agent_runs_request_id_idx ON agent_runs(api_request_id) WHERE api_request_id <> '';
