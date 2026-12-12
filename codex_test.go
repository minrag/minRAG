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
	"strings"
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

// fakeReasoningResponsesServer 启动本地 Responses API,先返回推理摘要再返回文本
func fakeReasoningResponsesServer(t *testing.T, reasoning string, text string) *httptest.Server {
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
			"id": "resp_reasoning", "object": "response", "created_at": time.Now().Unix(),
			"model": "test-model", "status": "in_progress", "output": []interface{}{},
		}
		writeEvent("response.created", map[string]interface{}{"type": "response.created", "response": base})

		reasoningItem := map[string]interface{}{"id": "rs_test", "type": "reasoning", "summary": []interface{}{}}
		writeEvent("response.output_item.added", map[string]interface{}{"type": "response.output_item.added", "output_index": 0, "item": reasoningItem})
		writeEvent("response.reasoning_summary_part.added", map[string]interface{}{
			"type": "response.reasoning_summary_part.added", "item_id": "rs_test", "output_index": 0,
			"summary_index": 0, "part": map[string]interface{}{"type": "summary_text", "text": ""},
		})
		for _, chunk := range splitChunks(reasoning, 4) {
			writeEvent("response.reasoning_summary_text.delta", map[string]interface{}{
				"type": "response.reasoning_summary_text.delta", "item_id": "rs_test", "output_index": 0,
				"summary_index": 0, "delta": chunk,
			})
		}
		writeEvent("response.reasoning_summary_text.done", map[string]interface{}{
			"type": "response.reasoning_summary_text.done", "item_id": "rs_test", "output_index": 0,
			"summary_index": 0, "text": reasoning,
		})
		writeEvent("response.reasoning_summary_part.done", map[string]interface{}{
			"type": "response.reasoning_summary_part.done", "item_id": "rs_test", "output_index": 0,
			"summary_index": 0, "part": map[string]interface{}{"type": "summary_text", "text": reasoning},
		})
		doneReasoning := map[string]interface{}{
			"id": "rs_test", "type": "reasoning",
			"summary": []interface{}{map[string]interface{}{"type": "summary_text", "text": reasoning}},
		}
		writeEvent("response.output_item.done", map[string]interface{}{"type": "response.output_item.done", "output_index": 0, "item": doneReasoning})

		message := map[string]interface{}{"id": "msg_test", "type": "message", "role": "assistant", "status": "in_progress", "content": []interface{}{}}
		writeEvent("response.output_item.added", map[string]interface{}{"type": "response.output_item.added", "output_index": 1, "item": message})
		writeEvent("response.content_part.added", map[string]interface{}{
			"type": "response.content_part.added", "item_id": "msg_test", "output_index": 1, "content_index": 0,
			"part": map[string]interface{}{"type": "output_text", "text": ""},
		})
		for _, chunk := range splitChunks(text, 5) {
			writeEvent("response.output_text.delta", map[string]interface{}{
				"type": "response.output_text.delta", "item_id": "msg_test", "output_index": 1, "content_index": 0, "delta": chunk,
			})
		}
		writeEvent("response.output_text.done", map[string]interface{}{
			"type": "response.output_text.done", "item_id": "msg_test", "output_index": 1, "content_index": 0, "text": text,
		})
		part := map[string]interface{}{"type": "output_text", "text": text}
		writeEvent("response.content_part.done", map[string]interface{}{
			"type": "response.content_part.done", "item_id": "msg_test", "output_index": 1, "content_index": 0, "part": part,
		})
		doneMessage := map[string]interface{}{"id": "msg_test", "type": "message", "role": "assistant", "status": "completed", "content": []interface{}{part}}
		writeEvent("response.output_item.done", map[string]interface{}{"type": "response.output_item.done", "output_index": 1, "item": doneMessage})
		final := map[string]interface{}{
			"id": "resp_reasoning", "object": "response", "created_at": time.Now().Unix(), "model": "test-model",
			"status": "completed", "output": []interface{}{doneReasoning, doneMessage},
			"usage": map[string]interface{}{"input_tokens": 1, "output_tokens": 1, "total_tokens": 2},
		}
		writeEvent("response.completed", map[string]interface{}{"type": "response.completed", "response": final})
	}))
}

// TestRunCodexTurnReasoningIntegration 验证推理摘要和最终回答都能被解析
func TestRunCodexTurnReasoningIntegration(t *testing.T) {
	if testing.Short() {
		t.Skip("short mode")
	}
	if runtime.GOOS != "windows" {
		t.Skip("integration test requires the bundled Windows App Server")
	}
	if !pathExist(codexServerExecutable()) {
		t.Skip("bundled App Server not found")
	}

	server := fakeReasoningResponsesServer(t, "先分析再回答", "答案是 4")
	defer server.Close()

	var reasoningDelta strings.Builder
	var reasoningFull string
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	result, err := runCodexTurn(ctx, codexTurnRequest{
		Executable: codexServerExecutable(),
		Standalone: true,
		CodexHome:  t.TempDir(),
		Cwd:        t.TempDir(),
		Model: Model{
			ModelName: "test-model",
			BaseUrl:   server.URL + "/v1",
		},
		Instructions: "你是测试助手",
		Input:        "1+3 等于多少",
		Timeout:      90 * time.Second,
		OnReasoningDelta: func(delta string) {
			reasoningDelta.WriteString(delta)
		},
		OnReasoning: func(text string) {
			reasoningFull = text
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "答案是 4" {
		t.Fatalf("回复异常: %q", result.Text)
	}
	if reasoningDelta.Len() == 0 {
		t.Fatal("未收到推理增量")
	}
	if !strings.Contains(reasoningFull, "先分析再回答") {
		t.Fatalf("推理摘要异常: %q", reasoningFull)
	}
}

// TestCodexStepFromItem 验证工具步骤提取与状态映射
func TestCodexStepFromItem(t *testing.T) {
	zero := 0
	one := 1
	command := codexItem{
		Type: "commandExecution", Id: "c1", Command: "dir",
		AggregatedOutput: "a.txt", ExitCode: &zero, Status: "completed",
	}
	step, ok := codexStepFromItem(command, codexStepStatus(command, true))
	if !ok || step.Title != "执行命令" || step.Status != "completed" {
		t.Fatalf("命令步骤异常: %+v ok=%v", step, ok)
	}
	if !strings.Contains(step.Detail, "dir") || !strings.Contains(step.Detail, "a.txt") {
		t.Fatalf("命令详情异常: %q", step.Detail)
	}

	failed := command
	failed.ExitCode = &one
	if status := codexStepStatus(failed, true); status != "failed" {
		t.Fatalf("失败状态异常: %q", status)
	}
	running := command
	running.Status = "inProgress"
	if status := codexStepStatus(running, false); status != "running" {
		t.Fatalf("运行状态异常: %q", status)
	}

	search := codexItem{Type: "webSearch", Id: "s1", Query: "minRAG"}
	step, ok = codexStepFromItem(search, "running")
	if !ok || step.Title != "联网搜索" || step.Detail != "minRAG" {
		t.Fatalf("搜索步骤异常: %+v", step)
	}

	for _, itemType := range []string{"agentMessage", "reasoning", "userMessage", ""} {
		if _, ok := codexStepFromItem(codexItem{Type: itemType, Id: "x"}, "running"); ok {
			t.Fatalf("消息类型不应作为步骤: %s", itemType)
		}
	}
}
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
