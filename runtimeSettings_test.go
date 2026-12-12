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
	"net/http"
	"net/url"
	"strings"
	"testing"
)

// TestNormalizeApprovalPolicy 验证审批策略校验
func TestNormalizeApprovalPolicy(t *testing.T) {
	cases := map[string]string{
		"":        "never",
		"never":   "never",
		" NEVER ": "never",
	}
	for input, want := range cases {
		got, err := normalizeApprovalPolicy(input)
		if err != nil || got != want {
			t.Fatalf("normalizeApprovalPolicy(%q)=%q,%v want %q", input, got, err, want)
		}
	}
	if _, err := normalizeApprovalPolicy("on-request"); err == nil {
		t.Fatal("不支持的审批策略未被拒绝")
	}
}

// TestNormalizeSandboxPolicy 验证沙箱策略校验与规范化
func TestNormalizeSandboxPolicy(t *testing.T) {
	cases := map[string]string{
		"":                   "read-only",
		"read-only":          "read-only",
		"readOnly":           "read-only",
		"workspace-write":    "workspace-write",
		"workspaceWrite":     "workspace-write",
		"danger-full-access": "danger-full-access",
		"dangerFullAccess":   "danger-full-access",
	}
	for input, want := range cases {
		got, err := normalizeSandboxPolicy(input)
		if err != nil || got != want {
			t.Fatalf("normalizeSandboxPolicy(%q)=%q,%v want %q", input, got, err, want)
		}
	}
	if _, err := normalizeSandboxPolicy("full"); err == nil {
		t.Fatal("不支持的沙箱策略未被拒绝")
	}
}

// TestParseProxyURL 验证全局代理地址解析
func TestParseProxyURL(t *testing.T) {
	cases := []struct {
		input      string
		wantNil    bool
		wantErr    bool
		wantScheme string
	}{
		{"", true, false, ""},
		{"127.0.0.1:7890", false, false, "http"},
		{"http://proxy.local:8080", false, false, "http"},
		{"https://proxy.local:8443", false, false, "https"},
		{"socks5://127.0.0.1:1080", false, false, "socks5"},
		{"ftp://proxy.local:21", false, true, ""},
		{"http://", false, true, ""},
	}
	for _, item := range cases {
		parsed, err := parseProxyURL(item.input)
		if item.wantErr {
			if err == nil {
				t.Fatalf("parseProxyURL(%q) 应返回错误", item.input)
			}
			continue
		}
		if err != nil {
			t.Fatalf("parseProxyURL(%q) 错误: %v", item.input, err)
		}
		if item.wantNil {
			if parsed != nil {
				t.Fatalf("parseProxyURL(%q) 应为 nil", item.input)
			}
			continue
		}
		if parsed == nil || parsed.Scheme != item.wantScheme {
			t.Fatalf("parseProxyURL(%q)=%+v want scheme %q", item.input, parsed, item.wantScheme)
		}
	}
}

// TestProxyEnvironmentAndRequest 验证代理环境变量和本机绕过
func TestProxyEnvironmentAndRequest(t *testing.T) {
	oldProxy := configuredProxyURL
	defer func() {
		configuredProxyURL = oldProxy
	}()

	proxyURL, err := url.Parse("http://127.0.0.1:7890")
	if err != nil {
		t.Fatal(err)
	}
	configuredProxyURL = proxyURL

	env := proxyEnvironment()
	joined := strings.Join(env, "\n")
	for _, expected := range []string{"HTTP_PROXY=http://127.0.0.1:7890", "HTTPS_PROXY=http://127.0.0.1:7890", "NO_PROXY="} {
		if !strings.Contains(joined, expected) {
			t.Fatalf("代理环境缺少 %s: %v", expected, env)
		}
	}
	if !strings.Contains(joined, "127.0.0.1") || !strings.Contains(joined, "localhost") {
		t.Fatalf("NO_PROXY 未包含本机地址: %v", env)
	}

	request, _ := http.NewRequest(http.MethodGet, "https://example.com/v1/responses", nil)
	got, err := proxyForRequest(request)
	if err != nil || got == nil || got.String() != proxyURL.String() {
		t.Fatalf("外部请求代理异常: %+v %v", got, err)
	}
	loopback, _ := http.NewRequest(http.MethodGet, "http://127.0.0.1:3001/v1/responses", nil)
	got, err = proxyForRequest(loopback)
	if err != nil || got != nil {
		t.Fatalf("本机请求不应走代理: %+v %v", got, err)
	}

	replaced := appendProxyEnvironment([]string{"HTTP_PROXY=http://old", "PATH=/bin"})
	count := 0
	for _, item := range replaced {
		if strings.HasPrefix(item, "HTTP_PROXY=") {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("HTTP_PROXY 未正确替换: %v", replaced)
	}
	if !strings.Contains(strings.Join(replaced, "\n"), "PATH=/bin") {
		t.Fatalf("普通环境变量被丢弃: %v", replaced)
	}
}
func TestCodexPolicies(t *testing.T) {
	oldApproval := settings.ApprovalPolicy
	oldSandbox := settings.SandboxPolicy
	oldNetworkAccess := settings.NetworkAccess
	defer func() {
		settings.ApprovalPolicy = oldApproval
		settings.SandboxPolicy = oldSandbox
		settings.NetworkAccess = oldNetworkAccess
	}()

	settings.ApprovalPolicy = ""
	settings.SandboxPolicy = ""
	settings.NetworkAccess = true
	if got := codexApprovalPolicy(); got != "never" {
		t.Fatalf("默认审批策略异常: %q", got)
	}
	if got := codexSandboxPolicy()["type"]; got != "readOnly" {
		t.Fatalf("默认沙箱策略异常: %v", got)
	}

	settings.SandboxPolicy = "workspace-write"
	if got := codexSandboxPolicy()["type"]; got != "workspaceWrite" {
		t.Fatalf("workspace-write 映射异常: %v", got)
	}
	settings.SandboxPolicy = "danger-full-access"
	policy := codexSandboxPolicy()
	if got := policy["type"]; got != "dangerFullAccess" {
		t.Fatalf("danger-full-access 映射异常: %v", got)
	}
	if got := policy["networkAccess"]; got != true {
		t.Fatalf("网络访问应为 true: %v", got)
	}
	settings.NetworkAccess = false
	if got := codexSandboxPolicy()["networkAccess"]; got != false {
		t.Fatalf("网络访问应为 false: %v", got)
	}
	settings.ApprovalPolicy = "never"
	if got := codexApprovalPolicy(); got != "never" {
		t.Fatalf("审批策略异常: %q", got)
	}
}
