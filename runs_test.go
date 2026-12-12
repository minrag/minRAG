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
	"time"
)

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
