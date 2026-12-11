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

import "testing"

// TestValidateAgentID 验证 Agent ID 路径段校验
func TestValidateAgentID(t *testing.T) {
	valid := []string{"agent1", "20261211", "a_b-c", "A1"}
	for _, id := range valid {
		if err := validateAgentID(id); err != nil {
			t.Fatalf("合法 Agent ID 被拒绝: %s", id)
		}
	}
	invalid := []string{"", ".", "..", "a/b", `a\b`, "a..b/../c", "带中文", "with space"}
	for _, id := range invalid {
		if err := validateAgentID(id); err == nil {
			t.Fatalf("非法 Agent ID 未被拒绝: %s", id)
		}
	}
}

// TestAgentAbsoluteDirRejectsMismatch 验证工作目录映射与越界路径校验
func TestAgentAbsoluteDirRejectsMismatch(t *testing.T) {
	agent := Agent{Id: "agent1", RootPath: "codex-app-server/agents/agent1"}
	// 映射不一致时必须在访问文件系统前拒绝
	agent.RootPath = "codex-app-server/agents/../../etc"
	if _, err := agentAbsoluteDir(agent); err == nil {
		t.Fatal("越界的 Agent 目录未被拒绝")
	}
	agent.Id = "../agent1"
	if _, err := agentAbsoluteDir(agent); err == nil {
		t.Fatal("非法 Agent ID 未被拒绝")
	}
}

// TestSamePath 验证路径比较
func TestSamePath(t *testing.T) {
	if !samePath("minragdatadir/codex-app-server/agents/a", "minragdatadir/codex-app-server/agents/a/") {
		t.Fatal("同一路径比较失败")
	}
	if samePath("minragdatadir/a", "minragdatadir/b") {
		t.Fatal("不同路径不应相等")
	}
}
