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
	"encoding/json"
	"testing"
)

// TestKnowledgeFilesJSON 验证文件集合的 JSON 编解码
func TestKnowledgeFilesJSON(t *testing.T) {
	files := KnowledgeFiles{Items: []KnowledgeFile{{Id: "f1", Name: "a.txt", Size: 3}}}
	data, err := json.Marshal(files)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != `[{"id":"f1","name":"a.txt","relative_path":"","converted_path":"","content_hash":"","size":3,"media_type":"","conversion_status":"","converter_version":"","conversion_error":"","uploaded_by":"","created_at":"","updated_at":""}]` {
		t.Fatalf("JSON 输出异常: %s", data)
	}

	var parsed KnowledgeFiles
	if err := json.Unmarshal([]byte("[]"), &parsed); err != nil {
		t.Fatal(err)
	}
	if parsed.Items == nil || len(parsed.Items) != 0 {
		t.Fatal("空数组应解析为空集合")
	}

	value, err := files.Value()
	if err != nil {
		t.Fatal(err)
	}
	if value == nil || value == "null" {
		t.Fatal("Valuer 不应返回 nil")
	}

	var scanned KnowledgeFiles
	if err := scanned.Scan(value); err != nil {
		t.Fatal(err)
	}
	if len(scanned.Items) != 1 || scanned.Items[0].Id != "f1" {
		t.Fatalf("Scan 结果异常: %+v", scanned.Items)
	}
}

// TestEmptyKnowledgeFilesValue 空集合必须序列化为 JSON 数组
func TestEmptyKnowledgeFilesValue(t *testing.T) {
	value, err := (KnowledgeFiles{}).Value()
	if err != nil {
		t.Fatal(err)
	}
	if value != "[]" {
		t.Fatalf("空集合应输出 [], got %v", value)
	}
}

// TestKnowledgeBaseRootPath 验证知识库根目录
func TestKnowledgeBaseRootPath(t *testing.T) {
	got := knowledgeBaseRootRelativePath("u1", "kb1")
	if got != "users/u1/knowledge_bases/kb1" {
		t.Fatalf("知识库目录异常: %s", got)
	}
}

// TestKnowledgeBaseAbsoluteDirRejectsTraversal 知识库目录越界必须被拒绝
func TestKnowledgeBaseAbsoluteDirRejectsTraversal(t *testing.T) {
	kb := KnowledgeBase{RootPath: "users/u1/knowledge_bases/../../../../etc"}
	if _, err := knowledgeBaseAbsoluteDir(kb); err == nil {
		t.Fatal("越界知识库目录未被拒绝")
	}
}

// TestKnowledgeFileAbsolutePathRejectsTraversal 文件路径越界必须被拒绝
func TestKnowledgeFileAbsolutePathRejectsTraversal(t *testing.T) {
	kb := KnowledgeBase{RootPath: "users/u1/knowledge_bases/kb1"}
	if _, err := knowledgeFileAbsolutePath(kb, "../other.txt"); err == nil {
		t.Fatal("越界文件路径未被拒绝")
	}
}
