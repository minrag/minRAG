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
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestPatchSSEEventAddsMessageContent 补齐 output_item.added 缺失的 content
func TestPatchSSEEventAddsMessageContent(t *testing.T) {
	data := []byte(`{"type":"response.output_item.added","item":{"type":"message","id":"m1","status":"in_progress","role":"assistant"},"output_index":0}`)
	patched := patchSSEEvent("response.output_item.added", data)
	if !bytes.Contains(patched, []byte(`"content":[]`)) {
		t.Fatalf("未补齐 content: %s", patched)
	}

	compliant := []byte(`{"type":"response.output_item.added","item":{"type":"message","id":"m1","content":[]}}`)
	if !bytes.Equal(patchSSEEvent("response.output_item.added", compliant), compliant) {
		t.Fatal("标准事件被意外修改")
	}
}

// TestPatchSSEEventAddsReasoningSummary 补齐 reasoning item 缺失的 summary
func TestPatchSSEEventAddsReasoningSummary(t *testing.T) {
	data := []byte(`{"type":"response.output_item.added","item":{"type":"reasoning","id":"rs1","status":"in_progress"},"output_index":0}`)
	patched := patchSSEEvent("response.output_item.added", data)
	if !bytes.Contains(patched, []byte(`"summary":[]`)) {
		t.Fatalf("未补齐 summary: %s", patched)
	}

	compliant := []byte(`{"type":"response.output_item.added","item":{"type":"reasoning","id":"rs1","summary":[]}}`)
	if !bytes.Equal(patchSSEEvent("response.output_item.added", compliant), compliant) {
		t.Fatal("标准 reasoning 事件被意外修改")
	}
}

// TestPatchSSEEventAddsDoneText 补齐 output_text.done 缺失的 text
func TestPatchSSEEventAddsDoneText(t *testing.T) {
	data := []byte(`{"type":"response.output_text.done","delta":"hello","item_id":"m1"}`)
	patched := patchSSEEvent("response.output_text.done", data)
	if !bytes.Contains(patched, []byte(`"text":"hello"`)) {
		t.Fatalf("未补齐 text: %s", patched)
	}
}

// TestPatchSSEBlockRewritesDataLine 事件块只保留一行数据
func TestPatchSSEBlockRewritesDataLine(t *testing.T) {
	block := []byte("event: response.output_item.added\r\ndata: {\"type\":\"response.output_item.added\",\"item\":{\"type\":\"message\",\"id\":\"m1\"}}\r\n")
	patched := patchSSEBlock(block)
	if !bytes.Contains(patched, []byte(`"content":[]`)) {
		t.Fatalf("事件块未补齐: %s", patched)
	}
	if bytes.Count(patched, []byte("data:")) != 1 {
		t.Fatalf("数据行数量异常: %s", patched)
	}
}

// TestResponsesProxyPatchesStream 端到端验证代理转发和补丁
func TestResponsesProxyPatchesStream(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "event: response.output_item.added\ndata: {\"type\":\"response.output_item.added\",\"item\":{\"type\":\"message\",\"id\":\"m1\"}}\n\n")
		_, _ = io.WriteString(w, "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"hi\",\"item_id\":\"m1\"}\n\n")
		_, _ = io.WriteString(w, "event: response.output_text.done\ndata: {\"type\":\"response.output_text.done\",\"delta\":\"hi\",\"item_id\":\"m1\"}\n\n")
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	proxy, localBase, err := startResponsesProxy(upstream.URL + "/v1")
	if err != nil {
		t.Fatal(err)
	}
	defer proxy.Close()

	response, err := http.Post(localBase+"/responses", "application/json", strings.NewReader(`{"stream":true}`))
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = response.Body.Close()
	}()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	if !strings.Contains(text, `"content":[]`) {
		t.Fatalf("流中缺少补齐的 content: %s", text)
	}
	if !strings.Contains(text, `"text":"hi"`) {
		t.Fatalf("流中缺少补齐的 text: %s", text)
	}
	if !strings.Contains(text, "data: [DONE]") {
		t.Fatalf("流未正常结束: %s", text)
	}
}
