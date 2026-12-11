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
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"testing"
	"time"
)

// TestTomlString 验证 TOML 字符串转义
func TestTomlString(t *testing.T) {
	cases := map[string]string{
		"simple":      `"simple"`,
		`a"b`:         `"a\"b"`,
		`a\b`:         `"a\\b"`,
		"line\nbreak": `"line\nbreak"`,
		"tab\there":   `"tab\there"`,
	}
	for input, want := range cases {
		if got := tomlString(input); got != want {
			t.Fatalf("tomlString(%q)=%q, want %q", input, got, want)
		}
	}
}

// codexServerExecutable 返回仓库内 Windows 独立版 App Server 路径
func codexServerExecutable() string {
	return codexBaseDir + "codex-app-server-x86_64-pc-windows-msvc.exe"
}

// fakeResponsesServer 启动本地 Responses API,返回固定文本
func fakeResponsesServer(t *testing.T, text string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		flusher, _ := w.(http.Flusher)
		writeEvent := func(event string, payload interface{}) {
			data, _ := json.Marshal(payload)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
			if flusher != nil {
				flusher.Flush()
			}
		}
		base := map[string]interface{}{
			"id": "resp_test", "object": "response", "created_at": time.Now().Unix(),
			"model": "test-model", "status": "in_progress", "output": []interface{}{},
		}
		writeEvent("response.created", map[string]interface{}{"type": "response.created", "response": base})
		message := map[string]interface{}{"id": "msg_test", "type": "message", "role": "assistant", "status": "in_progress", "content": []interface{}{}}
		writeEvent("response.output_item.added", map[string]interface{}{"type": "response.output_item.added", "output_index": 0, "item": message})
		writeEvent("response.content_part.added", map[string]interface{}{
			"type": "response.content_part.added", "item_id": "msg_test", "output_index": 0, "content_index": 0,
			"part": map[string]interface{}{"type": "output_text", "text": ""},
		})
		for _, chunk := range splitChunks(text, 5) {
			writeEvent("response.output_text.delta", map[string]interface{}{
				"type": "response.output_text.delta", "item_id": "msg_test", "output_index": 0, "content_index": 0, "delta": chunk,
			})
		}
		writeEvent("response.output_text.done", map[string]interface{}{
			"type": "response.output_text.done", "item_id": "msg_test", "output_index": 0, "content_index": 0, "text": text,
		})
		part := map[string]interface{}{"type": "output_text", "text": text}
		writeEvent("response.content_part.done", map[string]interface{}{
			"type": "response.content_part.done", "item_id": "msg_test", "output_index": 0, "content_index": 0, "part": part,
		})
		doneMessage := map[string]interface{}{"id": "msg_test", "type": "message", "role": "assistant", "status": "completed", "content": []interface{}{part}}
		writeEvent("response.output_item.done", map[string]interface{}{"type": "response.output_item.done", "output_index": 0, "item": doneMessage})
		final := map[string]interface{}{
			"id": "resp_test", "object": "response", "created_at": time.Now().Unix(), "model": "test-model",
			"status": "completed", "output": []interface{}{doneMessage},
			"usage": map[string]interface{}{"input_tokens": 1, "output_tokens": 1, "total_tokens": 2},
		}
		writeEvent("response.completed", map[string]interface{}{"type": "response.completed", "response": final})
	}))
}

// splitChunks 按固定长度切分文本
func splitChunks(text string, size int) []string {
	chunks := make([]string, 0)
	for len(text) > size {
		chunks = append(chunks, text[:size])
		text = text[size:]
	}
	if text != "" {
		chunks = append(chunks, text)
	}
	return chunks
}

// TestRunCodexTurnIntegration 使用真实 App Server 和本地 Responses 服务验证回合
func TestRunCodexTurnIntegration(t *testing.T) {
	if testing.Short() {
		t.Skip("short mode")
	}
	if runtime.GOOS != "windows" {
		t.Skip("integration test requires the bundled Windows App Server")
	}
	if !pathExist(codexServerExecutable()) {
		t.Skip("bundled App Server not found")
	}

	server := fakeResponsesServer(t, "integration-ok")
	defer server.Close()

	codexHome := t.TempDir()
	cwd := t.TempDir()
	var deltas []string
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	result, err := runCodexTurn(ctx, codexTurnRequest{
		Executable: codexServerExecutable(),
		Standalone: true,
		CodexHome:  codexHome,
		Cwd:        cwd,
		Model: Model{
			ModelName: "test-model",
			BaseUrl:   server.URL + "/v1",
		},
		Instructions: "你是测试助手",
		Input:        "hello",
		Timeout:      90 * time.Second,
		OnDelta: func(delta string) {
			deltas = append(deltas, delta)
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "integration-ok" {
		t.Fatalf("回复异常: %q", result.Text)
	}
	if result.ThreadID == "" || result.TurnID == "" {
		t.Fatalf("线程或回合 ID 为空: %+v", result)
	}
	if len(deltas) == 0 {
		t.Fatal("未收到流式增量")
	}
}

// TestRunCodexTurnThreadResume 验证同一线程续接
func TestRunCodexTurnThreadResume(t *testing.T) {
	if testing.Short() {
		t.Skip("short mode")
	}
	if runtime.GOOS != "windows" {
		t.Skip("integration test requires the bundled Windows App Server")
	}
	if !pathExist(codexServerExecutable()) {
		t.Skip("bundled App Server not found")
	}

	server := fakeResponsesServer(t, "resume-ok")
	defer server.Close()
	codexHome := t.TempDir()
	cwd := t.TempDir()
	model := Model{ModelName: "test-model", BaseUrl: server.URL + "/v1"}

	ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
	defer cancel()
	first, err := runCodexTurn(ctx, codexTurnRequest{
		Executable: codexServerExecutable(), Standalone: true, CodexHome: codexHome, Cwd: cwd,
		Model: model, Input: "first", Timeout: 90 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	second, err := runCodexTurn(ctx, codexTurnRequest{
		Executable: codexServerExecutable(), Standalone: true, CodexHome: codexHome, Cwd: cwd,
		Model: model, ThreadID: first.ThreadID, Input: "second", Timeout: 90 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	if second.ThreadID != first.ThreadID {
		t.Fatalf("续接线程不一致: %s != %s", second.ThreadID, first.ThreadID)
	}
	if second.Text != "resume-ok" {
		t.Fatalf("回复异常: %q", second.Text)
	}
}
