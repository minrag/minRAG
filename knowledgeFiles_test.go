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
	"testing"
)

// TestKnowledgeFolderPaths 验证目录路径和子树计算
func TestKnowledgeFolderPaths(t *testing.T) {
	nodes := []KnowledgeBase{
		{Id: "root", Name: "知识库"},
		{Id: "f1", ParentId: "root", Name: "产品资料"},
		{Id: "f2", ParentId: "f1", Name: "手册"},
		{Id: "f3", ParentId: "root", Name: "其他"},
	}
	paths := knowledgeNodePaths(nodes)
	if paths["root"] != "" || paths["f1"] != "产品资料" || paths["f2"] != "产品资料/手册" || paths["f3"] != "其他" {
		t.Fatalf("目录路径异常: %+v", paths)
	}
	allowed := knowledgeAllowedFolderIds(nodes, "root", "f1")
	if !allowed["f1"] || !allowed["f2"] || allowed["f3"] {
		t.Fatalf("子目录集合异常: %+v", allowed)
	}
	rootAllowed := knowledgeAllowedFolderIds(nodes, "root", "")
	if !rootAllowed["root"] || !rootAllowed["f1"] || !rootAllowed["f2"] || !rootAllowed["f3"] {
		t.Fatalf("根知识库集合异常: %+v", rootAllowed)
	}
}

// TestReplaceKnowledgePathPrefix 验证目录重命名时文件路径前缀替换
func TestReplaceKnowledgePathPrefix(t *testing.T) {
	cases := []struct {
		value   string
		oldPath string
		newPath string
		want    string
	}{
		{"产品/手册/f.txt", "产品", "产品资料", "产品资料/手册/f.txt"},
		{"产品/手册/f.txt", "产品/手册", "产品/指南", "产品/指南/f.txt"},
		{"其它/f.txt", "产品", "产品资料", "其它/f.txt"},
		{"", "产品", "产品资料", ""},
	}
	for _, test := range cases {
		if got := replaceKnowledgePathPrefix(test.value, test.oldPath, test.newPath); got != test.want {
			t.Fatalf("replaceKnowledgePathPrefix(%q, %q, %q) = %q, want %q", test.value, test.oldPath, test.newPath, got, test.want)
		}
	}
}

// TestNormalizeKnowledgeFolderName 验证目录名校验
func TestNormalizeKnowledgeFolderName(t *testing.T) {
	if name, err := normalizeKnowledgeFolderName(" 产品资料 "); err != nil || name != "产品资料" {
		t.Fatalf("目录名规范化失败: %q %v", name, err)
	}
	for _, invalid := range []string{"", ".", "..", "a/b", "a\\b", "a?b", "a.", "a\x01b"} {
		if _, err := normalizeKnowledgeFolderName(invalid); err == nil {
			t.Fatalf("非法目录名未被拒绝: %q", invalid)
		}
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
