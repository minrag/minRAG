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
	"net"
	"net/http"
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

// configuredProxyURL 全局网络代理, nil 表示使用系统环境代理
var configuredProxyURL *url.URL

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

	proxyURL, err := parseProxyURL(settings.Proxy)
	if err != nil {
		return err
	}
	configuredProxyURL = proxyURL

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
		settings.MaxRequestBodySize = 120 << 20
	}
	settings.BasePath = normalizeBasePath(settings.BasePath)

	// 解析 App Server 可执行文件
	executable := strings.TrimSpace(settings.CodexExecutable)
	if executable == "" {
		candidateName := "codex-app-server"
		if runtime.GOOS == "windows" {
			candidateName += ".exe"
		}
		candidate := codexBaseDir + candidateName
		if pathExist(candidate) {
			executable = candidate
		} else if runtime.GOOS != "windows" {
			if path, err := exec.LookPath("codex"); err == nil {
				executable = path
			}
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

// parseProxyURL 解析全局网络代理设置
func parseProxyURL(value string) (*url.URL, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	if !strings.Contains(value, "://") {
		value = "http://" + value
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" {
		return nil, errors.New("settings.proxy 格式无效")
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https", "socks5":
	default:
		return nil, errors.New("settings.proxy 仅支持 http、https、socks5")
	}
	return parsed, nil
}

// proxyForRequest 返回请求应使用的代理, 本机地址不走代理
func proxyForRequest(req *http.Request) (*url.URL, error) {
	if req == nil || req.URL == nil {
		return nil, nil
	}
	if isLoopbackHost(req.URL.Hostname()) {
		return nil, nil
	}
	if configuredProxyURL != nil {
		return configuredProxyURL, nil
	}
	return http.ProxyFromEnvironment(req)
}

// isLoopbackHost 判断是否为本机地址
func isLoopbackHost(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsLoopback()
	}
	return false
}

// proxyEnvironment 返回注入子进程的代理环境变量
func proxyEnvironment() []string {
	if configuredProxyURL == nil {
		return nil
	}
	proxy := configuredProxyURL.String()
	noProxy := strings.TrimSpace(os.Getenv("NO_PROXY"))
	if noProxy == "" {
		noProxy = strings.TrimSpace(os.Getenv("no_proxy"))
	}
	entries := []string{"127.0.0.1", "localhost", "::1"}
	if noProxy != "" {
		entries = append(entries, noProxy)
	}
	joined := strings.Join(entries, ",")
	return []string{
		"HTTP_PROXY=" + proxy,
		"HTTPS_PROXY=" + proxy,
		"ALL_PROXY=" + proxy,
		"http_proxy=" + proxy,
		"https_proxy=" + proxy,
		"all_proxy=" + proxy,
		"NO_PROXY=" + joined,
		"no_proxy=" + joined,
	}
}

// appendProxyEnvironment 替换环境中的代理变量后追加全局代理配置
func appendProxyEnvironment(env []string) []string {
	if configuredProxyURL == nil {
		return env
	}
	filtered := make([]string, 0, len(env)+8)
	for _, item := range env {
		key := item
		if index := strings.IndexByte(item, '='); index >= 0 {
			key = item[:index]
		}
		switch strings.ToUpper(key) {
		case "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY":
			continue
		}
		filtered = append(filtered, item)
	}
	return append(filtered, proxyEnvironment()...)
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
func findRuntimeModel(ctx context.Context, agent Agent, userId string) (Model, error) {
	modelId := agent.ModelId
	if modelId == "" {
		modelId = settings.ModelId
	}
	if modelId == "" {
		return Model{}, errors.New("未配置模型,请设置 settings.model_id")
	}
	model, err := findModelForUser(ctx, modelId, userId)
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
