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
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// settings 启动时读取的全局设置
var settings Setting

// codexExecutablePath 解析后的 App Server 可执行文件绝对路径,空字符串表示未配置
var codexExecutablePath string

// codexHomePath 解析后的 CODEX_HOME 绝对路径
var codexHomePath string

// markitdownPath Office 转换程序
var markitdownPath string

// initRuntimeSettings 加载并校验全局设置
func initRuntimeSettings(ctx context.Context) error {
	setting, err := findSettings(ctx)
	if err != nil {
		return err
	}
	settings = setting

	approvalPolicy, err := normalizeApprovalPolicy(settings.ApprovalPolicy)
	if err != nil {
		return err
	}
	settings.ApprovalPolicy = approvalPolicy
	sandboxPolicy, err := normalizeSandboxPolicy(settings.SandboxPolicy)
	if err != nil {
		return err
	}
	settings.SandboxPolicy = sandboxPolicy
	if sandboxPolicy != "read-only" {
		FuncLogError(ctx, fmt.Errorf("settings.sandbox_policy=%s 已放宽, 模型可以执行命令或写入文件", sandboxPolicy))
	}

	if len(settings.JwtSecret) < 32 {
		return errors.New("settings.jwt_secret 长度必须不小于 32 字节")
	}
	if strings.TrimSpace(settings.ServerPort) == "" {
		settings.ServerPort = ":738"
	}
	if settings.Timeout <= 0 {
		settings.Timeout = defaultTimeoutSeconds
	}
	if settings.MaxRequestBodySize <= 0 {
		settings.MaxRequestBodySize = 20 << 20
	}
	settings.BasePath = normalizeBasePath(settings.BasePath)

	// 解析 App Server 可执行文件
	executable := strings.TrimSpace(settings.CodexExecutable)
	if executable == "" {
		if runtime.GOOS == "windows" {
			candidate := codexBaseDir + "codex-app-server-x86_64-pc-windows-msvc.exe"
			if pathExist(candidate) {
				executable = candidate
			}
		} else if path, err := exec.LookPath("codex"); err == nil {
			executable = path
		}
	}
	if executable != "" {
		abs, err := filepath.Abs(executable)
		if err != nil {
			return fmt.Errorf("解析 codex 可执行文件路径失败: %w", err)
		}
		if !pathExist(abs) {
			return fmt.Errorf("codex 可执行文件不存在: %s", abs)
		}
		codexExecutablePath = abs
	}

	// 解析 CODEX_HOME,所有 Agent 共用同一个部署级目录
	codexHome := strings.TrimSpace(settings.CodexHome)
	if codexHome == "" {
		codexHome = defaultCodexHome
	}
	codexHomeAbs, err := filepath.Abs(codexHome)
	if err != nil {
		return fmt.Errorf("解析 codex_home 路径失败: %w", err)
	}
	if err := os.MkdirAll(codexHomeAbs, 0o755); err != nil {
		return fmt.Errorf("创建 codex_home 目录失败: %w", err)
	}
	codexHomePath = codexHomeAbs

	markitdownPath = strings.TrimSpace(settings.Markitdown)
	return nil
}

// normalizeApprovalPolicy 校验审批策略
func normalizeApprovalPolicy(value string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "never":
		return "never", nil
	default:
		return "", fmt.Errorf("settings.approval_policy 当前只支持 never")
	}
}

// normalizeSandboxPolicy 校验沙箱策略
func normalizeSandboxPolicy(value string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "read-only", "readonly":
		return "read-only", nil
	case "workspace-write", "workspacewrite":
		return "workspace-write", nil
	case "danger-full-access", "dangerfullaccess":
		return "danger-full-access", nil
	default:
		return "", fmt.Errorf("settings.sandbox_policy 不支持: %s", value)
	}
}

// normalizeBasePath 规范化基础路径
func normalizeBasePath(basePath string) string {
	basePath = strings.TrimSpace(basePath)
	if basePath == "" || basePath == "/" {
		return "/"
	}
	if !strings.HasPrefix(basePath, "/") {
		basePath = "/" + basePath
	}
	basePath = strings.TrimRight(basePath, "/")
	if basePath == "" {
		return "/"
	}
	return basePath
}

// runTimeout 回合执行超时
func runTimeout() time.Duration {
	return time.Duration(settings.Timeout) * time.Second
}

// findRuntimeModel 解析 Agent 使用模型: Agent 指定优先,否则使用全局默认模型
func findRuntimeModel(ctx context.Context, agent Agent) (Model, error) {
	modelId := agent.ModelProfileId
	if modelId == "" {
		modelId = settings.DefaultModelId
	}
	if modelId == "" {
		return Model{}, errors.New("未配置模型,请设置 settings.default_model_id")
	}
	model, err := findModelById(ctx, modelId)
	if err != nil {
		return Model{}, fmt.Errorf("模型预设 %s 不可用: %w", modelId, err)
	}
	if model.Status != 1 {
		return Model{}, fmt.Errorf("模型预设 %s 已禁用", modelId)
	}
	if err := validateModel(model); err != nil {
		return Model{}, err
	}
	return model, nil
}

// validateModel 校验模型连接参数
func validateModel(model Model) error {
	if strings.TrimSpace(model.ModelName) == "" {
		return errors.New("模型名称不能为空")
	}
	baseUrl, err := url.Parse(model.BaseUrl)
	if err != nil {
		return errors.New("模型 base_url 无法解析")
	}
	if baseUrl.Scheme != "http" && baseUrl.Scheme != "https" {
		return errors.New("模型 base_url 必须以 http:// 或 https:// 开头")
	}
	if baseUrl.Host == "" {
		return errors.New("模型 base_url 缺少有效主机")
	}
	if baseUrl.User != nil {
		return errors.New("模型 base_url 不能包含用户信息")
	}
	if baseUrl.RawQuery != "" || baseUrl.Fragment != "" {
		return errors.New("模型 base_url 不能包含查询参数或片段")
	}
	return nil
}
