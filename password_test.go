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

// seedPasswordHash 初始化 SQL 中写入的 Argon2id 哈希
const seedPasswordHash = "$argon2id$v=19$m=65536,t=3,p=2$gNLsc4PoOAY2v8o8Cfu3xA$K9/r0X+JRWCJLx3qZW2g8bhwuWIlc0NOybtbAMQm8fY"

// TestVerifySeedPassword 验证初始化 SQL 中的管理员密码
func TestVerifySeedPassword(t *testing.T) {
	if !verifyPassword("minRAG-Test-Admin!", seedPasswordHash) {
		t.Fatal("初始化 SQL 中的管理员密码校验失败")
	}
	if verifyPassword("wrong-password", seedPasswordHash) {
		t.Fatal("错误密码不应通过校验")
	}
}

// TestHashAndVerifyPassword 验证密码哈希生成与校验
func TestHashAndVerifyPassword(t *testing.T) {
	hashed, err := hashPassword("minrag-password")
	if err != nil {
		t.Fatal(err)
	}
	if !verifyPassword("minrag-password", hashed) {
		t.Fatal("密码哈希校验失败")
	}
	if verifyPassword("minrag-password-2", hashed) {
		t.Fatal("错误密码不应通过校验")
	}
}

// TestVerifyMalformedHash 验证异常哈希不会通过校验
func TestVerifyMalformedHash(t *testing.T) {
	cases := []string{
		"",
		"$argon2id$v=19$m=65536,t=3,p=2$onlysalt",
		"$argon2i$v=19$m=65536,t=3,p=2$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=0,t=3,p=2$c2FsdA$aGFzaA",
		"not-a-hash",
	}
	for _, value := range cases {
		if verifyPassword("password", value) {
			t.Fatalf("异常哈希不应通过校验: %s", value)
		}
	}
}
