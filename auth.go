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
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"gitee.com/chunanyong/zorm"
	"github.com/cloudwego/hertz/pkg/app"
	"github.com/golang-jwt/jwt/v5"
)

// newJWTToken 创建管理接口的 HS256 JWT
func newJWTToken(userId string) (string, int64, error) {
	now := time.Now()
	expiresAt := now.Add(jwtExpiresSeconds * time.Second)
	claims := jwt.RegisteredClaims{
		Issuer:    jwtIssuer,
		Subject:   userId,
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(expiresAt),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString([]byte(settings.JwtSecret))
	if err != nil {
		return "", 0, err
	}
	return signed, expiresAt.Unix(), nil
}

// userIdByToken 根据 JWT 查询用户 ID
func userIdByToken(tokenString string) (string, error) {
	if tokenString == "" {
		return "", errors.New("token is empty")
	}
	token, err := jwt.ParseWithClaims(tokenString, &jwt.RegisteredClaims{}, func(token *jwt.Token) (interface{}, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return []byte(settings.JwtSecret), nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer(jwtIssuer), jwt.WithExpirationRequired())
	if err != nil || !token.Valid {
		return "", errors.New("invalid token")
	}
	claims, ok := token.Claims.(*jwt.RegisteredClaims)
	if !ok || claims.Subject == "" {
		return "", errors.New("invalid token claims")
	}
	return claims.Subject, nil
}

// bearerToken 解析 Authorization: Bearer xxx
func bearerToken(header []byte) string {
	value := strings.TrimSpace(string(header))
	if len(value) < 7 || !strings.EqualFold(value[:7], "bearer ") {
		return ""
	}
	return strings.TrimSpace(value[7:])
}

// authMiddleware 管理接口认证,每次请求重新读取用户状态与角色
func authMiddleware() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		userId, err := userIdByToken(bearerToken(c.GetHeader("Authorization")))
		if err != nil || userId == "" {
			retError(c, http.StatusUnauthorized, "unauthorized")
			c.Abort()
			return
		}
		user, err := findUserById(ctx, userId)
		if err != nil || user.Status != 1 {
			retError(c, http.StatusUnauthorized, "unauthorized")
			c.Abort()
			return
		}
		c.Set(tokenUserId, user.Id)
		c.Set(tokenUserRole, user.SystemRole)
	}
}

// apiKeyMiddleware OpenAI 兼容接口认证
func apiKeyMiddleware() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		plainKey := bearerToken(c.GetHeader("Authorization"))
		if plainKey == "" {
			retOpenAIError(c, http.StatusUnauthorized, "invalid api key")
			c.Abort()
			return
		}
		keyHash := sha256Hex(plainKey)
		apiKey, err := findApiKeyByHash(ctx, keyHash)
		if err != nil || apiKey.Id == "" {
			retOpenAIError(c, http.StatusUnauthorized, "invalid api key")
			c.Abort()
			return
		}
		if apiKey.RevokedAt != "" {
			retOpenAIError(c, http.StatusUnauthorized, "api key has been revoked")
			c.Abort()
			return
		}
		if apiKey.ExpiresAt != "" {
			expiresAt, err := parseDBTime(apiKey.ExpiresAt)
			if err != nil || time.Now().After(expiresAt) {
				retOpenAIError(c, http.StatusUnauthorized, "api key has expired")
				c.Abort()
				return
			}
		}
		user, err := findUserById(ctx, apiKey.UserId)
		if err != nil || user.Status != 1 {
			retOpenAIError(c, http.StatusUnauthorized, "unauthorized")
			c.Abort()
			return
		}
		// 成功后更新最近使用时间,失败不影响请求
		updateApiKeyLastUsed(ctx, apiKey.Id)
		c.Set(tokenUserId, user.Id)
		c.Set(tokenUserRole, user.SystemRole)
	}
}

// currentUserId 从请求上下文获取当前用户 ID
func currentUserId(c *app.RequestContext) string {
	value, exists := c.Get(tokenUserId)
	if !exists {
		return ""
	}
	userId, _ := value.(string)
	return userId
}

// sha256Hex 计算 SHA-256 十六进制字符串
func sha256Hex(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

// newApiKeyPlaintext 生成应用 API Key 明文
func newApiKeyPlaintext() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "minrag_" + hex.EncodeToString(buf), nil
}

// parseDBTime 解析数据库时间文本
func parseDBTime(value DBTime) (time.Time, error) {
	if value == "" {
		return time.Time{}, errors.New("empty time")
	}
	return time.ParseInLocation("2006-01-02 15:04:05.000000", string(value), time.Local)
}

// findUserById 根据 ID 查询用户
func findUserById(ctx context.Context, userId string) (User, error) {
	finder := zorm.NewSelectFinder(tableUsersName).Append("WHERE id=?", userId)
	user := User{}
	has, err := zorm.QueryRow(ctx, finder, &user)
	if err != nil {
		return user, err
	}
	if !has {
		return user, errors.New("user not found")
	}
	return user, nil
}

// findUserByEmail 根据邮箱查询用户
func findUserByEmail(ctx context.Context, email string) (User, error) {
	finder := zorm.NewSelectFinder(tableUsersName).Append("WHERE email=?", email)
	user := User{}
	has, err := zorm.QueryRow(ctx, finder, &user)
	if err != nil {
		return user, err
	}
	if !has {
		return user, errors.New("user not found")
	}
	return user, nil
}

// findApiKeyByHash 根据 Key 哈希查询 API Key
func findApiKeyByHash(ctx context.Context, keyHash string) (ApiKey, error) {
	finder := zorm.NewSelectFinder(tableApiKeysName).Append("WHERE key_hash=?", keyHash)
	apiKey := ApiKey{}
	has, err := zorm.QueryRow(ctx, finder, &apiKey)
	if err != nil {
		return apiKey, err
	}
	if !has {
		return apiKey, errors.New("api key not found")
	}
	return apiKey, nil
}

// updateApiKeyLastUsed 更新 API Key 最近使用时间
func updateApiKeyLastUsed(ctx context.Context, apiKeyId string) {
	finder := zorm.NewUpdateFinder(tableApiKeysName).Append("last_used_at=? WHERE id=?", string(nowDBTime()), apiKeyId)
	if _, err := execUpdate(ctx, finder); err != nil {
		FuncLogError(ctx, err)
	}
}

// findAgentForUser 查询用户拥有的 Agent
func findAgentForUser(ctx context.Context, agentId string, userId string) (Agent, error) {
	finder := zorm.NewSelectFinder(tableAgentsName).Append("WHERE id=? AND user_id=?", agentId, userId)
	agent := Agent{}
	has, err := zorm.QueryRow(ctx, finder, &agent)
	if err != nil {
		return agent, err
	}
	if !has {
		return agent, errResourceNotFound
	}
	return agent, nil
}

// findAgentByIdForUser 根据 ID 查询用户拥有的活跃 Agent
func findAgentByIdForUser(ctx context.Context, agentId string, userId string) (Agent, error) {
	agent, err := findAgentForUser(ctx, agentId, userId)
	if err != nil {
		return agent, err
	}
	if agent.Status != 1 {
		return agent, errResourceNotFound
	}
	return agent, nil
}

// findKnowledgeBaseForUser 查询用户拥有的知识库根节点
func findKnowledgeBaseForUser(ctx context.Context, knowledgeBaseId string, userId string) (KnowledgeBase, error) {
	finder := zorm.NewSelectFinder(tableKnowledgeBasesName).Append(
		"WHERE id=? AND user_id=? AND parent_id=?", knowledgeBaseId, userId, "")
	knowledgeBase := KnowledgeBase{}
	has, err := zorm.QueryRow(ctx, finder, &knowledgeBase)
	if err != nil {
		return knowledgeBase, err
	}
	if !has {
		return knowledgeBase, errResourceNotFound
	}
	return knowledgeBase, nil
}

// findConversationForUser 查询用户拥有且属于指定 Agent 的会话
func findConversationForUser(ctx context.Context, conversationId string, agentId string, userId string) (Conversation, error) {
	finder := zorm.NewSelectFinder(tableConversationsName).Append("WHERE id=? AND agent_id=? AND user_id=?", conversationId, agentId, userId)
	conversation := Conversation{}
	has, err := zorm.QueryRow(ctx, finder, &conversation)
	if err != nil {
		return conversation, err
	}
	if !has {
		return conversation, errResourceNotFound
	}
	return conversation, nil
}

// findApiKeyForUser 查询用户拥有的 API Key
func findApiKeyForUser(ctx context.Context, apiKeyId string, userId string) (ApiKey, error) {
	finder := zorm.NewSelectFinder(tableApiKeysName).Append("WHERE id=? AND user_id=?", apiKeyId, userId)
	apiKey := ApiKey{}
	has, err := zorm.QueryRow(ctx, finder, &apiKey)
	if err != nil {
		return apiKey, err
	}
	if !has {
		return apiKey, errResourceNotFound
	}
	return apiKey, nil
}

// findModelForUser 查询用户可用的模型预设: 部署级共享模型或本人模型
func findModelForUser(ctx context.Context, modelId string, userId string) (Model, error) {
	finder := zorm.NewSelectFinder(tableModelsName).Append(
		"WHERE id=? AND (user_id=? OR user_id=?)", modelId, "", userId)
	model := Model{}
	has, err := zorm.QueryRow(ctx, finder, &model)
	if err != nil {
		return model, err
	}
	if !has {
		return model, errResourceNotFound
	}
	return model, nil
}

// errResourceNotFound 资源不存在或无权访问
var errResourceNotFound = errors.New("resource not found")
