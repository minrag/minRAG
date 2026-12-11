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
	"net/http"

	"github.com/cloudwego/hertz/pkg/app"
)

// ResponseData 管理接口统一返回结构
type ResponseData struct {
	// StatusCode 业务状态 成功(1),失败(0)
	StatusCode int `json:"statusCode"`

	// Data 返回数据
	Data interface{} `json:"data,omitempty"`

	// Message 错误信息
	Message string `json:"message,omitempty"`
}

// retJson 返回成功 JSON
func retJson(c *app.RequestContext, httpStatus int, data interface{}) {
	c.JSON(httpStatus, ResponseData{StatusCode: 1, Data: data})
}

// retError 返回失败 JSON
func retError(c *app.RequestContext, httpStatus int, message string) {
	c.JSON(httpStatus, ResponseData{StatusCode: 0, Message: message})
}

// retNoContent 返回空响应
func retNoContent(c *app.RequestContext) {
	c.SetStatusCode(http.StatusNoContent)
}

// retOpenAIError 返回 OpenAI 兼容错误
func retOpenAIError(c *app.RequestContext, httpStatus int, message string) {
	c.JSON(httpStatus, map[string]interface{}{
		"error": map[string]string{"message": message},
	})
}
