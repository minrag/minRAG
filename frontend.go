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
	"html"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
)

// funcFrontIndex 返回前端首页，并注入部署根路径对应的 <base> 标签
func funcFrontIndex(ctx context.Context, c *app.RequestContext) {
	indexPath := filepath.Join(frontDir, "index.html")
	if !pathExist(indexPath) {
		c.String(http.StatusServiceUnavailable, "frontend build not found, run npm --prefix front run build")
		return
	}
	content, err := os.ReadFile(indexPath)
	if err != nil {
		c.String(http.StatusServiceUnavailable, "read frontend index failed")
		return
	}

	baseHref := settings.BasePath
	if baseHref == "/" {
		baseHref = ""
	}
	baseHref += "/"
	rendered := strings.Replace(
		string(content),
		"<head>",
		`<head>`+"\n    "+`<base href="`+html.EscapeString(baseHref)+`">`,
		1,
	)

	c.Response.Header.Set("Cache-Control", "no-cache")
	c.Response.Header.Set("Content-Type", "text/html; charset=utf-8")
	if c.IsHead() {
		c.SetStatusCode(http.StatusOK)
		return
	}
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(rendered))
}

// funcFrontPublicFile 返回 minragdatadir/public 下的公共静态资源
func funcFrontPublicFile(ctx context.Context, c *app.RequestContext) {
	relative := strings.TrimPrefix(c.Param("filepath"), "/")
	if relative == "" || strings.Contains(relative, "..") {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	publicAbs, err := filepath.Abs(filepath.Clean(publicDir))
	if err != nil {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	filePath := filepath.Clean(filepath.Join(publicAbs, filepath.FromSlash(relative)))
	rel, err := filepath.Rel(publicAbs, filePath)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	info, err := os.Stat(filePath)
	if err != nil || info.IsDir() {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	c.Response.Header.Set("Cache-Control", "public, max-age=86400")
	if c.IsHead() {
		c.SetStatusCode(http.StatusOK)
		return
	}
	data, err := os.ReadFile(filePath)
	if err != nil {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	contentType := mime.TypeByExtension(filepath.Ext(filePath))
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	c.Data(http.StatusOK, contentType, data)
}

// funcFrontAsset 返回前端构建产物中的静态资源
func funcFrontAsset(ctx context.Context, c *app.RequestContext) {
	assetRelative := c.Param("filepath")
	assetRelative = strings.TrimPrefix(assetRelative, "/")
	if assetRelative == "" || strings.Contains(assetRelative, "..") {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	assetsDir, err := filepath.Abs(filepath.Join(frontDir, "assets"))
	if err != nil {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	filePath := filepath.Clean(filepath.Join(assetsDir, filepath.FromSlash(assetRelative)))
	relative, err := filepath.Rel(assetsDir, filePath)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	if !pathExist(filePath) {
		c.SetStatusCode(http.StatusNotFound)
		return
	}
	c.Response.Header.Set("Cache-Control", "public, max-age=31536000, immutable")
	c.File(filePath)
}
