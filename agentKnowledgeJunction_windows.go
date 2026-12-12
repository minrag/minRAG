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

//go:build windows

package main

import (
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows"
)

const (
	// fsctlSetReparsePoint 设置重解析点
	fsctlSetReparsePoint = 0x000900A4
	// reparseTagMountPoint 目录 junction 的重解析标签
	reparseTagMountPoint = 0xA0000003
)

// createPlatformKnowledgeLink Windows 使用 junction,不需要管理员权限
func createPlatformKnowledgeLink(target string, link string) error {
	absTarget, err := filepath.Abs(filepath.Clean(target))
	if err != nil {
		return err
	}
	if err := os.Mkdir(link, 0o755); err != nil {
		return err
	}
	if err := setMountPointJunction(link, absTarget); err != nil {
		_ = os.Remove(link)
		return err
	}
	return nil
}

// setMountPointJunction 将空目录转换为指向目标目录的 junction
func setMountPointJunction(link string, target string) error {
	substitute, err := windows.UTF16FromString(`\??\` + target)
	if err != nil {
		return err
	}
	printName, err := windows.UTF16FromString(target)
	if err != nil {
		return err
	}
	pathBufferLength := (len(substitute) + len(printName)) * 2
	reparseDataLength := 8 + pathBufferLength
	if reparseDataLength > 0xFFFF {
		return fmt.Errorf("知识库链接路径过长")
	}

	buffer := make([]byte, 8+reparseDataLength)
	binary.LittleEndian.PutUint32(buffer[0:4], reparseTagMountPoint)
	binary.LittleEndian.PutUint16(buffer[4:6], uint16(reparseDataLength))
	binary.LittleEndian.PutUint16(buffer[6:8], 0)
	binary.LittleEndian.PutUint16(buffer[8:10], 0)
	binary.LittleEndian.PutUint16(buffer[10:12], uint16((len(substitute)-1)*2))
	binary.LittleEndian.PutUint16(buffer[12:14], uint16(len(substitute)*2))
	binary.LittleEndian.PutUint16(buffer[14:16], uint16((len(printName)-1)*2))
	offset := 16
	for _, value := range substitute {
		binary.LittleEndian.PutUint16(buffer[offset:], value)
		offset += 2
	}
	for _, value := range printName {
		binary.LittleEndian.PutUint16(buffer[offset:], value)
		offset += 2
	}

	linkPtr, err := windows.UTF16PtrFromString(link)
	if err != nil {
		return err
	}
	handle, err := windows.CreateFile(
		linkPtr,
		windows.GENERIC_WRITE,
		0,
		nil,
		windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT,
		0,
	)
	if err != nil {
		return fmt.Errorf("打开知识库链接目录失败: %w", err)
	}
	defer windows.CloseHandle(handle)
	var returned uint32
	if err := windows.DeviceIoControl(
		handle,
		fsctlSetReparsePoint,
		&buffer[0],
		uint32(len(buffer)),
		nil,
		0,
		&returned,
		nil,
	); err != nil {
		return fmt.Errorf("创建知识库 junction 失败: %w", err)
	}
	return nil
}
