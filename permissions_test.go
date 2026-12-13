// Copyright (c) 2025 minRAG Authors.
//
// This file is part of minRAG.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses>.

package main

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// TestOwnershipScopedQueries 验证资源查询只命中当前用户拥有的数据
func TestOwnershipScopedQueries(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "permissions.db")
	if err := os.WriteFile(dbPath, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	schema, err := os.ReadFile(filepath.Join("minragdatadir", "minrag.sql"))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(string(schema)); err != nil {
		t.Fatal(err)
	}
	if err := raw.Close(); err != nil {
		t.Fatal(err)
	}

	cfg := defaultDatabaseConfig()
	cfg.DSN = "file:" + filepath.ToSlash(dbPath) + "?mode=rw&_foreign_keys=on&_busy_timeout=5000"
	cfg.MaxOpenConns = 1
	cfg.MaxIdleConns = 1
	if err := initDBDao(cfg); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = dbDao.CloseDB()
		dbDao = nil
	}()

	if _, err := execInsert(ctx, &User{
		Id: "user-permissions", Email: "permissions@example.com", PasswordHash: "hash",
		SystemRole: "user", Status: 1, CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Agent{
		Id: "agent-admin", UserId: "admin", Name: "admin agent",
		RootPath: "permissions/agent-admin", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Agent{
		Id: "agent-user", UserId: "user-permissions", Name: "user agent",
		RootPath: "permissions/agent-user", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &KnowledgeBase{
		Id: "kb-admin", RootId: "kb-admin", UserId: "admin", Name: "admin kb",
		RootPath: "permissions/kb-admin", Status: 1, CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &KnowledgeBase{
		Id: "kb-user", RootId: "kb-user", UserId: "user-permissions", Name: "user kb",
		RootPath: "permissions/kb-user", Status: 1, CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Conversation{
		Id: "conversation-admin", AgentId: "agent-admin", UserId: "admin",
		Title: "admin conversation", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &ApiKey{
		Id: "key-admin", UserId: "admin", KeyHash: "hash-admin", Name: "admin key",
		CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &AgentRun{
		Id: "run-admin", AgentId: "agent-admin", UserId: "admin",
		ConversationId: "conversation-admin", Status: 1, CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Message{
		Id: "message-admin", ConversationId: "conversation-admin", UserId: "admin",
		Role: "user", Content: "hello", CreatedAt: nowDBTime(),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Model{
		Id: "model-global", UserId: "", Name: "global model", ModelName: "global-model",
		BaseUrl: "https://example.com/v1", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Model{
		Id: "model-user", UserId: "user-permissions", Name: "user model", ModelName: "user-model",
		BaseUrl: "https://example.com/v1", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := execInsert(ctx, &Model{
		Id: "model-admin", UserId: "admin", Name: "admin model", ModelName: "admin-model",
		BaseUrl: "https://example.com/v1", Status: 1,
	}); err != nil {
		t.Fatal(err)
	}

	if _, err := findAgentForUser(ctx, "agent-user", "admin"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户 Agent 查询未被拒绝: %v", err)
	}
	if agent, err := findAgentForUser(ctx, "agent-admin", "admin"); err != nil || agent.Id != "agent-admin" {
		t.Fatalf("本人 Agent 查询失败: %v", err)
	}
	if _, err := findKnowledgeBaseForUser(ctx, "kb-user", "admin"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户知识库查询未被拒绝: %v", err)
	}
	if kb, err := findKnowledgeBaseForUser(ctx, "kb-admin", "admin"); err != nil || kb.Id != "kb-admin" {
		t.Fatalf("本人知识库查询失败: %v", err)
	}
	if _, err := findConversationForUser(ctx, "conversation-admin", "agent-admin", "user-permissions"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户会话查询未被拒绝: %v", err)
	}
	if conversation, err := findConversationForUser(ctx, "conversation-admin", "agent-admin", "admin"); err != nil || conversation.Id != "conversation-admin" {
		t.Fatalf("本人会话查询失败: %v", err)
	}
	if _, err := findApiKeyForUser(ctx, "key-admin", "user-permissions"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户 API Key 查询未被拒绝: %v", err)
	}
	if apiKey, err := findApiKeyForUser(ctx, "key-admin", "admin"); err != nil || apiKey.Id != "key-admin" {
		t.Fatalf("本人 API Key 查询失败: %v", err)
	}
	if _, err := findRunForUser(ctx, "run-admin", "agent-admin", "user-permissions"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户任务查询未被拒绝: %v", err)
	}
	if run, err := findRunForUser(ctx, "run-admin", "agent-admin", "admin"); err != nil || run.Id != "run-admin" {
		t.Fatalf("本人任务查询失败: %v", err)
	}
	if runs, err := listActiveRuns(ctx, "conversation-admin", "user-permissions"); err != nil || len(runs) != 0 {
		t.Fatalf("跨用户活动任务查询未被过滤: %v %d", err, len(runs))
	}
	if runs, err := listActiveRuns(ctx, "conversation-admin", "admin"); err != nil || len(runs) != 1 {
		t.Fatalf("本人活动任务查询失败: %v %d", err, len(runs))
	}
	if _, err := findModelForUser(ctx, "model-admin", "user-permissions"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户模型查询未被拒绝: %v", err)
	}
	if _, err := findModelForUser(ctx, "model-user", "admin"); !errors.Is(err, errResourceNotFound) {
		t.Fatalf("跨用户模型查询未被拒绝: %v", err)
	}
	if model, err := findModelForUser(ctx, "model-user", "user-permissions"); err != nil || model.Id != "model-user" {
		t.Fatalf("本人模型查询失败: %v", err)
	}
	if model, err := findModelForUser(ctx, "model-global", "user-permissions"); err != nil || model.Id != "model-global" {
		t.Fatalf("部署级共享模型查询失败: %v", err)
	}
}
