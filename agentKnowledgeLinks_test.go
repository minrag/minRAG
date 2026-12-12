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
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSanitizeKnowledgeLinkName(t *testing.T) {
	tests := []struct {
		name string
		want string
	}{
		{name: "读取测试", want: "读取测试"},
		{name: " a/b\\c ", want: "a-b-c"},
		{name: "...", want: ""},
		{name: "INDEX.md", want: "INDEX.md-kb"},
		{name: strings.Repeat("长", 80), want: strings.Repeat("长", 60)},
	}
	for _, test := range tests {
		if got := sanitizeKnowledgeLinkName(test.name); got != test.want {
			t.Fatalf("sanitizeKnowledgeLinkName(%q) = %q, want %q", test.name, got, test.want)
		}
	}
}

func TestKnowledgeLinkNamesUnique(t *testing.T) {
	knowledgeBases := []KnowledgeBase{
		{Id: "kb-00000001", Name: "产品文档"},
		{Id: "kb-00000002", Name: "产品文档"},
		{Id: "kb-00000003", Name: "INDEX.md"},
	}
	names := knowledgeLinkNames(knowledgeBases)
	if len(names) != len(knowledgeBases) {
		t.Fatalf("names length = %d", len(names))
	}
	seen := map[string]bool{}
	for _, kb := range knowledgeBases {
		name := names[kb.Id]
		if name == "" {
			t.Fatalf("empty link name for %s", kb.Id)
		}
		if seen[name] {
			t.Fatalf("duplicate link name %q", name)
		}
		seen[name] = true
	}
	if names["kb-00000001"] == names["kb-00000002"] {
		t.Fatal("duplicate knowledge base names were not disambiguated")
	}
}

func TestCreateAndRemoveKnowledgeDirLink(t *testing.T) {
	base := t.TempDir()
	target := filepath.Join(base, "知识库 & 测试")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(base, "产品 文档")
	if err := createKnowledgeDirLink(target, link); err != nil {
		t.Fatalf("createKnowledgeDirLink: %v", err)
	}
	got, ok := knowledgeLinkTarget(link)
	if !ok || !samePath(got, target) {
		t.Fatalf("link target = %q, %v, want %q", got, ok, target)
	}
	content, err := os.ReadFile(filepath.Join(link, "a.txt"))
	if err != nil || string(content) != "hello" {
		t.Fatalf("read through link = %q, %v", content, err)
	}
	if err := removeKnowledgeEntry(link); err != nil {
		t.Fatalf("removeKnowledgeEntry: %v", err)
	}
	if _, err := os.Stat(link); !os.IsNotExist(err) {
		t.Fatalf("link still exists: %v", err)
	}
	if _, err := os.Stat(filepath.Join(target, "a.txt")); err != nil {
		t.Fatalf("target was removed: %v", err)
	}
}

func TestEnsureRealDirRejectsLink(t *testing.T) {
	base := t.TempDir()
	target := filepath.Join(base, "target")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(base, "link")
	if err := createKnowledgeDirLink(target, link); err != nil {
		t.Fatalf("createKnowledgeDirLink: %v", err)
	}
	if err := ensureRealDir(link); err == nil {
		t.Fatal("ensureRealDir accepted a directory link")
	}
}

func TestBuildAgentKnowledgeIndex(t *testing.T) {
	knowledgeBases := []KnowledgeBase{
		{
			Id:   "kb1",
			Name: "读取测试",
			Files: KnowledgeFiles{Items: []KnowledgeFile{
				{Id: "f1", Name: "readme.txt", RelativePath: "f1.txt"},
				{Id: "f2", Name: "doc.docx", RelativePath: "f2.docx", ConvertedPath: "f2.md"},
			}},
		},
	}
	names := map[string]string{"kb1": "读取测试"}
	index := buildAgentKnowledgeIndex(knowledgeBases, names, map[string]bool{"kb1": true})
	for _, want := range []string{"读取测试", ".minrag/knowledge/读取测试/", "f1.txt", "f2.md", "转换后的 Markdown"} {
		if !strings.Contains(index, want) {
			t.Fatalf("index missing %q:\n%s", want, index)
		}
	}
	if !utf8.ValidString(index) {
		t.Fatal("index is not valid UTF-8")
	}
}
