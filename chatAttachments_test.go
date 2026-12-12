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

func TestChatAttachmentLifecycle(t *testing.T) {
	agentDir := t.TempDir()
	attachment, err := saveChatAttachment(agentDir, "测试 文件.txt", "text/plain", []byte("你好"))
	if err != nil {
		t.Fatalf("save attachment: %v", err)
	}
	if attachment.Name != "测试 文件.txt" || attachment.Image {
		t.Fatalf("unexpected attachment metadata: %+v", attachment)
	}
	if !strings.HasPrefix(attachment.Path, chatUploadsRelativeDir+"/") {
		t.Fatalf("unexpected relative path: %s", attachment.Path)
	}

	loaded, err := loadChatAttachment(agentDir, attachment.Id)
	if err != nil {
		t.Fatalf("load attachment: %v", err)
	}
	if loaded.Path != attachment.Path || loaded.Size != attachment.Size {
		t.Fatalf("loaded attachment mismatch: %+v", loaded)
	}

	display := buildChatAttachmentDisplay("看一下", []chatAttachment{loaded})
	if !strings.Contains(display, "看一下") || !strings.Contains(display, "📎 测试 文件.txt") {
		t.Fatalf("unexpected display content: %q", display)
	}
	input := buildChatAttachmentInput("看一下", []chatAttachment{loaded})
	if !strings.Contains(input, loaded.Path) {
		t.Fatalf("attachment path missing from input: %q", input)
	}

	if _, err := chatAttachmentAbsolutePath(agentDir, "../outside.txt"); err == nil {
		t.Fatal("expected path traversal to be rejected")
	}

	if err := deleteChatAttachment(agentDir, attachment.Id); err != nil {
		t.Fatalf("delete attachment: %v", err)
	}
	if _, err := loadChatAttachment(agentDir, attachment.Id); err == nil {
		t.Fatal("expected deleted attachment to be unavailable")
	}
}

func TestChatImageDetection(t *testing.T) {
	if !isChatImage("photo.png", "application/octet-stream") {
		t.Fatal("expected png extension to be treated as image")
	}
	if !isChatImage("photo", "image/jpeg") {
		t.Fatal("expected jpeg media type to be treated as image")
	}
	if isChatImage("notes.txt", "text/plain") {
		t.Fatal("expected text file not to be treated as image")
	}
}
