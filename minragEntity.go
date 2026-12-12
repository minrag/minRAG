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
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"time"

	"gitee.com/chunanyong/zorm"
)

// 数据库表名称,统一在实体文件中定义,查询和写入统一引用这些常量
const (
	// users 用户表
	tableUsersName = "users"
	// api_keys 应用 API Key 表
	tableApiKeysName = "api_keys"
	// models 模型预设表
	tableModelsName = "models"
	// settings 全局设置表,固定单行 id=1
	tableSettingsName = "settings"
	// agents 智能体表
	tableAgentsName = "agents"
	// knowledge_bases 知识库表
	tableKnowledgeBasesName = "knowledge_bases"
	// agent_knowledge_bases Agent 与共享知识库关联表
	tableAgentKnowledgeBasesName = "agent_knowledge_bases"
	// conversations 会话表
	tableConversationsName = "conversations"
	// messages 消息表
	tableMessagesName = "messages"
	// agent_runs 任务队列表
	tableAgentRunsName = "agent_runs"
)

// DBTime 数据库时间字段,SQLite 使用文本,PostgreSQL 使用时间戳
// DBTime 兼容两种驱动的读取
type DBTime string

// Value 实现 driver.Valuer 接口
func (t DBTime) Value() (driver.Value, error) {
	return string(t), nil
}

// Scan 实现 sql.Scanner 接口
func (t *DBTime) Scan(value interface{}) error {
	if value == nil {
		*t = ""
		return nil
	}
	switch v := value.(type) {
	case time.Time:
		*t = DBTime(v.Format("2006-01-02 15:04:05.000000"))
	case []byte:
		*t = DBTime(string(v))
	case string:
		*t = DBTime(v)
	default:
		return fmt.Errorf("DBTime: unsupported type %T", value)
	}
	return nil
}

// User 用户表
type User struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// Email 登录邮箱
	Email string `column:"email" json:"email"`

	// PasswordHash Argon2id 密码哈希
	PasswordHash string `column:"password_hash" json:"-"`

	// SystemRole 系统角色: admin 或 user
	SystemRole string `column:"system_role" json:"system_role"`

	// Status 状态 禁用(0),可用(1)
	Status int `column:"status" json:"status"`

	// CreatedAt 创建时间
	CreatedAt DBTime `column:"created_at" json:"created_at"`
}

// GetTableName 获取表名称
func (entity *User) GetTableName() string {
	return tableUsersName
}

// GetPKColumnName 获取主键字段名
func (entity *User) GetPKColumnName() string {
	return "id"
}

// ApiKey 应用 API Key
type ApiKey struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// UserId 所属用户
	UserId string `column:"user_id" json:"user_id"`

	// KeyHash 明文 Key 的 SHA-256 哈希
	KeyHash string `column:"key_hash" json:"-"`

	// Name 名称
	Name string `column:"name" json:"name"`

	// LastUsedAt 最近使用时间
	LastUsedAt DBTime `column:"last_used_at" json:"last_used_at"`

	// ExpiresAt 过期时间,空字符串表示不过期
	ExpiresAt DBTime `column:"expires_at" json:"expires_at"`

	// RevokedAt 撤销时间,空字符串表示未撤销
	RevokedAt DBTime `column:"revoked_at" json:"revoked_at"`

	// CreatedAt 创建时间
	CreatedAt DBTime `column:"created_at" json:"created_at"`
}

// GetTableName 获取表名称
func (entity *ApiKey) GetTableName() string {
	return tableApiKeysName
}

// GetPKColumnName 获取主键字段名
func (entity *ApiKey) GetPKColumnName() string {
	return "id"
}

// Model 模型预设
type Model struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// Name 展示名称
	Name string `column:"name" json:"name"`

	// ModelName 模型名称
	ModelName string `column:"model_name" json:"model"`

	// BaseUrl 模型服务基址
	BaseUrl string `column:"base_url" json:"base_url,omitempty"`

	// ApiKey 上游模型 API Key
	ApiKey string `column:"api_key" json:"-"`

	// ReasoningEffort 推理强度
	ReasoningEffort string `column:"reasoning_effort" json:"reasoning_effort"`

	// ServiceTier 服务档位
	ServiceTier string `column:"service_tier" json:"service_tier"`

	// Status 状态 禁用(0),可用(1)
	Status int `column:"status" json:"status"`
}

// GetTableName 获取表名称
func (entity *Model) GetTableName() string {
	return tableModelsName
}

// GetPKColumnName 获取主键字段名
func (entity *Model) GetPKColumnName() string {
	return "id"
}

// Setting 全局设置
type Setting struct {
	zorm.EntityStruct

	// Id 固定为 default-setting
	Id string `column:"id" json:"id"`

	// ServerPort Hertz 监听地址
	ServerPort string `column:"server_port" json:"server_port"`

	// Timeout Codex 回合执行超时,单位秒
	Timeout int `column:"timeout" json:"timeout"`

	// JwttokenKey JWT 存储预留字段
	JwttokenKey string `column:"jwttoken_key" json:"jwttoken_key"`

	// JwtSecret JWT 签发密钥
	JwtSecret string `column:"jwt_secret" json:"-"`

	// BasePath 页面、静态资源和 API 路由前缀
	BasePath string `column:"base_path" json:"base_path"`

	// Proxy 存储预留字段
	Proxy string `column:"proxy" json:"proxy"`

	// MaxRequestBodySize Hertz 请求体上限
	MaxRequestBodySize int `column:"max_request_body_size" json:"max_request_body_size"`

	// CodexExecutable App Server 可执行文件路径
	CodexExecutable string `column:"codex_executable" json:"codex_executable"`

	// CodexStandalone 是否独立版 App Server
	CodexStandalone bool `column:"codex_standalone" json:"codex_standalone"`

	// Markitdown Office 转换程序
	Markitdown string `column:"markitdown" json:"markitdown"`

	// AppServerVersion App Server 版本
	AppServerVersion string `column:"app_server_version" json:"app_server_version"`

	// CodexHome Codex 数据目录
	CodexHome string `column:"codex_home" json:"codex_home"`

	// DefaultModelId 全局默认模型
	DefaultModelId string `column:"default_model_id" json:"default_model_id"`

	// ApprovalPolicy 审批策略,后端固定为 never
	ApprovalPolicy string `column:"approval_policy" json:"approval_policy"`

	// SandboxPolicy 沙箱策略,默认 read-only,可通过 settings 放宽
	SandboxPolicy string `column:"sandbox_policy" json:"sandbox_policy"`

	// ProviderConfigRef Provider 配置引用,存储预留字段
	ProviderConfigRef string `column:"provider_config_ref" json:"provider_config_ref"`
}

// GetTableName 获取表名称
func (entity *Setting) GetTableName() string {
	return tableSettingsName
}

// GetPKColumnName 获取主键字段名
func (entity *Setting) GetPKColumnName() string {
	return "id"
}

// Agent 智能体
type Agent struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// OwnerUserId 所属用户
	OwnerUserId string `column:"owner_user_id" json:"owner_user_id"`

	// Name 名称
	Name string `column:"name" json:"name"`

	// Instructions 指令
	Instructions string `column:"instructions" json:"instructions"`

	// RootPath 工作目录,相对于 minragdatadir
	RootPath string `column:"root_path" json:"root_path"`

	// ModelProfileId 模型预设,空字符串表示使用全局默认模型
	ModelProfileId string `column:"model_profile_id" json:"model_profile_id"`

	// Status 状态 禁用/归档(0),活跃(1)
	Status int `column:"status" json:"status"`
}

// GetTableName 获取表名称
func (entity *Agent) GetTableName() string {
	return tableAgentsName
}

// GetPKColumnName 获取主键字段名
func (entity *Agent) GetPKColumnName() string {
	return "id"
}

// KnowledgeFile 知识库文件元数据,存储于 knowledge_bases.files JSON 数组
type KnowledgeFile struct {
	// Id 文件 ID
	Id string `json:"id"`

	// Name 逻辑文件名,用于展示和下载
	Name string `json:"name"`

	// RelativePath 原件相对路径
	RelativePath string `json:"relative_path"`

	// ConvertedPath 转换后的 Markdown 相对路径
	ConvertedPath string `json:"converted_path"`

	// ContentHash 内容 SHA-256
	ContentHash string `json:"content_hash"`

	// Size 原件大小
	Size int64 `json:"size"`

	// MediaType 媒体类型
	MediaType string `json:"media_type"`

	// ConversionStatus 转换状态
	ConversionStatus string `json:"conversion_status"`

	// ConverterVersion 转换器版本
	ConverterVersion string `json:"converter_version"`

	// ConversionError 转换错误
	ConversionError string `json:"conversion_error"`

	// UploadedBy 上传用户
	UploadedBy string `json:"uploaded_by"`

	// CreatedAt 创建时间
	CreatedAt DBTime `json:"created_at"`

	// UpdatedAt 更新时间
	UpdatedAt DBTime `json:"updated_at"`
}

// KnowledgeFiles 知识库文件集合,实现 driver.Valuer 和 sql.Scanner
// 使用结构体包装而不是切片,避免 zorm 把切片展开为 IN 参数
type KnowledgeFiles struct {
	Items []KnowledgeFile
}

// Value 实现 driver.Valuer 接口
func (files KnowledgeFiles) Value() (driver.Value, error) {
	items := files.Items
	if items == nil {
		items = []KnowledgeFile{}
	}
	b, err := json.Marshal(items)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

// Scan 实现 sql.Scanner 接口
func (files *KnowledgeFiles) Scan(value interface{}) error {
	var data []byte
	switch v := value.(type) {
	case nil:
		files.Items = []KnowledgeFile{}
		return nil
	case []byte:
		data = v
	case string:
		data = []byte(v)
	default:
		return fmt.Errorf("KnowledgeFiles: unsupported type %T", value)
	}
	if len(data) == 0 {
		data = []byte("[]")
	}
	files.Items = make([]KnowledgeFile, 0)
	return json.Unmarshal(data, &files.Items)
}

// MarshalJSON 保证空集合输出 JSON 数组
func (files KnowledgeFiles) MarshalJSON() ([]byte, error) {
	items := files.Items
	if items == nil {
		items = []KnowledgeFile{}
	}
	return json.Marshal(items)
}

// UnmarshalJSON 解析 JSON 数组
func (files *KnowledgeFiles) UnmarshalJSON(data []byte) error {
	files.Items = make([]KnowledgeFile, 0)
	return json.Unmarshal(data, &files.Items)
}

// KnowledgeBase 知识库
type KnowledgeBase struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// OwnerUserId 所属用户
	OwnerUserId string `column:"owner_user_id" json:"owner_user_id"`

	// Name 名称
	Name string `column:"name" json:"name"`

	// RootPath 文件目录,相对于 minragdatadir
	RootPath string `column:"root_path" json:"root_path"`

	// Status 状态 禁用/归档(0),活跃(1)
	Status int `column:"status" json:"status"`

	// Type 归属类型: shared, agent, conversation
	Type string `column:"type" json:"type"`

	// AgentId 所属 Agent
	AgentId string `column:"agent_id" json:"agent_id"`

	// ConversationId 所属会话
	ConversationId string `column:"conversation_id" json:"conversation_id"`

	// Files 文件元数据
	Files KnowledgeFiles `column:"files" json:"files"`
}

// GetTableName 获取表名称
func (entity *KnowledgeBase) GetTableName() string {
	return tableKnowledgeBasesName
}

// GetPKColumnName 获取主键字段名
func (entity *KnowledgeBase) GetPKColumnName() string {
	return "id"
}

// AgentKnowledgeBase Agent 与共享知识库的关联
type AgentKnowledgeBase struct {
	zorm.EntityStruct

	// AgentId Agent ID
	AgentId string `column:"agent_id" json:"agent_id"`

	// KnowledgeBaseId 知识库 ID
	KnowledgeBaseId string `column:"knowledge_base_id" json:"knowledge_base_id"`

	// OwnerUserId 所有者
	OwnerUserId string `column:"owner_user_id" json:"owner_user_id"`

	// CreatedAt 创建时间
	CreatedAt DBTime `column:"created_at" json:"created_at"`
}

// GetTableName 获取表名称
func (entity *AgentKnowledgeBase) GetTableName() string {
	return tableAgentKnowledgeBasesName
}

// GetPKColumnName 复合主键由业务控制,返回空字符串
func (entity *AgentKnowledgeBase) GetPKColumnName() string {
	return ""
}

// Conversation 会话
type Conversation struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// AgentId 所属 Agent
	AgentId string `column:"agent_id" json:"agent_id"`

	// UserId 所属用户
	UserId string `column:"user_id" json:"user_id"`

	// AppServerThreadId App Server 线程 ID
	AppServerThreadId string `column:"app_server_thread_id" json:"app_server_thread_id"`

	// Title 标题
	Title string `column:"title" json:"title"`

	// Status 状态 禁用(0),可用(1)
	Status int `column:"status" json:"status"`
}

// GetTableName 获取表名称
func (entity *Conversation) GetTableName() string {
	return tableConversationsName
}

// GetPKColumnName 获取主键字段名
func (entity *Conversation) GetPKColumnName() string {
	return "id"
}

// Message 消息
type Message struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// ConversationId 所属会话
	ConversationId string `column:"conversation_id" json:"conversation_id"`

	// AppServerItemId App Server 消息 ID
	AppServerItemId string `column:"app_server_item_id" json:"app_server_item_id"`

	// Role 角色
	Role string `column:"role" json:"role"`

	// Content 内容
	Content string `column:"content" json:"content"`

	// CreatedAt 创建时间
	CreatedAt DBTime `column:"created_at" json:"created_at"`
}

// GetTableName 获取表名称
func (entity *Message) GetTableName() string {
	return tableMessagesName
}

// GetPKColumnName 获取主键字段名
func (entity *Message) GetPKColumnName() string {
	return "id"
}

// AgentRun 任务队列台账
type AgentRun struct {
	zorm.EntityStruct

	// Id 主键
	Id string `column:"id" json:"id"`

	// AgentId 所属 Agent
	AgentId string `column:"agent_id" json:"agent_id"`

	// ConversationId 所属会话
	ConversationId string `column:"conversation_id" json:"conversation_id"`

	// ApiRequestId OpenAI 兼容请求 ID
	ApiRequestId string `column:"api_request_id" json:"api_request_id"`

	// AppServerThreadId App Server 线程 ID
	AppServerThreadId string `column:"app_server_thread_id" json:"app_server_thread_id"`

	// AppServerTurnId App Server 回合 ID
	AppServerTurnId string `column:"app_server_turn_id" json:"app_server_turn_id"`

	// ModelProfileId 使用的模型预设
	ModelProfileId string `column:"model_profile_id" json:"model_profile_id"`

	// Status 状态 待执行或执行中(1),已结束(0)
	Status int `column:"status" json:"status"`

	// CreatedAt 创建时间
	CreatedAt DBTime `column:"created_at" json:"created_at"`

	// StartedAt 开始执行时间
	StartedAt DBTime `column:"started_at" json:"started_at"`

	// FinishedAt 结束时间
	FinishedAt DBTime `column:"finished_at" json:"finished_at"`

	// ErrorSummary 错误摘要
	ErrorSummary string `column:"error_summary" json:"error_summary"`
}

// GetTableName 获取表名称
func (entity *AgentRun) GetTableName() string {
	return tableAgentRunsName
}

// GetPKColumnName 获取主键字段名
func (entity *AgentRun) GetPKColumnName() string {
	return "id"
}
