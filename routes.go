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
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gitee.com/chunanyong/zorm"
	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
)

// registerRoutes 注册全部 HTTP 路由
func registerRoutes(h *server.Hertz) {
	// 登录不需要 JWT
	h.POST("/api/v1/auth/login", funcLogin)

	api := h.Group("/api/v1")
	api.Use(authMiddleware())
	{
		api.GET("/auth/me", funcMe)
		api.GET("/models", funcModels)

		api.GET("/agents", funcListAgents)
		api.POST("/agents", funcCreateAgent)
		api.PATCH("/agents/:id", funcUpdateAgent)
		api.DELETE("/agents/:id", funcArchiveAgent)
		api.POST("/agents/:id/attachments", funcUploadChatAttachment)
		api.DELETE("/agents/:id/attachments/:attachment", funcDeleteChatAttachment)

		api.GET("/knowledge-bases", funcListKnowledgeBases)
		api.POST("/knowledge-bases", funcCreateKnowledgeBase)
		api.PATCH("/knowledge-bases/:id", funcUpdateKnowledgeBase)
		api.DELETE("/knowledge-bases/:id", funcArchiveKnowledgeBase)

		api.GET("/knowledge-bases/:id/files", funcListKnowledgeFiles)
		api.POST("/knowledge-bases/:id/files", funcUploadKnowledgeFile)
		api.GET("/knowledge-bases/:id/files/:file", funcDownloadKnowledgeFile)
		api.DELETE("/knowledge-bases/:id/files/:file", funcDeleteKnowledgeFile)

		api.GET("/agents/:id/knowledge-bases", funcAgentKnowledgeBases)
		api.PUT("/agents/:id/knowledge-bases/:kb", funcBindKnowledgeBase)
		api.DELETE("/agents/:id/knowledge-bases/:kb", funcUnbindKnowledgeBase)

		api.GET("/agents/:id/conversations", funcListConversations)
		api.POST("/agents/:id/conversations", funcCreateConversation)
		api.PATCH("/agents/:id/conversations/:conversation", funcUpdateConversation)
		api.DELETE("/agents/:id/conversations/:conversation", funcDeleteConversation)
		api.GET("/agents/:id/conversations/:conversation/messages", funcConversationMessages)
		api.POST("/agents/:id/conversations/:conversation/turns", funcCreateTurn)
		api.GET("/agents/:id/conversations/:conversation/turns", funcListActiveTurns)

		api.GET("/agents/:id/runs/:run", funcGetRun)
		api.DELETE("/agents/:id/runs/:run", funcCancelRun)

		api.GET("/api-keys", funcListApiKeys)
		api.POST("/api-keys", funcCreateApiKey)
		api.DELETE("/api-keys/:id", funcRevokeApiKey)
	}

	// OpenAI 兼容接口
	v1 := h.Group("/v1")
	v1.Use(apiKeyMiddleware())
	{
		v1.GET("/models", funcOpenAIModels)
		v1.POST("/chat/completions", funcOpenAIChatCompletions)
	}

	// 前端静态资源与页面路由，支持直接访问和刷新
	h.GET("/", funcFrontIndex)
	h.HEAD("/", funcFrontIndex)
	for _, page := range []string{"/login", "/agents", "/agents/:id", "/knowledge", "/api-keys"} {
		h.GET(page, funcFrontIndex)
		h.HEAD(page, funcFrontIndex)
	}
	h.GET("/assets/*filepath", funcFrontAsset)
}

// funcLogin 管理接口登录
func funcLogin(ctx context.Context, c *app.RequestContext) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if email == "" || body.Password == "" {
		retError(c, http.StatusUnauthorized, "email or password is incorrect")
		return
	}
	user, err := findUserByEmail(ctx, email)
	if err != nil || user.Status != 1 || !verifyPassword(body.Password, user.PasswordHash) {
		retError(c, http.StatusUnauthorized, "email or password is incorrect")
		return
	}
	token, expiresAt, err := newJWTToken(user.Id)
	if err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "sign token failed")
		return
	}
	retJson(c, http.StatusOK, map[string]interface{}{
		"token":      token,
		"expires_at": time.Unix(expiresAt, 0).Format(time.RFC3339),
	})
}

// funcMe 当前用户信息
func funcMe(ctx context.Context, c *app.RequestContext) {
	user, err := findUserById(ctx, currentUserId(c))
	if err != nil {
		retError(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	retJson(c, http.StatusOK, map[string]interface{}{
		"id":          user.Id,
		"email":       user.Email,
		"system_role": user.SystemRole,
	})
}

// funcModels 返回激活的模型预设
func funcModels(ctx context.Context, c *app.RequestContext) {
	finder := zorm.NewSelectFinder(tableModelsName).Append(
		"WHERE status=1 AND (user_id=? OR user_id=?) ORDER BY id", "", currentUserId(c))
	models := make([]Model, 0)
	if err := zorm.Query(ctx, finder, &models, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query models failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(models))
	for _, model := range models {
		data = append(data, map[string]interface{}{
			"id":               model.Id,
			"name":             model.Name,
			"model":            model.ModelName,
			"reasoning_effort": model.ReasoningEffort,
			"service_tier":     model.ServiceTier,
			"status":           model.Status,
		})
	}
	retJson(c, http.StatusOK, data)
}

// funcListAgents 查询当前用户的 Agent
func funcListAgents(ctx context.Context, c *app.RequestContext) {
	finder := zorm.NewSelectFinder(tableAgentsName).Append(
		"WHERE user_id=? AND status=1 ORDER BY id", currentUserId(c))
	agents := make([]Agent, 0)
	if err := zorm.Query(ctx, finder, &agents, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query agents failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(agents))
	for _, agent := range agents {
		data = append(data, agentResponse(agent))
	}
	retJson(c, http.StatusOK, data)
}

// agentResponse Agent 对外结构
func agentResponse(agent Agent) map[string]interface{} {
	return map[string]interface{}{
		"id":           agent.Id,
		"name":         agent.Name,
		"instructions": agent.Instructions,
		"model_id":     agent.ModelId,
		"status":       agent.Status,
	}
}

// funcCreateAgent 创建 Agent
func funcCreateAgent(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	var body struct {
		Name         string `json:"name"`
		Instructions string `json:"instructions"`
		ModelID      string `json:"model_id"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		retError(c, http.StatusBadRequest, "name cannot be empty")
		return
	}
	if body.ModelID != "" {
		model, err := findModelForUser(ctx, body.ModelID, userId)
		if err != nil || model.Status != 1 {
			retError(c, http.StatusBadRequest, "model profile is not available")
			return
		}
	}
	agentId := generateStringID()
	if _, err := createAgentDirectory(agentId); err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create agent directory failed")
		return
	}
	agent := Agent{
		Id:           agentId,
		UserId:       userId,
		Name:         name,
		Instructions: body.Instructions,
		RootPath:     agentRootRelativePath(agentId),
		ModelId:      body.ModelID,
		Status:       1,
	}
	if _, err := execInsert(ctx, &agent); err != nil {
		removeAgentDirectory(agentId)
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create agent failed")
		return
	}
	retJson(c, http.StatusCreated, agentResponse(agent))
}

// funcUpdateAgent 修改 Agent
func funcUpdateAgent(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	var body struct {
		Name         *string `json:"name"`
		Instructions *string `json:"instructions"`
		ModelID      *string `json:"model_id"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	clauses := make([]string, 0, 3)
	args := make([]interface{}, 0, 5)
	if body.Name != nil {
		name := strings.TrimSpace(*body.Name)
		if name == "" {
			retError(c, http.StatusBadRequest, "name cannot be empty")
			return
		}
		clauses = append(clauses, "name=?")
		args = append(args, name)
	}
	if body.Instructions != nil {
		clauses = append(clauses, "instructions=?")
		args = append(args, *body.Instructions)
	}
	if body.ModelID != nil {
		if *body.ModelID != "" {
			model, err := findModelForUser(ctx, *body.ModelID, userId)
			if err != nil || model.Status != 1 {
				retError(c, http.StatusBadRequest, "model profile is not available")
				return
			}
		}
		clauses = append(clauses, "model_id=?")
		args = append(args, *body.ModelID)
	}
	if len(clauses) == 0 {
		retNoContent(c)
		return
	}
	args = append(args, agent.Id, userId)
	finder := zorm.NewUpdateFinder(tableAgentsName).Append(
		strings.Join(clauses, ",")+" WHERE id=? AND user_id=?", args...)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "update agent failed")
		return
	}
	retNoContent(c)
}

// funcArchiveAgent 归档 Agent
func funcArchiveAgent(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	finder := zorm.NewUpdateFinder(tableAgentsName).Append(
		"status=0 WHERE id=? AND user_id=?", agent.Id, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "archive agent failed")
		return
	}
	if agentDir, dirErr := agentAbsoluteDir(agent); dirErr == nil {
		_ = clearAgentKnowledgeLinks(agentDir)
	}
	retNoContent(c)
}

// funcListKnowledgeBases 查询当前用户的知识库
func funcListKnowledgeBases(ctx context.Context, c *app.RequestContext) {
	finder := zorm.NewSelectFinder(tableKnowledgeBasesName).Append(
		"WHERE user_id=? AND status=1 ORDER BY id", currentUserId(c))
	knowledgeBases := make([]KnowledgeBase, 0)
	if err := zorm.Query(ctx, finder, &knowledgeBases, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query knowledge bases failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(knowledgeBases))
	for _, kb := range knowledgeBases {
		data = append(data, knowledgeBaseResponse(kb))
	}
	retJson(c, http.StatusOK, data)
}

// knowledgeBaseResponse 知识库对外结构
func knowledgeBaseResponse(kb KnowledgeBase) map[string]interface{} {
	return map[string]interface{}{
		"id":          kb.Id,
		"name":        kb.Name,
		"description": kb.Description,
		"status":      kb.Status,
	}
}

// funcCreateKnowledgeBase 创建知识库
func funcCreateKnowledgeBase(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	var body struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		retError(c, http.StatusBadRequest, "name cannot be empty")
		return
	}

	kbId := generateStringID()
	if _, err := createKnowledgeBaseDirectory(userId, kbId); err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create knowledge base directory failed")
		return
	}
	kb := KnowledgeBase{
		Id:          kbId,
		UserId:      userId,
		Name:        name,
		Description: strings.TrimSpace(body.Description),
		RootPath:    knowledgeBaseRootRelativePath(userId, kbId),
		Status:      1,
		Files:       KnowledgeFiles{},
	}
	if _, err := execInsert(ctx, &kb); err != nil {
		removeKnowledgeBaseDirectory(userId, kbId)
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create knowledge base failed")
		return
	}
	retJson(c, http.StatusCreated, knowledgeBaseResponse(kb))
}

// funcUpdateKnowledgeBase 修改知识库名称和简介说明
func funcUpdateKnowledgeBase(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	var body struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	clauses := make([]string, 0, 2)
	args := make([]interface{}, 0, 4)
	if body.Name != nil {
		name := strings.TrimSpace(*body.Name)
		if name == "" {
			retError(c, http.StatusBadRequest, "name cannot be empty")
			return
		}
		clauses = append(clauses, "name=?")
		args = append(args, name)
	}
	if body.Description != nil {
		clauses = append(clauses, "description=?")
		args = append(args, strings.TrimSpace(*body.Description))
	}
	if len(clauses) == 0 {
		retNoContent(c)
		return
	}
	args = append(args, kb.Id, userId)
	finder := zorm.NewUpdateFinder(tableKnowledgeBasesName).Append(
		strings.Join(clauses, ",")+" WHERE id=? AND user_id=?", args...)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "update knowledge base failed")
		return
	}
	if body.Name != nil {
		syncAgentsBoundToKnowledgeBase(ctx, kb.Id, userId)
	}
	retNoContent(c)
}

// funcArchiveKnowledgeBase 归档知识库
func funcArchiveKnowledgeBase(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	finder := zorm.NewUpdateFinder(tableKnowledgeBasesName).Append(
		"status=0 WHERE id=? AND user_id=?", kb.Id, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "archive knowledge base failed")
		return
	}
	syncAgentsBoundToKnowledgeBase(ctx, kb.Id, userId)
	retNoContent(c)
}

// funcListKnowledgeFiles 查询知识库文件
func funcListKnowledgeFiles(ctx context.Context, c *app.RequestContext) {
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), currentUserId(c))
	if err != nil || kb.Status != 1 {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	retJson(c, http.StatusOK, kb.Files)
}

// funcUploadKnowledgeFile 上传知识库文件
func funcUploadKnowledgeFile(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), userId)
	if err != nil || kb.Status != 1 {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	fileHeader, err := c.FormFile("file")
	if err != nil {
		retError(c, http.StatusBadRequest, "file is required")
		return
	}
	if fileHeader.Size > maxUploadFileSize {
		retError(c, http.StatusBadRequest, "file cannot exceed 1MiB")
		return
	}
	file, err := fileHeader.Open()
	if err != nil {
		retError(c, http.StatusBadRequest, "open upload file failed")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxUploadFileSize+1))
	if err != nil {
		retError(c, http.StatusBadRequest, "read upload file failed")
		return
	}
	if len(data) > maxUploadFileSize {
		retError(c, http.StatusBadRequest, "file cannot exceed 1MiB")
		return
	}
	metadata, err := uploadKnowledgeFile(ctx, kb, userId, fileHeader.Filename, data)
	if err != nil {
		var kbErr *kbError
		if errors.As(err, &kbErr) {
			retError(c, kbErr.Status, kbErr.Message)
			return
		}
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "upload file failed")
		return
	}
	retJson(c, http.StatusCreated, metadata)
}

// funcDownloadKnowledgeFile 下载知识库原件
func funcDownloadKnowledgeFile(ctx context.Context, c *app.RequestContext) {
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), currentUserId(c))
	if err != nil || kb.Status != 1 {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	file, _, exists := findKnowledgeFile(kb, c.Param("file"))
	if !exists {
		retError(c, http.StatusNotFound, "file not found")
		return
	}
	abs, err := knowledgeFileAbsolutePath(kb, file.RelativePath)
	if err != nil || !pathExist(abs) {
		retError(c, http.StatusNotFound, "file not found")
		return
	}
	c.FileAttachment(abs, file.Name)
}

// funcDeleteKnowledgeFile 删除知识库文件
func funcDeleteKnowledgeFile(ctx context.Context, c *app.RequestContext) {
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("id"), currentUserId(c))
	if err != nil || kb.Status != 1 {
		retError(c, http.StatusNotFound, "knowledge base not found")
		return
	}
	if err := deleteKnowledgeFile(ctx, kb, c.Param("file")); err != nil {
		if errors.Is(err, errResourceNotFound) {
			retError(c, http.StatusNotFound, "file not found")
			return
		}
		retError(c, http.StatusInternalServerError, "delete file failed")
		return
	}
	retNoContent(c)
}

// funcAgentKnowledgeBases 查询 Agent 可用的知识库
func funcAgentKnowledgeBases(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	boundIds := make([]string, 0)
	boundFinder := zorm.NewSelectFinder(tableAgentKnowledgeBasesName, "knowledge_base_id").Append(
		"WHERE agent_id=? AND user_id=? ORDER BY created_at, knowledge_base_id", agent.Id, userId)
	if err := zorm.Query(ctx, boundFinder, &boundIds, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query knowledge bases failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(boundIds))
	for _, knowledgeBaseId := range boundIds {
		kb, err := findKnowledgeBaseForUser(ctx, knowledgeBaseId, userId)
		if err != nil || kb.Status != 1 {
			continue
		}
		data = append(data, map[string]interface{}{"id": kb.Id, "name": kb.Name})
	}
	retJson(c, http.StatusOK, data)
}

// funcBindKnowledgeBase 绑定知识库到 Agent,幂等
func funcBindKnowledgeBase(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	kb, err := findKnowledgeBaseForUser(ctx, c.Param("kb"), userId)
	if err != nil || kb.Status != 1 {
		retError(c, http.StatusBadRequest, "knowledge base is not available")
		return
	}
	if agentKnowledgeBaseExists(ctx, agent.Id, kb.Id, userId) {
		if _, _, err := syncAgentKnowledgeLinks(ctx, agent, userId); err != nil {
			FuncLogError(ctx, err)
		}
		retNoContent(c)
		return
	}
	link := AgentKnowledgeBase{
		AgentId:         agent.Id,
		KnowledgeBaseId: kb.Id,
		UserId:          userId,
		CreatedAt:       nowDBTime(),
	}
	if _, err := execInsert(ctx, &link); err != nil {
		// 并发重复绑定由唯一约束保证,重复时同样返回 204
		if agentKnowledgeBaseExists(ctx, agent.Id, kb.Id, userId) {
			if _, _, syncErr := syncAgentKnowledgeLinks(ctx, agent, userId); syncErr != nil {
				FuncLogError(ctx, syncErr)
			}
			retNoContent(c)
			return
		}
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "bind knowledge base failed")
		return
	}
	if _, _, err := syncAgentKnowledgeLinks(ctx, agent, userId); err != nil {
		FuncLogError(ctx, err)
	}
	retNoContent(c)
}

// funcUnbindKnowledgeBase 解绑知识库
func funcUnbindKnowledgeBase(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	finder := zorm.NewDeleteFinder(tableAgentKnowledgeBasesName).Append(
		"WHERE agent_id=? AND knowledge_base_id=? AND user_id=?", agent.Id, c.Param("kb"), userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "unbind knowledge base failed")
		return
	}
	if _, _, err := syncAgentKnowledgeLinks(ctx, agent, userId); err != nil {
		FuncLogError(ctx, err)
	}
	retNoContent(c)
}

// agentKnowledgeBaseExists 判断绑定是否存在
func agentKnowledgeBaseExists(ctx context.Context, agentId string, knowledgeBaseId string, userId string) bool {
	finder := zorm.NewSelectFinder(tableAgentKnowledgeBasesName, "count(*)").Append(
		"WHERE agent_id=? AND knowledge_base_id=? AND user_id=?", agentId, knowledgeBaseId, userId)
	count := 0
	if _, err := zorm.QueryRow(ctx, finder, &count); err != nil {
		return false
	}
	return count > 0
}

// funcListConversations 查询会话
func funcListConversations(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	finder := zorm.NewSelectFinder(tableConversationsName).Append(
		"WHERE agent_id=? AND user_id=? AND status=1 ORDER BY id", agent.Id, userId)
	conversations := make([]Conversation, 0)
	if err := zorm.Query(ctx, finder, &conversations, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query conversations failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(conversations))
	for _, conversation := range conversations {
		data = append(data, map[string]interface{}{"id": conversation.Id, "title": conversation.Title})
	}
	retJson(c, http.StatusOK, data)
}

// funcCreateConversation 创建会话
func funcCreateConversation(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentByIdForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	var body struct {
		Title string `json:"title"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" {
		retError(c, http.StatusBadRequest, "title cannot be empty")
		return
	}
	conversation := Conversation{
		Id:      generateStringID(),
		AgentId: agent.Id,
		UserId:  userId,
		Title:   title,
		Status:  1,
	}
	if _, err := execInsert(ctx, &conversation); err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create conversation failed")
		return
	}
	retJson(c, http.StatusCreated, map[string]interface{}{"id": conversation.Id, "title": conversation.Title})
}

// funcUpdateConversation 修改会话标题
func funcUpdateConversation(ctx context.Context, c *app.RequestContext) {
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
	var body struct {
		Title *string `json:"title"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	if body.Title == nil {
		retError(c, http.StatusBadRequest, "title is required")
		return
	}
	title := strings.TrimSpace(*body.Title)
	if title == "" {
		retError(c, http.StatusBadRequest, "title cannot be empty")
		return
	}
	finder := zorm.NewUpdateFinder(tableConversationsName).Append(
		"title=? WHERE id=? AND agent_id=? AND user_id=?", title, conversation.Id, agent.Id, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "update conversation failed")
		return
	}
	retNoContent(c)
}

// funcDeleteConversation 删除会话及其消息和运行记录
func funcDeleteConversation(ctx context.Context, c *app.RequestContext) {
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
	activeFinder := zorm.NewSelectFinder(tableAgentRunsName, "count(*)").Append(
		"WHERE conversation_id=? AND user_id=? AND status=1", conversation.Id, userId)
	activeCount := 0
	if _, err := zorm.QueryRow(ctx, activeFinder, &activeCount); err != nil {
		retError(c, http.StatusInternalServerError, "query conversation runs failed")
		return
	}
	if activeCount > 0 {
		retError(c, http.StatusConflict, "conversation has active runs")
		return
	}
	_, err = zorm.Transaction(ctx, func(ctx context.Context) (interface{}, error) {
		if _, err := zorm.UpdateFinder(ctx, zorm.NewDeleteFinder(tableMessagesName).Append(
			"WHERE conversation_id=? AND user_id=?", conversation.Id, userId)); err != nil {
			return nil, err
		}
		if _, err := zorm.UpdateFinder(ctx, zorm.NewDeleteFinder(tableAgentRunsName).Append(
			"WHERE conversation_id=? AND user_id=? AND status=0", conversation.Id, userId)); err != nil {
			return nil, err
		}
		if _, err := zorm.UpdateFinder(ctx, zorm.NewDeleteFinder(tableConversationsName).Append(
			"WHERE id=? AND agent_id=? AND user_id=?", conversation.Id, agent.Id, userId)); err != nil {
			return nil, err
		}
		return nil, nil
	})
	if err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "delete conversation failed")
		return
	}
	retNoContent(c)
}

// funcConversationMessages 分页查询会话消息
func funcConversationMessages(ctx context.Context, c *app.RequestContext) {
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
	limit := 20
	if rawLimit := c.Query("limit"); rawLimit != "" {
		parsed, parseErr := strconv.Atoi(rawLimit)
		if parseErr != nil || parsed <= 0 {
			retError(c, http.StatusBadRequest, "invalid limit")
			return
		}
		limit = parsed
	}
	if limit > 100 {
		limit = 100
	}
	finder := zorm.NewSelectFinder(tableMessagesName).Append(
		"WHERE conversation_id=? AND user_id=?", conversation.Id, userId)
	if before := c.Query("before"); before != "" {
		beforeCreatedAt, beforeId, ok := strings.Cut(before, "|")
		if !ok || beforeCreatedAt == "" || beforeId == "" {
			retError(c, http.StatusBadRequest, "invalid message cursor")
			return
		}
		finder.Append(
			"AND (created_at < ? OR (created_at = ? AND id < ?))",
			beforeCreatedAt, beforeCreatedAt, beforeId)
	}
	finder.Append("ORDER BY created_at DESC, id DESC LIMIT ?", limit+1)
	messages := make([]Message, 0, limit+1)
	if err := zorm.Query(ctx, finder, &messages, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query messages failed")
		return
	}
	hasMore := len(messages) > limit
	if hasMore {
		messages = messages[:limit]
	}
	nextCursor := ""
	if hasMore && len(messages) > 0 {
		oldest := messages[len(messages)-1]
		nextCursor = string(oldest.CreatedAt) + "|" + oldest.Id
	}
	for left, right := 0, len(messages)-1; left < right; left, right = left+1, right-1 {
		messages[left], messages[right] = messages[right], messages[left]
	}
	data := make([]map[string]interface{}, 0, len(messages))
	for _, message := range messages {
		data = append(data, map[string]interface{}{
			"id":         message.Id,
			"role":       message.Role,
			"content":    message.Content,
			"created_at": message.CreatedAt,
		})
	}
	retJson(c, http.StatusOK, map[string]interface{}{
		"messages":    data,
		"has_more":    hasMore,
		"next_cursor": nextCursor,
	})
}

// funcListApiKeys 查询 API Key
func funcListApiKeys(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	finder := zorm.NewSelectFinder(tableApiKeysName).Append(
		"WHERE user_id=? ORDER BY created_at, id", userId)
	apiKeys := make([]ApiKey, 0)
	if err := zorm.Query(ctx, finder, &apiKeys, nil); err != nil {
		retError(c, http.StatusInternalServerError, "query api keys failed")
		return
	}
	data := make([]map[string]interface{}, 0, len(apiKeys))
	for _, apiKey := range apiKeys {
		data = append(data, map[string]interface{}{
			"id":           apiKey.Id,
			"name":         apiKey.Name,
			"last_used_at": apiKey.LastUsedAt,
			"expires_at":   apiKey.ExpiresAt,
			"revoked_at":   apiKey.RevokedAt,
			"created_at":   apiKey.CreatedAt,
		})
	}
	retJson(c, http.StatusOK, data)
}

// funcCreateApiKey 创建 API Key,明文只返回一次
func funcCreateApiKey(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	var body struct {
		Name string `json:"name"`
	}
	if err := c.BindJSON(&body); err != nil {
		retError(c, http.StatusBadRequest, "invalid request body")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		retError(c, http.StatusBadRequest, "name cannot be empty")
		return
	}
	plainKey, err := newApiKeyPlaintext()
	if err != nil {
		retError(c, http.StatusInternalServerError, "generate api key failed")
		return
	}
	apiKey := ApiKey{
		Id:        generateStringID(),
		UserId:    userId,
		KeyHash:   sha256Hex(plainKey),
		Name:      name,
		CreatedAt: nowDBTime(),
	}
	if _, err := execInsert(ctx, &apiKey); err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "create api key failed")
		return
	}
	retJson(c, http.StatusCreated, map[string]interface{}{"id": apiKey.Id, "key": plainKey})
}

// funcRevokeApiKey 撤销 API Key
func funcRevokeApiKey(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	apiKey, err := findApiKeyForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "api key not found")
		return
	}
	finder := zorm.NewUpdateFinder(tableApiKeysName).Append(
		"revoked_at=? WHERE id=? AND user_id=?", string(nowDBTime()), apiKey.Id, userId)
	if _, err := execUpdate(ctx, finder); err != nil {
		retError(c, http.StatusInternalServerError, "revoke api key failed")
		return
	}
	retNoContent(c)
}
