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

// TestCodexPolicies 验证回合使用的策略映射
func TestCodexPolicies(t *testing.T) {
	oldApproval := settings.ApprovalPolicy
	oldSandbox := settings.SandboxPolicy
	defer func() {
		settings.ApprovalPolicy = oldApproval
		settings.SandboxPolicy = oldSandbox
	}()

	settings.ApprovalPolicy = ""
	settings.SandboxPolicy = ""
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
	if got := policy["networkAccess"]; got != false {
		t.Fatalf("网络访问应保持关闭: %v", got)
	}
	settings.ApprovalPolicy = "never"
	if got := codexApprovalPolicy(); got != "never" {
		t.Fatalf("审批策略异常: %q", got)
	}
}
