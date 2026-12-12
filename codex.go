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
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// rpcMessage App Server 的 JSON-RPC 消息
type rpcMessage struct {
	Jsonrpc string          `json:"jsonrpc"`
	Id      *int64          `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

// rpcError JSON-RPC 错误
type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// boundedBuffer 只保留最后 max 字节的线程安全缓冲区,用于收集 stderr
type boundedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
	max int
}

// Write 实现 io.Writer
func (b *boundedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.buf.Write(p)
	if b.buf.Len() > b.max {
		data := b.buf.Bytes()
		keep := append([]byte(nil), data[len(data)-b.max:]...)
		b.buf.Reset()
		b.buf.Write(keep)
	}
	return len(p), nil
}

// String 返回内容
func (b *boundedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// codexClient 单个回合的 App Server 子进程客户端
type codexClient struct {
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	writeMu   sync.Mutex
	pendingMu sync.Mutex
	pending   map[int64]chan rpcMessage
	nextID    int64
	notifyCh  chan rpcMessage
	dead      chan struct{}
	deadOnce  sync.Once
	readErrMu sync.Mutex
	readErr   error
	stderr    *boundedBuffer
	stopOnce  sync.Once
}

// codexTurnRequest 一个回合的请求参数
type codexTurnRequest struct {
	Executable   string
	Standalone   bool
	CodexHome    string
	Cwd          string
	Model        Model
	Instructions string
	ThreadID     string
	Input        string
	Timeout      time.Duration
	OnDelta      func(string)
}

// codexTurnResult 一个回合的结果
type codexTurnResult struct {
	ThreadID string
	TurnID   string
	ItemID   string
	Text     string
}

// tomlString 按 TOML 基本字符串转义
func tomlString(value string) string {
	var builder strings.Builder
	builder.WriteByte('"')
	for _, r := range value {
		switch r {
		case '\\':
			builder.WriteString(`\\`)
		case '"':
			builder.WriteString(`\"`)
		case '\n':
			builder.WriteString(`\n`)
		case '\r':
			builder.WriteString(`\r`)
		case '\t':
			builder.WriteString(`\t`)
		default:
			if r < 0x20 {
				builder.WriteString(fmt.Sprintf(`\u%04X`, r))
			} else {
				builder.WriteRune(r)
			}
		}
	}
	builder.WriteByte('"')
	return builder.String()
}

// startCodexClient 启动 App Server 子进程
func startCodexClient(req codexTurnRequest) (*codexClient, error) {
	if req.Executable == "" {
		return nil, errors.New("未配置 Codex App Server 可执行文件")
	}
	// 子进程的工作目录是 Agent 目录,可执行文件必须先转换为绝对路径
	executable := req.Executable
	if !filepath.IsAbs(executable) {
		abs, err := filepath.Abs(executable)
		if err != nil {
			return nil, err
		}
		executable = abs
	}
	if !pathExist(executable) {
		return nil, fmt.Errorf("Codex App Server 可执行文件不存在: %s", executable)
	}
	args := make([]string, 0, 16)
	if !req.Standalone {
		args = append(args, "app-server")
	}
	addConfig := func(key string, value string) {
		args = append(args, "-c", key+"="+tomlString(value))
	}
	addConfig("model", req.Model.ModelName)
	addConfig("model_provider", "minrag")
	addConfig("model_providers.minrag.name", "minRAG")
	addConfig("model_providers.minrag.base_url", req.Model.BaseUrl)
	addConfig("model_providers.minrag.wire_api", "responses")
	if req.Model.ApiKey != "" {
		addConfig("model_providers.minrag.env_key", "MINRAG_CODEX_API_KEY")
	}
	// Agent 指令来自数据库中的 Agent 记录,不读取项目目录的 AGENTS.md
	args = append(args, "-c", "project_doc_max_bytes=0")

	cmd := exec.Command(executable, args...)
	cmd.Dir = req.Cwd
	env := append(os.Environ(), "CODEX_HOME="+req.CodexHome)
	if req.Model.ApiKey != "" {
		env = append(env, "MINRAG_CODEX_API_KEY="+req.Model.ApiKey)
	}
	cmd.Env = env

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("启动 Codex App Server 失败: %w", err)
	}

	client := &codexClient{
		cmd:      cmd,
		stdin:    stdin,
		pending:  make(map[int64]chan rpcMessage),
		notifyCh: make(chan rpcMessage, 4096),
		dead:     make(chan struct{}),
		stderr:   &boundedBuffer{max: 8192},
	}
	go client.readLoop(stdout)
	go func() {
		_, _ = io.Copy(client.stderr, stderr)
	}()
	return client, nil
}

// readLoop 按行读取 JSON-RPC 消息
func (c *codexClient) readLoop(reader io.Reader) {
	bufReader := bufio.NewReaderSize(reader, 64*1024)
	for {
		line, err := bufReader.ReadBytes('\n')
		if len(line) > 0 {
			line = bytes.TrimSpace(line)
			if len(line) > 0 {
				var msg rpcMessage
				if jsonErr := json.Unmarshal(line, &msg); jsonErr != nil {
					c.markDead(fmt.Errorf("解析 App Server 输出失败: %v", jsonErr))
					return
				}
				if msg.Id != nil {
					if msg.Method != "" {
						// App Server 发来的请求超出基线,明确拒绝
						_ = c.write(map[string]interface{}{
							"jsonrpc": "2.0",
							"id":      *msg.Id,
							"error":   map[string]interface{}{"code": -32601, "message": "method not supported"},
						})
						continue
					}
					c.pendingMu.Lock()
					ch, exists := c.pending[*msg.Id]
					c.pendingMu.Unlock()
					if exists {
						select {
						case ch <- msg:
						default:
						}
					}
					continue
				}
				select {
				case c.notifyCh <- msg:
				default:
					// 通知积压时丢弃最旧的可能性很低,这里避免阻塞读循环
				}
			}
		}
		if err != nil {
			c.markDead(err)
			return
		}
	}
}

// markDead 标记进程输出结束
func (c *codexClient) markDead(err error) {
	c.deadOnce.Do(func() {
		c.readErrMu.Lock()
		c.readErr = err
		c.readErrMu.Unlock()
		close(c.dead)
	})
}

// deadError 返回进程结束原因,附带 stderr 摘要
func (c *codexClient) deadError() string {
	c.readErrMu.Lock()
	err := c.readErr
	c.readErrMu.Unlock()
	message := "process ended"
	if err != nil && !errors.Is(err, io.EOF) {
		message = err.Error()
	}
	if stderr := strings.TrimSpace(c.stderr.String()); stderr != "" {
		message += ": " + stderr
	}
	if len(message) > 1000 {
		message = message[:1000]
	}
	return message
}

// write 写入一行 JSON
func (c *codexClient) write(value interface{}) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err = c.stdin.Write(data)
	return err
}

// call 发送请求并等待匹配的响应
func (c *codexClient) call(ctx context.Context, method string, params interface{}, timeout time.Duration) (json.RawMessage, error) {
	id := atomic.AddInt64(&c.nextID, 1)
	ch := make(chan rpcMessage, 1)
	c.pendingMu.Lock()
	c.pending[id] = ch
	c.pendingMu.Unlock()
	defer func() {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
	}()

	if err := c.write(map[string]interface{}{
		"jsonrpc": "2.0",
		"id":      id,
		"method":  method,
		"params":  params,
	}); err != nil {
		return nil, err
	}

	callCtx := ctx
	var cancel context.CancelFunc
	if timeout > 0 {
		callCtx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	select {
	case msg := <-ch:
		if msg.Error != nil {
			return nil, fmt.Errorf("%s", msg.Error.Message)
		}
		return msg.Result, nil
	case <-callCtx.Done():
		return nil, callCtx.Err()
	case <-c.dead:
		return nil, errors.New(c.deadError())
	}
}

// notify 发送通知
func (c *codexClient) notify(method string, params interface{}) error {
	message := map[string]interface{}{"jsonrpc": "2.0", "method": method}
	if params != nil {
		message["params"] = params
	}
	return c.write(message)
}

// nextNotification 读取下一条通知
func (c *codexClient) nextNotification(ctx context.Context) (rpcMessage, error) {
	select {
	case msg := <-c.notifyCh:
		return msg, nil
	case <-ctx.Done():
		return rpcMessage{}, ctx.Err()
	case <-c.dead:
		return rpcMessage{}, errors.New(c.deadError())
	}
}

// stop 关闭子进程并回收资源
func (c *codexClient) stop() {
	c.stopOnce.Do(func() {
		_ = c.stdin.Close()
		if c.cmd.Process != nil {
			_ = c.cmd.Process.Kill()
		}
		_ = c.cmd.Wait()
	})
}

// interruptTurn 请求中断当前回合
func (c *codexClient) interruptTurn(threadId string, turnId string) {
	if threadId == "" || turnId == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, _ = c.call(ctx, "turn/interrupt", map[string]interface{}{
		"threadId": threadId,
		"turnId":   turnId,
	}, 0)
}

// sameWorkingDir 比较 App Server 返回的工作目录
func sameWorkingDir(actual string, expected string) bool {
	if actual == "" {
		return true
	}
	return samePath(actual, expected)
}

// runCodexTurn 执行一个完整回合: 启动子进程、初始化、创建或恢复线程、发送回合、消费流式事件
func runCodexTurn(ctx context.Context, req codexTurnRequest) (codexTurnResult, error) {
	result := codexTurnResult{}
	if req.Timeout <= 0 {
		req.Timeout = runTimeout()
	}
	turnCtx, cancelTurn := context.WithTimeout(ctx, req.Timeout)
	defer cancelTurn()

	// 部分 Responses 网关缺少标准事件字段, 通过本机回环代理补齐后再交给 App Server
	if strings.TrimSpace(req.Model.BaseUrl) != "" {
		proxy, localBase, proxyErr := startResponsesProxy(req.Model.BaseUrl)
		if proxyErr != nil {
			return result, fmt.Errorf("准备模型兼容代理失败: %w", proxyErr)
		}
		defer proxy.Close()
		req.Model.BaseUrl = localBase
	}

	client, err := startCodexClient(req)
	if err != nil {
		return result, err
	}
	defer client.stop()

	// 1. initialize 握手
	initCtx, cancelInit := context.WithTimeout(turnCtx, 30*time.Second)
	_, err = client.call(initCtx, "initialize", map[string]interface{}{
		"clientInfo": map[string]interface{}{"name": appName, "version": version},
	}, 0)
	cancelInit()
	if err != nil {
		return result, fmt.Errorf("App Server 初始化失败: %w", err)
	}
	if err := client.notify("initialized", nil); err != nil {
		return result, err
	}

	// 2. 创建或恢复线程
	threadParams := map[string]interface{}{
		"cwd":            req.Cwd,
		"model":          req.Model.ModelName,
		"instructions":   req.Instructions,
		"approvalPolicy": "never",
		"sandboxPolicy":  map[string]interface{}{"type": "readOnly", "networkAccess": false},
	}
	if req.Model.ServiceTier != "" {
		threadParams["serviceTier"] = req.Model.ServiceTier
	}
	threadMethod := "thread/start"
	if req.ThreadID != "" {
		threadMethod = "thread/resume"
		threadParams["threadId"] = req.ThreadID
	}
	threadCtx, cancelThread := context.WithTimeout(turnCtx, 60*time.Second)
	threadRaw, err := client.call(threadCtx, threadMethod, threadParams, 0)
	cancelThread()
	if err != nil {
		return result, fmt.Errorf("App Server 线程初始化失败: %w", err)
	}
	var threadResult struct {
		Thread struct {
			Id  string `json:"id"`
			Cwd string `json:"cwd"`
		} `json:"thread"`
	}
	if err := json.Unmarshal(threadRaw, &threadResult); err != nil {
		return result, fmt.Errorf("解析线程响应失败: %w", err)
	}
	if threadResult.Thread.Id == "" {
		return result, errors.New("App Server 未返回线程 ID")
	}
	if req.ThreadID != "" && threadResult.Thread.Id != req.ThreadID {
		return result, errors.New("App Server 返回的线程 ID 不一致")
	}
	if !sameWorkingDir(threadResult.Thread.Cwd, req.Cwd) {
		return result, errors.New("App Server 返回的工作目录不一致")
	}
	result.ThreadID = threadResult.Thread.Id

	// 3. 启动回合
	turnParams := map[string]interface{}{
		"threadId":       result.ThreadID,
		"cwd":            req.Cwd,
		"input":          []map[string]interface{}{{"type": "text", "text": req.Input}},
		"approvalPolicy": "never",
		"sandboxPolicy":  map[string]interface{}{"type": "readOnly", "networkAccess": false},
	}
	if req.Model.ReasoningEffort != "" {
		turnParams["effort"] = req.Model.ReasoningEffort
	}
	turnResponseCh := make(chan struct {
		raw json.RawMessage
		err error
	}, 1)
	go func() {
		raw, callErr := client.call(turnCtx, "turn/start", turnParams, 0)
		turnResponseCh <- struct {
			raw json.RawMessage
			err error
		}{raw: raw, err: callErr}
	}()

	var deltaText strings.Builder
	var finalText string
	turnResponded := false

	for {
		// 优先检查 turn/start 的响应
		if !turnResponded {
			select {
			case response := <-turnResponseCh:
				turnResponded = true
				if response.err != nil {
					return result, fmt.Errorf("启动回合失败: %w", response.err)
				}
				var turn struct {
					Turn struct {
						Id string `json:"id"`
					} `json:"turn"`
				}
				if err := json.Unmarshal(response.raw, &turn); err == nil && turn.Turn.Id != "" {
					result.TurnID = turn.Turn.Id
				}
				continue
			default:
			}
		}

		msg, err := client.nextNotification(turnCtx)
		if err != nil {
			if turnCtx.Err() != nil {
				client.interruptTurn(result.ThreadID, result.TurnID)
			}
			if errors.Is(err, context.DeadlineExceeded) {
				return result, errors.New("回合执行超时")
			}
			if turnCtx.Err() != nil {
				return result, turnCtx.Err()
			}
			return result, err
		}

		switch msg.Method {
		case "item/agentMessage/delta":
			var params struct {
				Delta  string `json:"delta"`
				TurnId string `json:"turnId"`
			}
			if json.Unmarshal(msg.Params, &params) != nil {
				continue
			}
			if params.TurnId != "" && result.TurnID == "" {
				result.TurnID = params.TurnId
			}
			deltaText.WriteString(params.Delta)
			if deltaText.Len() > maxCodexReplySize {
				client.interruptTurn(result.ThreadID, result.TurnID)
				return result, errors.New("App Server 回复超过大小上限")
			}
			if req.OnDelta != nil && params.Delta != "" {
				req.OnDelta(params.Delta)
			}
		case "item/completed":
			var params struct {
				Item struct {
					Type    string `json:"type"`
					Id      string `json:"id"`
					Text    string `json:"text"`
					Content []struct {
						Type string `json:"type"`
						Text string `json:"text"`
					} `json:"content"`
				} `json:"item"`
			}
			if json.Unmarshal(msg.Params, &params) != nil {
				continue
			}
			if params.Item.Type == "agentMessage" {
				text := params.Item.Text
				if text == "" {
					for _, part := range params.Item.Content {
						text += part.Text
					}
				}
				if text != "" {
					finalText = text
					if params.Item.Id != "" {
						result.ItemID = params.Item.Id
					}
				}
			}
		case "turn/started":
			var params struct {
				ThreadId string `json:"threadId"`
				Turn     struct {
					Id string `json:"id"`
				} `json:"turn"`
			}
			if json.Unmarshal(msg.Params, &params) == nil && params.Turn.Id != "" {
				result.TurnID = params.Turn.Id
			}
		case "turn/completed":
			var params struct {
				ThreadId string `json:"threadId"`
				Turn     struct {
					Id     string `json:"id"`
					Status string `json:"status"`
					Error  *struct {
						Message string `json:"message"`
					} `json:"error"`
					Items []struct {
						Type string `json:"type"`
						Id   string `json:"id"`
						Text string `json:"text"`
					} `json:"items"`
				} `json:"turn"`
			}
			if err := json.Unmarshal(msg.Params, &params); err != nil {
				return result, errors.New("解析回合结果失败")
			}
			if params.Turn.Id != "" {
				result.TurnID = params.Turn.Id
			}
			if params.Turn.Status != "completed" {
				message := "回合未完成"
				if params.Turn.Error != nil && params.Turn.Error.Message != "" {
					message = params.Turn.Error.Message
				}
				return result, errors.New(message)
			}
			// 以回合最终消息为准
			for _, item := range params.Turn.Items {
				if item.Type == "agentMessage" && item.Text != "" {
					finalText = item.Text
					if item.Id != "" {
						result.ItemID = item.Id
					}
				}
			}
			text := strings.TrimSpace(finalText)
			if text == "" {
				text = strings.TrimSpace(deltaText.String())
			}
			if text == "" {
				return result, errors.New("App Server 返回了空回复")
			}
			if len(text) > maxCodexReplySize {
				return result, errors.New("App Server 回复超过大小上限")
			}
			result.Text = text
			return result, nil
		case "error":
			var params struct {
				Error struct {
					Message string `json:"message"`
				} `json:"error"`
				WillRetry bool `json:"willRetry"`
			}
			if json.Unmarshal(msg.Params, &params) != nil {
				continue
			}
			if params.WillRetry {
				// App Server 内部重试,继续等待
				continue
			}
			message := params.Error.Message
			if message == "" {
				message = "App Server 执行失败"
			}
			return result, errors.New(message)
		case "warning":
			var params struct {
				Message string `json:"message"`
			}
			if json.Unmarshal(msg.Params, &params) == nil && params.Message != "" {
				FuncLogError(ctx, fmt.Errorf("codex warning: %s", params.Message))
			}
		}
	}
}
