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
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

// agentIDReg Agent ID 必须可作为单个本地路径段
var agentIDReg = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// codexAgentsAbsDir Agent 工作目录根目录的绝对路径
var codexAgentsAbsDir string

// initAgentDirectories 初始化 Agent 工作目录根目录
func initAgentDirectories() error {
	abs, err := filepath.Abs(filepath.Clean(codexAgentsDir))
	if err != nil {
		return err
	}
	codexAgentsAbsDir = abs
	if err := os.MkdirAll(abs, 0o755); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Join(codexAgentsAbsDir, "..", "codex-home"), 0o755); err != nil {
		return err
	}
	removeLegacyAgentSkills()
	return nil
}

// removeLegacyAgentSkills 清理旧版本写入的 Agent 系统 Skill 目录
func removeLegacyAgentSkills() {
	entries, err := os.ReadDir(codexAgentsAbsDir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		_ = os.RemoveAll(filepath.Join(codexAgentsAbsDir, entry.Name(), ".codex", "skills", "minrag-agent"))
	}
}

// validateAgentID 校验 Agent ID 是否为单个安全路径段
func validateAgentID(agentId string) error {
	if !agentIDReg.MatchString(agentId) {
		return errors.New("Agent ID 非法")
	}
	return nil
}

// agentRootRelativePath Agent 工作目录相对 minragdatadir 的路径
func agentRootRelativePath(agentId string) string {
	return filepath.ToSlash(filepath.Join("codex-app-server", "agents", agentId))
}

// createAgentDirectory 创建 Agent 工作目录
func createAgentDirectory(agentId string) (string, error) {
	if err := validateAgentID(agentId); err != nil {
		return "", err
	}
	dir := filepath.Join(codexAgentsAbsDir, agentId)
	if err := os.Mkdir(dir, 0o755); err != nil {
		return "", fmt.Errorf("创建 Agent 工作目录失败: %w", err)
	}
	return dir, nil
}

// removeAgentDirectory 清理刚创建的空目录
func removeAgentDirectory(agentId string) {
	if err := validateAgentID(agentId); err != nil {
		return
	}
	_ = os.Remove(filepath.Join(codexAgentsAbsDir, agentId))
}

// agentAbsoluteDir 将 agent.root_path 转换为已校验的绝对路径
func agentAbsoluteDir(agent Agent) (string, error) {
	if err := validateAgentID(agent.Id); err != nil {
		return "", err
	}
	datadirAbs, err := filepath.Abs(filepath.Clean(datadir))
	if err != nil {
		return "", err
	}
	abs := filepath.Clean(filepath.Join(datadirAbs, filepath.FromSlash(agent.RootPath)))
	expected := filepath.Join(codexAgentsAbsDir, agent.Id)
	if !samePath(abs, expected) {
		return "", errors.New("Agent 工作目录映射不一致")
	}
	info, err := os.Lstat(abs)
	if err != nil {
		return "", fmt.Errorf("Agent 工作目录不可用: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("Agent 工作目录不能是符号链接")
	}
	if _, err := os.Readlink(abs); err == nil {
		return "", errors.New("Agent 工作目录不能是目录链接")
	}
	if !info.IsDir() {
		return "", errors.New("Agent 工作目录不是目录")
	}
	return abs, nil
}

// samePath 比较路径,Windows 忽略大小写
func samePath(left string, right string) bool {
	left = filepath.Clean(left)
	right = filepath.Clean(right)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}
