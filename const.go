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

const (
	// 默认名称
	appName = "minrag"

	// 基本目录
	datadir = "minragdatadir/"

	// 默认数据库连接配置文件
	defaultConfigFile = datadir + "config.yaml"

	// 前端构建产物目录
	frontDir = datadir + "front/"

	// 前端公共静态资源目录
	publicDir = datadir + "public/"

	// 用户知识库文件目录
	usersDir = datadir + "users/"

	// Codex App Server 目录
	codexBaseDir     = datadir + "codex-app-server/"
	codexAgentsDir   = codexBaseDir + "agents/"
	defaultCodexHome = codexBaseDir + "codex-home"

	// settings 表固定主键
	settingsId = "default-setting"

	// 认证上下文中的用户标识
	tokenUserId   = "userId"
	tokenUserRole = "userRole"

	// JWT 签发者
	jwtIssuer = "minrag"
	// 管理 JWT 有效期,单位秒(24小时)
	jwtExpiresSeconds = 24 * 60 * 60

	// 上传文件大小上限 100MiB
	maxUploadFileSize = 100 << 20
	// 每个知识库最多文件数
	maxFilesPerKnowledgeBase = 100
	// 单个文件注入上下文的大小上限 16KiB
	maxKnowledgeContextPerFile = 16 << 10
	// 知识库参考资料注入上下文的总大小上限 64KiB
	maxKnowledgeContextTotal = 64 << 10
	// 回合执行超时默认值,单位秒
	defaultTimeoutSeconds = 7200
	// 单个回合的输入上限 512KiB
	maxTurnContentSize = 512 << 10
	// 单个聊天附件上限 10MiB
	maxChatAttachmentSize = 10 << 20
	// 单条消息的附件数量上限
	maxChatAttachments = 8
	// App Server 回复大小上限 10MiB
	maxCodexReplySize = 10 << 20
	// OpenAI 兼容接口的输入文本上限 1MiB
	maxOpenAIInputSize = 1 << 20
	// 每个 Agent 排队及运行任务总容量
	maxRunQueueSize = 500
	// 全局排队及运行任务总容量
	maxGlobalRunQueueSize = 500
	// 全局同时执行的回合上限
	maxConcurrentRuns = 100
	// 每个 Agent 同时执行的回合上限
	maxAgentConcurrentRuns = 20

	// 版本号
	version = "v0.2.0"
)
