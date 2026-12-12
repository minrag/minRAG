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
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"time"
)

// maxSSEBlockSize 单个 SSE 事件块的大小上限,超过后不再尝试补丁
const maxSSEBlockSize = 4 << 20

// responsesProxy 为 Responses 事件字段不完整的模型服务做本机兼容转换.
// 部分网关的 response.output_item.added 缺少 content 字段, App Server 会丢弃后续增量.
type responsesProxy struct {
	server   *http.Server
	listener net.Listener
}

// startResponsesProxy 启动仅监听回环地址的兼容代理,返回代理实例和给 App Server 使用的基址
func startResponsesProxy(baseURL string) (*responsesProxy, string, error) {
	target, err := url.Parse(baseURL)
	if err != nil || target.Scheme == "" || target.Host == "" {
		return nil, "", errors.New("模型 base_url 无法用于兼容代理")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, "", err
	}

	proxy := &httputil.ReverseProxy{
		Director: func(req *http.Request) {
			req.URL.Scheme = target.Scheme
			req.URL.Host = target.Host
			req.Host = target.Host
			req.Header.Del("Accept-Encoding")
		},
		Transport: &http.Transport{
			Proxy:               http.ProxyFromEnvironment,
			DisableCompression:  true,
			ForceAttemptHTTP2:   true,
			MaxIdleConns:        16,
			IdleConnTimeout:     90 * time.Second,
			TLSHandshakeTimeout: 15 * time.Second,
		},
		FlushInterval:  -1,
		ModifyResponse: patchResponsesStream,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, proxyErr error) {
			FuncLogError(r.Context(), proxyErr)
			http.Error(w, "model upstream unavailable", http.StatusBadGateway)
		},
	}
	server := &http.Server{Handler: proxy, ReadHeaderTimeout: 15 * time.Second}
	go func() {
		_ = server.Serve(listener)
	}()

	localBase := "http://" + listener.Addr().String() + strings.TrimRight(target.Path, "/")
	return &responsesProxy{server: server, listener: listener}, localBase, nil
}

// Close 关闭代理和已建立的连接
func (p *responsesProxy) Close() {
	if p == nil || p.server == nil {
		return
	}
	_ = p.server.Close()
}

// patchResponsesStream 包装 SSE 响应体,在转发过程中补齐缺失字段
func patchResponsesStream(resp *http.Response) error {
	if resp == nil || !strings.Contains(resp.Header.Get("Content-Type"), "text/event-stream") {
		return nil
	}
	source := resp.Body
	reader, writer := io.Pipe()
	resp.Body = &proxyStreamBody{reader: reader, source: source}
	// 补丁后的长度与原响应不同, 必须改用分块传输
	resp.Header.Del("Content-Length")
	resp.ContentLength = -1
	go func() {
		defer writer.Close()
		patchSSEStream(source, writer)
	}()
	return nil
}

// proxyStreamBody 关闭管道并释放上游响应体
type proxyStreamBody struct {
	reader *io.PipeReader
	source io.Closer
	once   sync.Once
	err    error
}

func (b *proxyStreamBody) Read(p []byte) (int, error) {
	return b.reader.Read(p)
}

func (b *proxyStreamBody) Close() error {
	b.once.Do(func() {
		_ = b.reader.Close()
		if b.source != nil {
			b.err = b.source.Close()
		}
	})
	return b.err
}

// patchSSEStream 按事件块读取 SSE,补丁后立即写给客户端
func patchSSEStream(src io.Reader, dst io.Writer) {
	reader := bufio.NewReaderSize(src, 64*1024)
	var block bytes.Buffer
	for {
		line, err := reader.ReadString('\n')
		if len(line) > 0 {
			if line == "\n" || line == "\r\n" {
				if block.Len() > 0 {
					if _, writeErr := dst.Write(patchSSEBlock(block.Bytes())); writeErr != nil {
						return
					}
					block.Reset()
				}
				if _, writeErr := io.WriteString(dst, line); writeErr != nil {
					return
				}
			} else if block.Len() < maxSSEBlockSize {
				block.WriteString(line)
			} else {
				if _, writeErr := dst.Write(block.Bytes()); writeErr != nil {
					return
				}
				block.Reset()
				if _, writeErr := io.WriteString(dst, line); writeErr != nil {
					return
				}
			}
		}
		if err != nil {
			if block.Len() > 0 {
				_, _ = dst.Write(patchSSEBlock(block.Bytes()))
			}
			return
		}
	}
}

// patchSSEBlock 解析一个事件块,补齐 Responses 事件缺失字段
func patchSSEBlock(block []byte) []byte {
	lines := strings.Split(string(block), "\n")
	event := ""
	dataIndex := -1
	dataLines := make([]string, 0, 1)
	for index, line := range lines {
		trimmed := strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(trimmed, "event:") {
			event = strings.TrimSpace(strings.TrimPrefix(trimmed, "event:"))
		}
		if strings.HasPrefix(trimmed, "data:") {
			if dataIndex < 0 {
				dataIndex = index
			}
			value := strings.TrimPrefix(trimmed, "data:")
			value = strings.TrimPrefix(value, " ")
			dataLines = append(dataLines, value)
		}
	}
	if dataIndex < 0 || len(dataLines) == 0 {
		return block
	}

	original := []byte(strings.Join(dataLines, "\n"))
	patched := patchSSEEvent(event, original)
	if bytes.Equal(patched, original) {
		return block
	}

	var builder strings.Builder
	inserted := false
	for _, line := range lines {
		trimmed := strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(trimmed, "data:") {
			if !inserted {
				builder.WriteString("data: ")
				builder.Write(patched)
				builder.WriteString("\n")
				inserted = true
			}
			continue
		}
		builder.WriteString(line)
		builder.WriteString("\n")
	}
	return []byte(strings.TrimSuffix(builder.String(), "\n"))
}

// patchSSEEvent 补齐单条 Responses 事件缺失的字段
func patchSSEEvent(event string, data []byte) []byte {
	var payload map[string]json.RawMessage
	if json.Unmarshal(data, &payload) != nil {
		return data
	}
	if event == "" {
		_ = json.Unmarshal(payload["type"], &event)
	}
	switch event {
	case "response.output_item.added":
		var item map[string]json.RawMessage
		if json.Unmarshal(payload["item"], &item) != nil {
			return data
		}
		var itemType string
		if json.Unmarshal(item["type"], &itemType) != nil {
			return data
		}
		switch itemType {
		case "message":
			if _, exists := item["content"]; exists {
				return data
			}
			item["content"] = json.RawMessage("[]")
		case "reasoning":
			if _, exists := item["summary"]; exists {
				return data
			}
			item["summary"] = json.RawMessage("[]")
		default:
			return data
		}
		itemRaw, err := json.Marshal(item)
		if err != nil {
			return data
		}
		payload["item"] = itemRaw
	case "response.output_text.done":
		if _, exists := payload["text"]; exists {
			return data
		}
		delta, exists := payload["delta"]
		if !exists {
			return data
		}
		payload["text"] = delta
	default:
		return data
	}
	patched, err := json.Marshal(payload)
	if err != nil {
		return data
	}
	return patched
}
