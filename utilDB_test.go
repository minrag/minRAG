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
	"os"
	"path/filepath"
	"testing"
)

// TestLoadDatabaseConfigDefaults 配置文件缺失时使用默认 SQLite 连接
func TestLoadDatabaseConfigDefaults(t *testing.T) {
	cfg, err := loadDatabaseConfig(filepath.Join(t.TempDir(), "missing.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DriverName != "sqlite3" || cfg.Dialect != "sqlite" {
		t.Fatalf("默认连接异常: %+v", cfg)
	}
	if cfg.MaxOpenConns != 1 || cfg.SlowSQLMillis != -1 {
		t.Fatalf("默认参数异常: %+v", cfg)
	}
}

// TestLoadDatabaseConfig 读取 database 节点
func TestLoadDatabaseConfig(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	content := `server:
  port: 738
database:
  dsn: "file:test.db?mode=rw"
  driverName: sqlite3
  dialect: sqlite
  maxOpenConns: 2
  maxIdleConns: 2
  connMaxLifetimeSecond: 30
  slowSQLMillis: 100
redis:
  addr: 127.0.0.1:6379
`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := loadDatabaseConfig(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DSN != "file:test.db?mode=rw" || cfg.MaxOpenConns != 2 || cfg.SlowSQLMillis != 100 {
		t.Fatalf("读取配置异常: %+v", cfg)
	}
}

// TestLoadDatabaseConfigRejectsUnknownField 未知 database 字段返回错误
func TestLoadDatabaseConfigRejectsUnknownField(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	content := "database:\n  dsn: file:test.db\n  unknownField: 1\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := loadDatabaseConfig(path); err == nil {
		t.Fatal("未知字段未被拒绝")
	}
}

// TestLoadDatabaseConfigRejectsMultipleDocuments 只允许一个 YAML 文档
func TestLoadDatabaseConfigRejectsMultipleDocuments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	content := "database:\n  dsn: file:test.db\n---\ndatabase:\n  dsn: file:other.db\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := loadDatabaseConfig(path); err == nil {
		t.Fatal("多文档配置未被拒绝")
	}
}

// TestNormalizeDatabaseConfig 校验驱动与方言组合
func TestNormalizeDatabaseConfig(t *testing.T) {
	if _, err := normalizeDatabaseConfig(databaseConfig{DriverName: "sqlite3", Dialect: "postgresql"}); err == nil {
		t.Fatal("错误方言组合未被拒绝")
	}
	if _, err := normalizeDatabaseConfig(databaseConfig{DriverName: "mysql"}); err == nil {
		t.Fatal("不支持的驱动未被拒绝")
	}
	cfg, err := normalizeDatabaseConfig(databaseConfig{DriverName: "postgres", Dialect: "postgresql", DSN: "postgres://x"})
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxOpenConns != 1 {
		t.Fatalf("默认连接数异常: %d", cfg.MaxOpenConns)
	}
}
