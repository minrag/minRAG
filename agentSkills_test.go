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
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestNormalizeAgentSkill 验证 Skill 内容校验
func TestNormalizeAgentSkill(t *testing.T) {
	got, err := normalizeAgentSkill("  Use short answers.  ")
	if err != nil || got != "Use short answers." {
		t.Fatalf("normalizeAgentSkill 异常: %q %v", got, err)
	}
	if _, err := normalizeAgentSkill(strings.Repeat("a", maxAgentSkillSize+1)); err == nil {
		t.Fatal("超长 Skill 未被拒绝")
	}
}

// TestWriteAgentSkillFile 验证 SKILL.md 写入与移除
func TestWriteAgentSkillFile(t *testing.T) {
	agentDir := t.TempDir()
	if err := writeAgentSkillFile(agentDir, "Use concise answers."); err != nil {
		t.Fatal(err)
	}
	skillPath := filepath.Join(agentDir, ".codex", "skills", agentSkillDirName, "SKILL.md")
	data, err := os.ReadFile(skillPath)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	if !strings.Contains(text, "name: minrag-agent") || !strings.Contains(text, "Use concise answers.") {
		t.Fatalf("SKILL.md 内容异常: %s", text)
	}

	if err := writeAgentSkillFile(agentDir, "   "); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(agentDir, ".codex", "skills", agentSkillDirName)); !os.IsNotExist(err) {
		t.Fatal("空 Skill 未清理目录")
	}
}
