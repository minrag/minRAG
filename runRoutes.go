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
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"gitee.com/chunanyong/zorm"
	"github.com/cloudwego/hertz/pkg/app"
)

// isTerminalRunState 判断任务是否结束
func isTerminalRunState(state string) bool {
	return state == runStateCompleted || state == runStateFailed || state == runStateCancelled
}

// funcCreateTurn 提交回合
func funcCreateTurn(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agentId := c.Param("id")
	conversationId := c.Param("conversation")

	agent, err := findAgentByIdForUser(ctx, agentId, userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	conversation, err := findConversationForUser(ctx, conversationId, agent.Id, userId)
	if err != nil || conversation.Status != 1 {
		retError(c, http.StatusNotFound, "conversation not found")
		return
	}

	var body struct {
		Content       string   `json:"content"`
		AttachmentIds []string `json:"attachment_ids"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	content := strings.TrimSpace(body.Content)
	if len(content) > maxTurnContentSize {
		retError(c, http.StatusBadRequest, "content is too large")
		return
	}
	if len(body.AttachmentIds) > maxChatAttachments {
		retError(c, http.StatusBadRequest, "too many attachments")
		return
	}
	if content == "" && len(body.AttachmentIds) == 0 {
		retError(c, http.StatusBadRequest, "content or attachment is required")
		return
	}

	attachments := make([]chatAttachment, 0, len(body.AttachmentIds))
	if len(body.AttachmentIds) > 0 {
		agentDir, dirErr := agentAbsoluteDir(agent)
		if dirErr != nil {
			retError(c, http.StatusInternalServerError, "agent directory is not available")
			return
		}
		seen := make(map[string]struct{}, len(body.AttachmentIds))
		for _, attachmentId := range body.AttachmentIds {
			attachmentId = strings.TrimSpace(attachmentId)
			if attachmentId == "" {
				retError(c, http.StatusBadRequest, "attachment id is required")
				return
			}
			if _, exists := seen[attachmentId]; exists {
				continue
			}
			seen[attachmentId] = struct{}{}
			attachment, loadErr := loadChatAttachment(agentDir, attachmentId)
			if loadErr != nil {
				retError(c, http.StatusBadRequest, "attachment not found")
				return
			}
			attachments = append(attachments, attachment)
		}
	}

	task := newRunTask(agent, conversation, userId, buildChatAttachmentDisplay(content, attachments), false)
	task.attachments = attachments
	task.inputContent = buildChatAttachmentInput(content, attachments)
	if err := enqueueRun(task); err != nil {
		if errors.Is(err, errQueueFull) {
			retError(c, http.StatusTooManyRequests, "run queue is full")
			return
		}
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "enqueue run failed")
		return
	}

	if strings.Contains(string(c.GetHeader("Accept")), "text/event-stream") {
		streamAdminRun(c, task)
		return
	}
	retJson(c, http.StatusAccepted, map[string]interface{}{
		"id":    task.run.Id,
		"state": runStateQueued,
	})
}

// funcListActiveTurns 查询会话当前排队或执行中的任务
func funcListActiveTurns(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	conversation, err := findConversationForUser(ctx, c.Param("conversation"), agent.Id, userId)
	if err != nil {
		retError(c, http.StatusNotFound, "conversation not found")
		return
	}
	runs, err := listActiveRuns(ctx, conversation.Id, userId)
	if err != nil {
		retError(c, http.StatusInternalServerError, "query runs failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(runs))
	for _, run := range runs {
		data = append(data, map[string]interface{}{
			"id":    run.Id,
			"state": runStateFromAgentRun(run),
		})
	}
	retJson(c, http.StatusOK, data)
}

// funcGetRun 查询单个任务
func funcGetRun(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	run, err := findRunForUser(ctx, c.Param("run"), c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "run not found")
		return
	}
	result := map[string]interface{}{
		"id":    run.Id,
		"state": runStateFromAgentRun(run),
	}
	if run.ErrorSummary != "" {
		result["error"] = run.ErrorSummary
	}
	if value, exists := activeTasks.Load(run.Id); exists {
		state, _, errText := value.(*runTask).snapshot()
		result["state"] = state
		if errText != "" {
			result["error"] = errText
		}
	}
	retJson(c, http.StatusOK, result)
}

// funcCancelRun 取消任务
func funcCancelRun(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	runId := c.Param("run")
	if _, err := findRunForUser(ctx, runId, c.Param("id"), userId); err != nil {
		retError(c, http.StatusNotFound, "run not found")
		return
	}
	if value, exists := activeTasks.Load(runId); exists {
		value.(*runTask).cancelTask(runStateCancelled)
	}
	retNoContent(c)
}

// streamAdminRun 应用工作区 SSE 输出
func streamAdminRun(c *app.RequestContext, task *runTask) {
	c.Response.Header.Set("Content-Type", "text/event-stream")
	c.Response.Header.Set("Cache-Control", "no-cache")
	c.Response.Header.Set("Connection", "keep-alive")
	c.Response.Header.Set("X-Accel-Buffering", "no")
	reader, writer := io.Pipe()
	c.SetBodyStream(reader, -1)

	go func() {
		defer writer.Close()
		events := task.subscribe()
		defer task.unsubscribe(events)
		heartbeat := time.NewTicker(15 * time.Second)
		defer heartbeat.Stop()
		for {
			select {
			case event := <-events:
				data, err := json.Marshal(event)
				if err != nil {
					return
				}
				if _, err := fmt.Fprintf(writer, "data: %s\n\n", data); err != nil {
					return
				}
				if isTerminalRunState(event.State) {
					_, _ = fmt.Fprint(writer, "data: [DONE]\n\n")
					return
				}
			case <-heartbeat.C:
				state, _, _ := task.snapshot()
				data, _ := json.Marshal(runEvent{Id: task.run.Id, State: state})
				if _, err := fmt.Fprintf(writer, "data: %s\n\n", data); err != nil {
					return
				}
			}
		}
	}()
}

// funcOpenAIModels 获取当前用户可访问的 Agent 列表
func funcOpenAIModels(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	finder := zorm.NewSelectFinder(tableAgentsName).Append(
		"WHERE user_id=? AND status=1 ORDER BY id", userId)
	agents := make([]Agent, 0)
	if err := zorm.Query(ctx, finder, &agents, nil); err != nil {
		retOpenAIError(c, http.StatusInternalServerError, "query agents failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(agents))
	for _, agent := range agents {
		data = append(data, map[string]interface{}{
			"id":       agent.Id,
			"object":   "model",
			"created":  0,
			"owned_by": userId,
		})
	}
	c.JSON(http.StatusOK, map[string]interface{}{"object": "list", "data": data})
}

// funcOpenAIChatCompletions OpenAI 兼容聊天接口
func funcOpenAIChatCompletions(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	raw := make(map[string]json.RawMessage)
	if err := json.Unmarshal(c.Request.Body(), &raw); err != nil {
		retOpenAIError(c, http.StatusBadRequest, "invalid JSON body")
		return
	}
	allowed := map[string]bool{"model": true, "messages": true, "stream": true}
	for key := range raw {
		if !allowed[key] {
			retOpenAIError(c, http.StatusBadRequest, "unsupported parameter: "+key)
			return
		}
	}
	var modelId string
	if err := json.Unmarshal(raw["model"], &modelId); err != nil || strings.TrimSpace(modelId) == "" {
		retOpenAIError(c, http.StatusBadRequest, "model is required")
		return
	}
	agent, err := findAgentByIdForUser(ctx, strings.TrimSpace(modelId), userId)
	if err != nil {
		retOpenAIError(c, http.StatusNotFound, "model not found")
		return
	}

	var rawMessages []map[string]json.RawMessage
	if err := json.Unmarshal(raw["messages"], &rawMessages); err != nil || len(rawMessages) == 0 {
		retOpenAIError(c, http.StatusBadRequest, "messages is required")
		return
	}
	var builder strings.Builder
	lastRole := ""
	for _, rawMessage := range rawMessages {
		for key := range rawMessage {
			if key != "role" && key != "content" {
				retOpenAIError(c, http.StatusBadRequest, "unsupported message field: "+key)
				return
			}
		}
		var role string
		var content string
		if err := json.Unmarshal(rawMessage["role"], &role); err != nil {
			retOpenAIError(c, http.StatusBadRequest, "invalid message role")
			return
		}
		if err := json.Unmarshal(rawMessage["content"], &content); err != nil {
			retOpenAIError(c, http.StatusBadRequest, "message content must be a string")
			return
		}
		role = strings.TrimSpace(role)
		switch role {
		case "system", "developer", "user", "assistant":
		default:
			retOpenAIError(c, http.StatusBadRequest, "unsupported message role: "+role)
			return
		}
		if strings.TrimSpace(content) == "" {
			retOpenAIError(c, http.StatusBadRequest, "message content cannot be empty")
			return
		}
		lastRole = role
		builder.WriteString(role)
		builder.WriteString(": ")
		builder.WriteString(content)
		builder.WriteString("\n")
	}
	if lastRole != "user" {
		retOpenAIError(c, http.StatusBadRequest, "last message must be from user")
		return
	}
	input := builder.String()
	if len(input) > maxOpenAIInputSize {
		retOpenAIError(c, http.StatusBadRequest, "input is too large")
		return
	}

	stream := false
	if rawStream, exists := raw["stream"]; exists {
		if err := json.Unmarshal(rawStream, &stream); err != nil {
			retOpenAIError(c, http.StatusBadRequest, "stream must be a boolean")
			return
		}
	}

	task := newRunTask(agent, Conversation{}, userId, input, true)
	if err := enqueueRun(task); err != nil {
		if errors.Is(err, errQueueFull) {
			retOpenAIError(c, http.StatusTooManyRequests, "run queue is full")
			return
		}
		FuncLogError(ctx, err)
		retOpenAIError(c, http.StatusInternalServerError, "enqueue run failed")
		return
	}

	if stream {
		streamOpenAICompletion(c, task, agent.Id)
		return
	}

	<-task.done
	state, text, errText := task.snapshot()
	if state != runStateCompleted {
		message := errText
		if message == "" {
			message = "run failed"
		}
		retOpenAIError(c, http.StatusBadGateway, message)
		return
	}
	c.JSON(http.StatusOK, map[string]interface{}{
		"id":      "chatcmpl-" + task.run.Id,
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   agent.Id,
		"choices": []map[string]interface{}{{
			"index":         0,
			"message":       map[string]string{"role": "assistant", "content": text},
			"finish_reason": "stop",
		}},
	})
}

// streamOpenAICompletion OpenAI 兼容 SSE 流
func streamOpenAICompletion(c *app.RequestContext, task *runTask, modelId string) {
	c.Response.Header.Set("Content-Type", "text/event-stream")
	c.Response.Header.Set("Cache-Control", "no-cache")
	c.Response.Header.Set("Connection", "keep-alive")
	c.Response.Header.Set("X-Accel-Buffering", "no")
	reader, writer := io.Pipe()
	c.SetBodyStream(reader, -1)

	go func() {
		defer writer.Close()
		completionId := "chatcmpl-" + task.run.Id
		created := time.Now().Unix()
		writeChunk := func(delta map[string]interface{}, finishReason interface{}) bool {
			payload := map[string]interface{}{
				"id":      completionId,
				"object":  "chat.completion.chunk",
				"created": created,
				"model":   modelId,
				"choices": []map[string]interface{}{{
					"index":         0,
					"delta":         delta,
					"finish_reason": finishReason,
				}},
			}
			data, err := json.Marshal(payload)
			if err != nil {
				return false
			}
			_, err = fmt.Fprintf(writer, "data: %s\n\n", data)
			return err == nil
		}
		if !writeChunk(map[string]interface{}{"role": "assistant"}, nil) {
			return
		}
		events := task.subscribe()
		defer task.unsubscribe(events)
		heartbeat := time.NewTicker(15 * time.Second)
		defer heartbeat.Stop()
		for {
			select {
			case event := <-events:
				switch event.State {
				case runStateRunning:
					if event.Delta != "" && !writeChunk(map[string]interface{}{"content": event.Delta}, nil) {
						return
					}
				case runStateCompleted:
					if !writeChunk(map[string]interface{}{}, "stop") {
						return
					}
					_, _ = fmt.Fprint(writer, "data: [DONE]\n\n")
					return
				case runStateFailed, runStateCancelled:
					message := event.Error
					if message == "" {
						message = "run failed"
					}
					data, _ := json.Marshal(map[string]interface{}{"error": map[string]string{"message": message}})
					_, _ = fmt.Fprintf(writer, "data: %s\n\n", data)
					_, _ = fmt.Fprint(writer, "data: [DONE]\n\n")
					return
				}
			case <-heartbeat.C:
				if _, err := fmt.Fprint(writer, ": ping\n\n"); err != nil {
					return
				}
			}
		}
	}()
}
