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
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// 聊天附件保存在 Agent 工作目录下的相对目录
const chatUploadsRelativeDir = ".minrag/uploads"

var (
	chatAttachmentIDReg  = regexp.MustCompile(`^[0-9]{20,40}$`)
	chatAttachmentExtReg = regexp.MustCompile(`^\.[a-z0-9]{1,10}$`)
)

// chatAttachment 聊天附件元数据
type chatAttachment struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	Path      string `json:"path"`
	MediaType string `json:"media_type"`
	Size      int64  `json:"size"`
	Image     bool   `json:"image"`
	CreatedAt string `json:"created_at"`
}

// chatUploadsDir 附件目录的绝对路径
func chatUploadsDir(agentDir string) string {
	return filepath.Join(agentDir, filepath.FromSlash(chatUploadsRelativeDir))
}

// sanitizeChatAttachmentName 清理展示用文件名
func sanitizeChatAttachmentName(name string) string {
	name = strings.TrimSpace(strings.ReplaceAll(name, "\\", "/"))
	name = filepath.Base(name)
	name = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == "/" {
		name = "attachment"
	}
	runes := []rune(name)
	if len(runes) > 200 {
		name = string(runes[:200])
	}
	return name
}

// isChatImage 判断附件是否作为图片交给模型
func isChatImage(name string, mediaType string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".png", ".jpg", ".jpeg", ".webp", ".gif":
		return true
	}
	switch strings.ToLower(strings.TrimSpace(mediaType)) {
	case "image/png", "image/jpeg", "image/webp", "image/gif":
		return true
	}
	return false
}

// normalizeChatMediaType 规范化媒体类型
func normalizeChatMediaType(mediaType string, ext string) string {
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	if mediaType == "" || len(mediaType) > 128 {
		mediaType = mime.TypeByExtension(ext)
	}
	if mediaType == "" {
		mediaType = "application/octet-stream"
	}
	return mediaType
}

// saveChatAttachment 保存聊天附件及元数据
func saveChatAttachment(agentDir string, fileName string, mediaType string, data []byte) (chatAttachment, error) {
	name := sanitizeChatAttachmentName(fileName)
	ext := strings.ToLower(filepath.Ext(name))
	if !chatAttachmentExtReg.MatchString(ext) {
		ext = ""
	}
	mediaType = normalizeChatMediaType(mediaType, ext)

	dir := chatUploadsDir(agentDir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return chatAttachment{}, err
	}

	id := generateStringID()
	if id == "" {
		return chatAttachment{}, errors.New("生成附件ID失败")
	}
	binaryPath := filepath.Join(dir, id+ext)
	if err := os.WriteFile(binaryPath, data, 0o644); err != nil {
		return chatAttachment{}, err
	}

	attachment := chatAttachment{
		Id:        id,
		Name:      name,
		Path:      filepath.ToSlash(filepath.Join(chatUploadsRelativeDir, id+ext)),
		MediaType: mediaType,
		Size:      int64(len(data)),
		Image:     isChatImage(name, mediaType),
		CreatedAt: time.Now().Format("2006-01-02 15:04:05"),
	}
	metadata, err := json.Marshal(attachment)
	if err != nil {
		_ = os.Remove(binaryPath)
		return chatAttachment{}, err
	}
	if err := os.WriteFile(filepath.Join(dir, id+".json"), metadata, 0o644); err != nil {
		_ = os.Remove(binaryPath)
		return chatAttachment{}, err
	}
	return attachment, nil
}

// chatAttachmentAbsolutePath 校验附件相对路径并返回绝对路径
func chatAttachmentAbsolutePath(agentDir string, relativePath string) (string, error) {
	if strings.TrimSpace(relativePath) == "" {
		return "", errors.New("附件路径为空")
	}
	normalized := filepath.Clean(filepath.FromSlash(relativePath))
	if filepath.IsAbs(normalized) {
		return "", errors.New("附件路径无效")
	}
	uploadsDir := filepath.Clean(chatUploadsDir(agentDir))
	abs := filepath.Clean(filepath.Join(agentDir, normalized))
	rel, err := filepath.Rel(uploadsDir, abs)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errors.New("附件路径越界")
	}
	info, err := os.Lstat(abs)
	if err != nil {
		return "", errors.New("附件不存在")
	}
	if !info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("附件不是普通文件")
	}
	return abs, nil
}

// loadChatAttachment 读取附件元数据并校验文件
func loadChatAttachment(agentDir string, attachmentId string) (chatAttachment, error) {
	attachmentId = strings.TrimSpace(attachmentId)
	if !chatAttachmentIDReg.MatchString(attachmentId) {
		return chatAttachment{}, errors.New("附件ID无效")
	}
	dir := chatUploadsDir(agentDir)
	metadata, err := os.ReadFile(filepath.Join(dir, attachmentId+".json"))
	if err != nil {
		return chatAttachment{}, errors.New("附件不存在")
	}
	attachment := chatAttachment{}
	if err := json.Unmarshal(metadata, &attachment); err != nil {
		return chatAttachment{}, errors.New("附件元数据无效")
	}
	if attachment.Id != attachmentId {
		return chatAttachment{}, errors.New("附件元数据无效")
	}
	if _, err := chatAttachmentAbsolutePath(agentDir, attachment.Path); err != nil {
		return chatAttachment{}, err
	}
	return attachment, nil
}

// deleteChatAttachment 删除附件及元数据
func deleteChatAttachment(agentDir string, attachmentId string) error {
	attachment, err := loadChatAttachment(agentDir, attachmentId)
	if err != nil {
		return err
	}
	binaryPath, err := chatAttachmentAbsolutePath(agentDir, attachment.Path)
	if err != nil {
		return err
	}
	if err := os.Remove(binaryPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	metadataPath := filepath.Join(chatUploadsDir(agentDir), attachment.Id+".json")
	if err := os.Remove(metadataPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// buildChatAttachmentDisplay 生成用户消息中展示的附件列表
func buildChatAttachmentDisplay(content string, attachments []chatAttachment) string {
	if len(attachments) == 0 {
		return content
	}
	lines := make([]string, 0, len(attachments))
	for _, attachment := range attachments {
		lines = append(lines, "📎 "+attachment.Name)
	}
	display := strings.Join(lines, "\n")
	if strings.TrimSpace(content) == "" {
		return display
	}
	return content + "\n\n" + display
}

// buildChatAttachmentInput 生成交给 Agent 的附件说明
func buildChatAttachmentInput(content string, attachments []chatAttachment) string {
	if len(attachments) == 0 {
		return content
	}
	lines := make([]string, 0, len(attachments)+5)
	if strings.TrimSpace(content) == "" {
		lines = append(lines, "请查看并处理用户上传的附件。")
	} else {
		lines = append(lines, content)
	}
	lines = append(lines, "", "[用户上传的附件]")
	for _, attachment := range attachments {
		lines = append(lines, fmt.Sprintf("- %s（%s，%d 字节）：%s",
			attachment.Name, attachment.MediaType, attachment.Size, attachment.Path))
	}
	lines = append(lines, "", "需要时请使用工具读取上述文件。")
	return strings.Join(lines, "\n")
}
