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
	"io"
	"net/http"

	"github.com/cloudwego/hertz/pkg/app"
)

// funcUploadChatAttachment 上传 Agent 对话附件
func funcUploadChatAttachment(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentByIdForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	agentDir, err := agentAbsoluteDir(agent)
	if err != nil {
		retError(c, http.StatusInternalServerError, "agent directory is not available")
		return
	}

	fileHeader, err := c.FormFile("file")
	if err != nil {
		retError(c, http.StatusBadRequest, "file is required")
		return
	}
	if fileHeader.Size <= 0 {
		retError(c, http.StatusBadRequest, "file cannot be empty")
		return
	}
	if fileHeader.Size > maxChatAttachmentSize {
		retError(c, http.StatusBadRequest, "attachment cannot exceed 10MiB")
		return
	}
	file, err := fileHeader.Open()
	if err != nil {
		retError(c, http.StatusBadRequest, "open upload file failed")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxChatAttachmentSize+1))
	if err != nil {
		retError(c, http.StatusBadRequest, "read upload file failed")
		return
	}
	if len(data) > maxChatAttachmentSize {
		retError(c, http.StatusBadRequest, "attachment cannot exceed 10MiB")
		return
	}

	attachment, err := saveChatAttachment(agentDir, fileHeader.Filename, fileHeader.Header.Get("Content-Type"), data)
	if err != nil {
		FuncLogError(ctx, err)
		retError(c, http.StatusInternalServerError, "save attachment failed")
		return
	}
	retJson(c, http.StatusCreated, attachment)
}

// funcDeleteChatAttachment 删除未发送的 Agent 对话附件
func funcDeleteChatAttachment(ctx context.Context, c *app.RequestContext) {
	userId := currentUserId(c)
	agent, err := findAgentByIdForUser(ctx, c.Param("id"), userId)
	if err != nil {
		retError(c, http.StatusNotFound, "agent not found")
		return
	}
	agentDir, err := agentAbsoluteDir(agent)
	if err != nil {
		retError(c, http.StatusInternalServerError, "agent directory is not available")
		return
	}
	if err := deleteChatAttachment(agentDir, c.Param("attachment")); err != nil {
		retError(c, http.StatusNotFound, "attachment not found")
		return
	}
	retNoContent(c)
}
