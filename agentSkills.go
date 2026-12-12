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
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"
)

const (
	// agentSkillDirName Agent 专属 skill 的目录名
	agentSkillDirName = "minrag-agent"
	// maxAgentSkillSize Agent Skill 内容上限
	maxAgentSkillSize = 64 << 10
)

// agentSkillFileMu 串行写入 Agent Skill 文件
var agentSkillFileMu sync.Mutex

// normalizeAgentSkill 校验 Agent Skill 内容
func normalizeAgentSkill(value string) (string, error) {
	value = strings.TrimSpace(value)
	if len(value) > maxAgentSkillSize {
		return "", errors.New("Agent Skill 不能超过 64KiB")
	}
	if !utf8.ValidString(value) {
		return "", errors.New("Agent Skill 不是有效的 UTF-8 文本")
	}
	return value, nil
}

// agentSkillFileContent 生成带 frontmatter 的 SKILL.md
func agentSkillFileContent(skill string) string {
	skill = strings.TrimSpace(skill)
	if skill == "" {
		return ""
	}
	var builder strings.Builder
	builder.WriteString("---\n")
	builder.WriteString("name: " + agentSkillDirName + "\n")
	builder.WriteString("description: Agent-specific skill instructions from minRAG.\n")
	builder.WriteString("---\n\n")
	builder.WriteString(skill)
	builder.WriteString("\n")
	return builder.String()
}

// writeAgentSkillFile 写入或移除 Agent 工作目录下的 SKILL.md
func writeAgentSkillFile(agentDir string, skill string) error {
	agentSkillFileMu.Lock()
	defer agentSkillFileMu.Unlock()
	skillDir := filepath.Join(agentDir, ".codex", "skills", agentSkillDirName)
	if strings.TrimSpace(skill) == "" {
		return os.RemoveAll(skillDir)
	}
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(agentSkillFileContent(skill)), 0o644)
}

// syncAgentSkillFile 按 Agent 当前配置同步 SKILL.md
func syncAgentSkillFile(agent Agent) error {
	dir, err := agentAbsoluteDir(agent)
	if err != nil {
		return err
	}
	return writeAgentSkillFile(dir, agent.Skill)
}
