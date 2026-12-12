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
	"errors"
	"strings"
	"sync"
	"time"

	"gitee.com/chunanyong/zorm"
)

// 运行状态
const (
	runStateQueued    = "queued"
	runStateRunning   = "running"
	runStateCompleted = "completed"
	runStateFailed    = "failed"
	runStateCancelled = "cancelled"
)

// runStep 回合中的工具执行步骤
type runStep struct {
	Id     string `json:"id"`
	Kind   string `json:"kind"`
	Title  string `json:"title,omitempty"`
	Detail string `json:"detail,omitempty"`
	Status string `json:"status"`
}

// runEvent SSE 推送事件
type runEvent struct {
	Id             string    `json:"id"`
	State          string    `json:"state"`
	Delta          string    `json:"delta,omitempty"`
	Text           string    `json:"text,omitempty"`
	Error          string    `json:"error,omitempty"`
	ReasoningDelta string    `json:"reasoning_delta,omitempty"`
	Reasoning      string    `json:"reasoning,omitempty"`
	Step           *runStep  `json:"step,omitempty"`
	Steps          []runStep `json:"steps,omitempty"`
}

// runTask 一次排队执行的任务
type runTask struct {
	run          AgentRun
	agent        Agent
	conversation Conversation
	userId       string
	content      string
	inputContent string
	attachments  []chatAttachment
	ephemeral    bool
	ctx          context.Context
	cancel       context.CancelFunc
	mu           sync.Mutex
	state        string
	text         string
	errText      string
	reasoning    string
	steps        []runStep
	cancelReason string
	subs         map[chan runEvent]struct{}
	done         chan struct{}
	finishOnce   sync.Once
}

// newRunTask 创建排队任务并生成台账记录
func newRunTask(agent Agent, conversation Conversation, userId string, content string, ephemeral bool) *runTask {
	ctx, cancel := context.WithCancel(context.Background())
	runId := generateStringID()
	run := AgentRun{
		Id:                runId,
		AgentId:           agent.Id,
		UserId:            userId,
		ConversationId:    conversation.Id,
		AppServerThreadId: conversation.AppServerThreadId,
		ModelId:           agent.ModelId,
		Status:            1,
		CreatedAt:         nowDBTime(),
	}
	task := &runTask{
		run:          run,
		agent:        agent,
		conversation: conversation,
		userId:       userId,
		content:      content,
		ephemeral:    ephemeral,
		ctx:          ctx,
		cancel:       cancel,
		state:        runStateQueued,
		subs:         make(map[chan runEvent]struct{}),
		done:         make(chan struct{}),
	}
	if ephemeral {
		task.run.ApiRequestId = runId
	}
	return task
}

// subscribe 订阅任务事件,返回带当前快照的通道
func (task *runTask) subscribe() chan runEvent {
	ch := make(chan runEvent, 256)
	task.mu.Lock()
	snapshot := runEvent{
		Id:        task.run.Id,
		State:     task.state,
		Text:      task.text,
		Error:     task.errText,
		Reasoning: task.reasoning,
		Steps:     cloneRunSteps(task.steps),
	}
	terminal := task.state == runStateCompleted || task.state == runStateFailed || task.state == runStateCancelled
	if !terminal {
		task.subs[ch] = struct{}{}
	}
	task.mu.Unlock()
	ch <- snapshot
	return ch
}

// unsubscribe 取消订阅
func (task *runTask) unsubscribe(ch chan runEvent) {
	task.mu.Lock()
	delete(task.subs, ch)
	task.mu.Unlock()
}

// emitDelta 广播增量事件
func (task *runTask) emitDelta(delta string) {
	task.mu.Lock()
	if task.state == runStateQueued {
		task.state = runStateRunning
	}
	subs := make([]chan runEvent, 0, len(task.subs))
	for ch := range task.subs {
		subs = append(subs, ch)
	}
	task.mu.Unlock()
	event := runEvent{Id: task.run.Id, State: runStateRunning, Delta: delta}
	for _, ch := range subs {
		select {
		case ch <- event:
		default:
		}
	}
}

// emitReasoningDelta 广播推理摘要增量
func (task *runTask) emitReasoningDelta(delta string) {
	task.mu.Lock()
	if task.state == runStateQueued {
		task.state = runStateRunning
	}
	task.reasoning += delta
	subs := make([]chan runEvent, 0, len(task.subs))
	for ch := range task.subs {
		subs = append(subs, ch)
	}
	task.mu.Unlock()
	event := runEvent{Id: task.run.Id, State: runStateRunning, ReasoningDelta: delta}
	for _, ch := range subs {
		select {
		case ch <- event:
		default:
		}
	}
}

// setReasoning 用完整推理摘要替换已累积内容
func (task *runTask) setReasoning(text string) {
	task.mu.Lock()
	if task.state == runStateQueued {
		task.state = runStateRunning
	}
	task.reasoning = text
	subs := make([]chan runEvent, 0, len(task.subs))
	for ch := range task.subs {
		subs = append(subs, ch)
	}
	task.mu.Unlock()
	if text == "" {
		return
	}
	event := runEvent{Id: task.run.Id, State: runStateRunning, Reasoning: text}
	for _, ch := range subs {
		select {
		case ch <- event:
		default:
		}
	}
}

// emitStep 新增或更新工具步骤
func (task *runTask) emitStep(step runStep) {
	task.mu.Lock()
	if task.state == runStateQueued {
		task.state = runStateRunning
	}
	index := -1
	for i := range task.steps {
		if task.steps[i].Id == step.Id {
			index = i
			break
		}
	}
	if index >= 0 {
		existing := task.steps[index]
		if step.Kind != "" {
			existing.Kind = step.Kind
		}
		if step.Title != "" {
			existing.Title = step.Title
		}
		if step.Detail != "" {
			existing.Detail = step.Detail
		}
		if step.Status != "" {
			existing.Status = step.Status
		}
		task.steps[index] = existing
		step = existing
	} else {
		task.steps = append(task.steps, step)
	}
	subs := make([]chan runEvent, 0, len(task.subs))
	for ch := range task.subs {
		subs = append(subs, ch)
	}
	task.mu.Unlock()
	event := runEvent{Id: task.run.Id, State: runStateRunning, Step: &step}
	for _, ch := range subs {
		select {
		case ch <- event:
		default:
		}
	}
}

// cloneRunSteps 复制步骤列表,避免并发读写
func cloneRunSteps(steps []runStep) []runStep {
	if len(steps) == 0 {
		return nil
	}
	cloned := make([]runStep, len(steps))
	copy(cloned, steps)
	return cloned
}

// finish 标记任务结束并广播终态
func (task *runTask) finish(state string, text string, errText string) {
	task.finishOnce.Do(func() {
		task.mu.Lock()
		task.state = state
		if text != "" {
			task.text = text
		}
		task.errText = errText
		subs := make([]chan runEvent, 0, len(task.subs))
		for ch := range task.subs {
			subs = append(subs, ch)
		}
		task.subs = make(map[chan runEvent]struct{})
		task.mu.Unlock()
		event := runEvent{
			Id:        task.run.Id,
			State:     state,
			Text:      text,
			Error:     errText,
			Reasoning: task.reasoning,
			Steps:     cloneRunSteps(task.steps),
		}
		for _, ch := range subs {
			select {
			case ch <- event:
			default:
			}
		}
		close(task.done)
	})
}

// cancelTask 请求取消任务
func (task *runTask) cancelTask(reason string) {
	task.mu.Lock()
	if task.cancelReason == "" {
		task.cancelReason = reason
	}
	task.mu.Unlock()
	task.cancel()
}

// snapshot 读取任务当前状态
func (task *runTask) snapshot() (string, string, string) {
	task.mu.Lock()
	defer task.mu.Unlock()
	return task.state, task.text, task.errText
}

// agentQueue 单个会话的 FIFO 队列
type agentQueue struct {
	mu      sync.Mutex
	pending []*runTask
	running bool
}

// taskCounter 排队及运行任务计数器
type taskCounter struct {
	mu    sync.Mutex
	count int
}

func (counter *taskCounter) reserve(limit int) bool {
	counter.mu.Lock()
	defer counter.mu.Unlock()
	if counter.count >= limit {
		return false
	}
	counter.count++
	return true
}

func (counter *taskCounter) release() {
	counter.mu.Lock()
	if counter.count > 0 {
		counter.count--
	}
	counter.mu.Unlock()
}

// runPermitLimiter 控制同时执行的回合数
type runPermitLimiter struct {
	mu     sync.Mutex
	global chan struct{}
	agents map[string]chan struct{}
}

// newRunPermitLimiter 创建回合执行限流器
func newRunPermitLimiter() *runPermitLimiter {
	return &runPermitLimiter{
		global: make(chan struct{}, maxConcurrentRuns),
		agents: make(map[string]chan struct{}),
	}
}

// agentSlot 返回 Agent 的执行槽位
func (limiter *runPermitLimiter) agentSlot(agentId string) chan struct{} {
	limiter.mu.Lock()
	defer limiter.mu.Unlock()
	slot := limiter.agents[agentId]
	if slot == nil {
		slot = make(chan struct{}, maxAgentConcurrentRuns)
		limiter.agents[agentId] = slot
	}
	return slot
}

// acquire 获取全局和 Agent 执行槽位
func (limiter *runPermitLimiter) acquire(ctx context.Context, agentId string) bool {
	select {
	case limiter.global <- struct{}{}:
	case <-ctx.Done():
		return false
	}
	slot := limiter.agentSlot(agentId)
	select {
	case slot <- struct{}{}:
		return true
	case <-ctx.Done():
		<-limiter.global
		return false
	}
}

// release 释放执行槽位
func (limiter *runPermitLimiter) release(agentId string) {
	slot := limiter.agentSlot(agentId)
	select {
	case <-slot:
	default:
	}
	select {
	case <-limiter.global:
	default:
	}
}

// runQueues 所有会话的队列
var runQueues sync.Map

// activeTasks 运行中的任务,按 runId 索引
var activeTasks sync.Map

// globalRunCounter 全局排队及运行任务计数
var globalRunCounter taskCounter

// agentRunCounters 每个 Agent 的排队及运行任务计数
var agentRunCounters sync.Map

// runPermits 全局和每个 Agent 的执行限流
var runPermits = newRunPermitLimiter()

// errQueueFull 队列已满
var errQueueFull = errors.New("run queue is full")

// runQueueKey 生成队列键,同一会话串行,不同会话并行
func runQueueKey(task *runTask) string {
	if task.conversation.Id == "" {
		// OpenAI 兼容接口的临时 thread 按 Agent 串行
		return task.agent.Id + "/api"
	}
	return task.agent.Id + "/conversation/" + task.conversation.Id
}

// reserveQueueSlot 预留 Agent 和全局排队容量
func reserveQueueSlot(agentId string) bool {
	if !globalRunCounter.reserve(maxGlobalRunQueueSize) {
		return false
	}
	value, _ := agentRunCounters.LoadOrStore(agentId, &taskCounter{})
	if !value.(*taskCounter).reserve(maxRunQueueSize) {
		globalRunCounter.release()
		return false
	}
	return true
}

// releaseQueueSlot 释放 Agent 和全局排队容量
func releaseQueueSlot(agentId string) {
	if value, ok := agentRunCounters.Load(agentId); ok {
		value.(*taskCounter).release()
	}
	globalRunCounter.release()
}

// enqueueRun 登记任务并加入会话队列
func enqueueRun(task *runTask) error {
	if !reserveQueueSlot(task.agent.Id) {
		return errQueueFull
	}
	value, _ := runQueues.LoadOrStore(runQueueKey(task), &agentQueue{})
	queue := value.(*agentQueue)

	queue.mu.Lock()
	if err := insertAgentRun(task.run); err != nil {
		queue.mu.Unlock()
		releaseQueueSlot(task.agent.Id)
		return err
	}
	queue.pending = append(queue.pending, task)
	activeTasks.Store(task.run.Id, task)
	if !queue.running {
		queue.running = true
		go queue.worker()
	}
	queue.mu.Unlock()
	return nil
}

// worker 顺序执行单个会话的任务
func (queue *agentQueue) worker() {
	for {
		queue.mu.Lock()
		if len(queue.pending) == 0 {
			queue.running = false
			queue.mu.Unlock()
			return
		}
		task := queue.pending[0]
		queue.pending = queue.pending[1:]
		queue.mu.Unlock()

		queue.runTask(task)
	}
}

// runTask 获取并发槽位后执行任务
func (queue *agentQueue) runTask(task *runTask) {
	if !runPermits.acquire(task.ctx, task.agent.Id) {
		finishCancelledQueuedTask(task)
		releaseQueueSlot(task.agent.Id)
		return
	}
	defer runPermits.release(task.agent.Id)
	defer releaseQueueSlot(task.agent.Id)
	executeRun(task)
}

// finishCancelledQueuedTask 结束排队期间被取消的任务
func finishCancelledQueuedTask(task *runTask) {
	activeTasks.Delete(task.run.Id)
	task.mu.Lock()
	reason := task.cancelReason
	task.mu.Unlock()
	if reason == "" {
		reason = "cancelled"
	}
	updateRunFinished(task.run.Id, task.userId, reason)
	task.finish(runStateCancelled, "", reason)
}

// insertAgentRun 写入任务台账
func insertAgentRun(run AgentRun) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := zorm.Transaction(ctx, func(ctx context.Context) (interface{}, error) {
		return execInsert(ctx, &run)
	})
	return err
}

// updateRunStarted 记录任务开始执行
func updateRunStarted(runId string, userId string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	finder := zorm.NewUpdateFinder(tableAgentRunsName).Append(
		"started_at=? WHERE id=? AND user_id=?", string(nowDBTime()), runId, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		FuncLogError(ctx, err)
	}
}

// updateRunFinished 记录任务结束
func updateRunFinished(runId string, userId string, errSummary string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	finder := zorm.NewUpdateFinder(tableAgentRunsName).Append(
		"status=0, finished_at=?, error_summary=? WHERE id=? AND user_id=?",
		string(nowDBTime()), errSummary, runId, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		FuncLogError(ctx, err)
	}
}

// insertMessage 写入消息
func insertMessage(ctx context.Context, conversationId string, userId string, role string, content string, appServerItemId string) error {
	message := Message{
		Id:              generateStringID(),
		ConversationId:  conversationId,
		UserId:          userId,
		AppServerItemId: appServerItemId,
		Role:            role,
		Content:         content,
		CreatedAt:       nowDBTime(),
	}
	_, err := execInsert(ctx, &message)
	return err
}

// saveRunSuccess 在同一事务中写入 assistant 消息与任务结束状态
func saveRunSuccess(task *runTask, model Model, result codexTurnResult) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_, err := zorm.Transaction(ctx, func(ctx context.Context) (interface{}, error) {
		if !task.ephemeral {
			if err := insertMessage(ctx, task.conversation.Id, task.userId, "assistant", result.Text, result.ItemID); err != nil {
				return nil, err
			}
			if task.conversation.AppServerThreadId == "" {
				finder := zorm.NewUpdateFinder(tableConversationsName).Append(
					"app_server_thread_id=? WHERE id=? AND user_id=? AND app_server_thread_id=?", result.ThreadID, task.conversation.Id, task.userId, "")
				if _, err := execUpdate(ctx, finder); err != nil {
					return nil, err
				}
			}
		}
		finder := zorm.NewUpdateFinder(tableAgentRunsName).Append(
			"status=0, app_server_thread_id=?, app_server_turn_id=?, model_id=?, finished_at=?, error_summary=? WHERE id=? AND user_id=?",
			result.ThreadID, result.TurnID, model.Id, string(nowDBTime()), "", task.run.Id, task.userId)
		if _, err := execUpdate(ctx, finder); err != nil {
			return nil, err
		}
		return nil, nil
	})
	return err
}

// executeRun 执行一个任务
func executeRun(task *runTask) {
	defer activeTasks.Delete(task.run.Id)

	// 排队期间已被取消
	select {
	case <-task.ctx.Done():
		task.mu.Lock()
		reason := task.cancelReason
		task.mu.Unlock()
		if reason == "" {
			reason = "cancelled"
		}
		updateRunFinished(task.run.Id, task.userId, reason)
		task.finish(runStateCancelled, "", reason)
		return
	default:
	}

	dbCtx, cancelDB := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancelDB()

	// 入队后重新校验 Agent、目录、会话与模型
	agent, err := findAgentByIdForUser(dbCtx, task.agent.Id, task.userId)
	if err != nil {
		finishRunError(task, "agent is not available: "+err.Error())
		return
	}
	if _, err := agentAbsoluteDir(agent); err != nil {
		finishRunError(task, "agent directory is not available: "+err.Error())
		return
	}
	model, err := findRuntimeModel(dbCtx, agent, task.userId)
	if err != nil {
		finishRunError(task, err.Error())
		return
	}
	conversation := task.conversation
	if !task.ephemeral {
		conversation, err = findConversationForUser(dbCtx, task.conversation.Id, agent.Id, task.userId)
		if err != nil || conversation.Status != 1 {
			finishRunError(task, "conversation is not available")
			return
		}
	}

	// 知识库优先以项目目录链接提供给 Codex 按需读取,链接不可用时回退到文本注入
	knowledgeContext, knowledgeLinked, knowledgeLinkErr := syncAgentKnowledgeLinks(dbCtx, agent, task.userId)
	if knowledgeLinkErr != nil {
		FuncLogError(dbCtx, knowledgeLinkErr)
	}
	if !knowledgeLinked {
		knowledgeContext = buildKnowledgeContext(dbCtx, agent, task.userId)
	}

	input := task.content
	if task.inputContent != "" {
		input = task.inputContent
	}
	if knowledgeContext != "" {
		input = knowledgeContext + "\n\n" + input
	}

	// 保存用户消息
	if !task.ephemeral {
		if err := insertMessage(dbCtx, conversation.Id, task.userId, "user", task.content, ""); err != nil {
			finishRunError(task, "save user message failed: "+err.Error())
			return
		}
	}

	updateRunStarted(task.run.Id, task.userId)

	dir, err := agentAbsoluteDir(agent)
	if err != nil {
		finishRunError(task, err.Error())
		return
	}
	imagePaths := make([]string, 0, len(task.attachments))
	for _, attachment := range task.attachments {
		if !attachment.Image {
			continue
		}
		if abs, err := chatAttachmentAbsolutePath(dir, attachment.Path); err == nil {
			imagePaths = append(imagePaths, abs)
		}
	}
	result, err := runCodexTurn(task.ctx, codexTurnRequest{
		Executable:       codexExecutablePath,
		Standalone:       settings.CodexStandalone,
		CodexHome:        codexHomePath,
		Cwd:              dir,
		Model:            model,
		Instructions:     agent.Instructions,
		ThreadID:         conversation.AppServerThreadId,
		Input:            input,
		ImagePaths:       imagePaths,
		Timeout:          runTimeout(),
		OnDelta:          task.emitDelta,
		OnReasoningDelta: task.emitReasoningDelta,
		OnReasoning:      task.setReasoning,
		OnStep: func(step codexStep) {
			task.emitStep(runStep{
				Id:     step.Id,
				Kind:   step.Kind,
				Title:  step.Title,
				Detail: step.Detail,
				Status: step.Status,
			})
		},
	})
	if err != nil {
		task.mu.Lock()
		reason := task.cancelReason
		task.mu.Unlock()
		switch {
		case reason == runStateCancelled:
			updateRunFinished(task.run.Id, task.userId, runStateCancelled)
			task.finish(runStateCancelled, "", runStateCancelled)
		case task.ctx.Err() == context.DeadlineExceeded:
			updateRunFinished(task.run.Id, task.userId, "timeout")
			task.finish(runStateFailed, "", "timeout")
		case task.ctx.Err() == context.Canceled:
			updateRunFinished(task.run.Id, task.userId, "cancelled")
			task.finish(runStateCancelled, "", "cancelled")
		default:
			FuncLogError(context.Background(), err)
			message := publicRunError(err)
			updateRunFinished(task.run.Id, task.userId, message)
			task.finish(runStateFailed, "", message)
		}
		return
	}

	if err := saveRunSuccess(task, model, result); err != nil {
		message := "保存回合结果失败"
		FuncLogError(context.Background(), err)
		updateRunFinished(task.run.Id, task.userId, message)
		task.finish(runStateFailed, "", message)
		return
	}
	task.finish(runStateCompleted, result.Text, "")
}

// finishRunError 任务失败收尾
func finishRunError(task *runTask, message string) {
	message = strings.TrimSpace(message)
	if message == "" {
		message = "run failed"
	}
	FuncLogError(context.Background(), errors.New(message))
	publicMessage := publicRunError(errors.New(message))
	updateRunFinished(task.run.Id, task.userId, publicMessage)
	task.finish(runStateFailed, "", publicMessage)
}

// publicRunError 对外暴露的错误信息,去掉内部诊断细节
func publicRunError(err error) string {
	if err == nil {
		return ""
	}
	message := strings.TrimSpace(err.Error())
	switch {
	case strings.Contains(message, "超时") || strings.Contains(message, "DeadlineExceeded"):
		return "回合执行超时"
	case strings.Contains(message, "401") || strings.Contains(strings.ToLower(message), "unauthorized"):
		return "模型服务认证失败,请检查 models.api_key"
	case strings.Contains(message, "403") || strings.Contains(strings.ToLower(message), "forbidden"):
		return "模型服务拒绝访问,请检查 models 配置"
	case strings.Contains(message, "404") || strings.Contains(strings.ToLower(message), "not found"):
		return "模型服务未找到接口或模型,请检查 models.base_url 与 models.model_name"
	case strings.Contains(message, "429") || strings.Contains(strings.ToLower(message), "rate limit"):
		return "模型服务限流,请稍后重试"
	case strings.Contains(message, "可执行文件") || strings.Contains(message, "未配置 Codex App Server"):
		return "Codex App Server 不可用,请检查 settings.codex_executable"
	case strings.Contains(message, "模型") || strings.Contains(message, "base_url"):
		if len(message) > 300 {
			message = message[:300]
		}
		return message
	case strings.Contains(message, "空回复"):
		return "App Server 返回了空回复"
	case strings.Contains(message, "大小上限"):
		return "App Server 回复超过大小上限"
	default:
		return "回合执行失败,请检查模型服务与 App Server 配置"
	}
}

// runStateFromAgentRun 根据台账推导对外状态
func runStateFromAgentRun(run AgentRun) string {
	if run.Status == 1 {
		if run.StartedAt == "" {
			return runStateQueued
		}
		return runStateRunning
	}
	if run.ErrorSummary == runStateCancelled {
		return runStateCancelled
	}
	if run.ErrorSummary != "" {
		return runStateFailed
	}
	return runStateCompleted
}

// findRunForUser 查询用户可访问的任务
func findRunForUser(ctx context.Context, runId string, agentId string, userId string) (AgentRun, error) {
	agent, err := findAgentForUser(ctx, agentId, userId)
	if err != nil {
		return AgentRun{}, err
	}
	finder := zorm.NewSelectFinder(tableAgentRunsName).Append(
		"WHERE id=? AND agent_id=? AND user_id=?", runId, agent.Id, userId)
	run := AgentRun{}
	has, err := zorm.QueryRow(ctx, finder, &run)
	if err != nil {
		return run, err
	}
	if !has {
		return run, errResourceNotFound
	}
	return run, nil
}

// listActiveRuns 查询用户会话当前排队或执行中的任务
func listActiveRuns(ctx context.Context, conversationId string, userId string) ([]AgentRun, error) {
	finder := zorm.NewSelectFinder(tableAgentRunsName).Append(
		"WHERE conversation_id=? AND user_id=? AND status=1 ORDER BY created_at, id", conversationId, userId)
	runs := make([]AgentRun, 0)
	if err := zorm.Query(ctx, finder, &runs, nil); err != nil {
		return nil, err
	}
	return runs, nil
}
