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
	"strings"
	"testing"
)

// TestJWTRoundTrip 验证 JWT 签发与解析
func TestJWTRoundTrip(t *testing.T) {
	oldSecret := settings.JwtSecret
	settings.JwtSecret = strings.Repeat("s", 32)
	defer func() { settings.JwtSecret = oldSecret }()

	token, expiresAt, err := newJWTToken("user-1")
	if err != nil {
		t.Fatal(err)
	}
	if token == "" || expiresAt <= 0 {
		t.Fatal("JWT 签发结果异常")
	}
	userId, err := userIdByToken(token)
	if err != nil {
		t.Fatal(err)
	}
	if userId != "user-1" {
		t.Fatalf("JWT 用户不一致: %s", userId)
	}
}

// TestJWTInvalidToken 验证非法 JWT 被拒绝
func TestJWTInvalidToken(t *testing.T) {
	oldSecret := settings.JwtSecret
	settings.JwtSecret = strings.Repeat("s", 32)
	defer func() { settings.JwtSecret = oldSecret }()

	token, _, err := newJWTToken("user-1")
	if err != nil {
		t.Fatal(err)
	}
	// 篡改签名
	if _, err := userIdByToken(token + "x"); err == nil {
		t.Fatal("篡改后的 JWT 不应通过校验")
	}
	if _, err := userIdByToken(""); err == nil {
		t.Fatal("空 JWT 不应通过校验")
	}
}

// TestBearerToken 验证 Authorization 头解析
func TestBearerToken(t *testing.T) {
	cases := map[string]string{
		"Bearer abc":    "abc",
		"bearer abc":    "abc",
		"Basic abc":     "",
		"":              "",
		"Bearer":        "",
		"Bearer    abc": "abc",
	}
	for header, want := range cases {
		if got := bearerToken([]byte(header)); got != want {
			t.Fatalf("bearerToken(%q)=%q, want %q", header, got, want)
		}
	}
}

// TestSha256Hex 验证哈希输出长度
func TestSha256Hex(t *testing.T) {
	got := sha256Hex("minrag")
	if len(got) != 64 {
		t.Fatalf("SHA-256 十六进制长度异常: %d", len(got))
	}
}

// TestNewApiKeyPlaintext 验证 API Key 明文格式
func TestNewApiKeyPlaintext(t *testing.T) {
	plain, err := newApiKeyPlaintext()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(plain, "minrag_") || len(plain) != len("minrag_")+48 {
		t.Fatalf("API Key 格式异常: %s", plain)
	}
	second, err := newApiKeyPlaintext()
	if err != nil {
		t.Fatal(err)
	}
	if plain == second {
		t.Fatal("两次生成的 API Key 不应相同")
	}
}
