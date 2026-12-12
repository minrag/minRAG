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
	"testing"
	"time"
)

// TestRunQueueKeySeparatesConversations 不同会话使用独立队列,同一会话保持串行
func TestRunQueueKeySeparatesConversations(t *testing.T) {
	a := newRunTask(Agent{Id: "agent-1"}, Conversation{Id: "conversation-1"}, "user-1", "a", false)
	b := newRunTask(Agent{Id: "agent-1"}, Conversation{Id: "conversation-2"}, "user-1", "b", false)
	if runQueueKey(a) == runQueueKey(b) {
		t.Fatal("不同会话不应共用队列")
	}
	same := newRunTask(Agent{Id: "agent-1"}, Conversation{Id: "conversation-1"}, "user-1", "c", false)
	if runQueueKey(a) != runQueueKey(same) {
		t.Fatal("同一会话必须共用队列")
	}
	api := newRunTask(Agent{Id: "agent-1"}, Conversation{}, "user-1", "d", true)
	if runQueueKey(api) == runQueueKey(a) {
		t.Fatal("临时请求不应进入应用会话队列")
	}
}

// TestTaskCounterReserve 验证任务计数上限
func TestTaskCounterReserve(t *testing.T) {
	counter := &taskCounter{}
	if !counter.reserve(2) || !counter.reserve(2) {
		t.Fatal("前两个任务应预留成功")
	}
	if counter.reserve(2) {
		t.Fatal("超过上限仍预留成功")
	}
	counter.release()
	if !counter.reserve(2) {
		t.Fatal("释放后应能重新预留")
	}
}

// TestRunPermitLimiter 验证 Agent 执行并发上限
func TestRunPermitLimiter(t *testing.T) {
	limiter := newRunPermitLimiter()
	ctx := context.Background()
	for index := 0; index < maxAgentConcurrentRuns; index++ {
		if !limiter.acquire(ctx, "agent-1") {
			t.Fatalf("第 %d 个槽位获取失败", index)
		}
	}
	blocked, cancel := context.WithTimeout(ctx, 30*time.Millisecond)
	defer cancel()
	if limiter.acquire(blocked, "agent-1") {
		t.Fatal("超过 Agent 并发上限仍获取成功")
	}
	limiter.release("agent-1")
	if !limiter.acquire(ctx, "agent-1") {
		t.Fatal("释放后应能重新获取槽位")
	}
	for index := 0; index < maxAgentConcurrentRuns; index++ {
		limiter.release("agent-1")
	}
}

// TestRunTaskReasoningAndStepEvents 验证推理和工具步骤进入 SSE 事件和终态
func TestRunTaskReasoningAndStepEvents(t *testing.T) {
	task := newRunTask(Agent{Id: "agent-1"}, Conversation{Id: "conversation-1"}, "user-1", "hello", false)
	events := task.subscribe()

	task.emitReasoningDelta("思考")
	task.emitStep(runStep{Id: "step-1", Kind: "tool", Title: "执行命令", Status: "running"})
	task.emitStep(runStep{Id: "step-1", Detail: "output", Status: "completed"})
	task.finish(runStateCompleted, "回答", "")

	sawReasoning := false
	sawStepRunning := false
	sawStepCompleted := false
	var terminal runEvent
	timeout := time.After(2 * time.Second)
loop:
	for {
		select {
		case event := <-events:
			if event.ReasoningDelta == "思考" {
				sawReasoning = true
			}
			if event.Step != nil && event.Step.Id == "step-1" {
				if event.Step.Status == "running" {
					sawStepRunning = true
				}
				if event.Step.Status == "completed" {
					sawStepCompleted = true
				}
			}
			if isTerminalRunState(event.State) {
				terminal = event
				break loop
			}
		case <-timeout:
			t.Fatal("等待任务事件超时")
		}
	}

	if !sawReasoning || !sawStepRunning || !sawStepCompleted {
		t.Fatalf("事件缺失: reasoning=%v running=%v completed=%v", sawReasoning, sawStepRunning, sawStepCompleted)
	}
	if terminal.State != runStateCompleted || terminal.Text != "回答" {
		t.Fatalf("终态异常: %+v", terminal)
	}
	if terminal.Reasoning != "思考" {
		t.Fatalf("终态推理异常: %q", terminal.Reasoning)
	}
	if len(terminal.Steps) != 1 || terminal.Steps[0].Detail != "output" || terminal.Steps[0].Status != "completed" {
		t.Fatalf("终态步骤异常: %+v", terminal.Steps)
	}
}
