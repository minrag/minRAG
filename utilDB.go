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
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"math/big"
	"os"
	"strings"
	"time"

	"gitee.com/chunanyong/zorm"
	"gopkg.in/yaml.v3"

	// SQLite 驱动,启用 CGO
	_ "github.com/mattn/go-sqlite3"
	// PostgreSQL 驱动
	_ "github.com/lib/pq"
)

// dbDao zorm 数据库操作对象
var dbDao *zorm.DBDao

// dbDialect 数据库方言: sqlite 或 postgresql
var dbDialect = "sqlite"

// databaseConfig config.yaml 中的 database 节点
type databaseConfig struct {
	DSN                   string `yaml:"dsn"`
	DriverName            string `yaml:"driverName"`
	Dialect               string `yaml:"dialect"`
	MaxOpenConns          int    `yaml:"maxOpenConns"`
	MaxIdleConns          int    `yaml:"maxIdleConns"`
	ConnMaxLifetimeSecond int    `yaml:"connMaxLifetimeSecond"`
	SlowSQLMillis         int    `yaml:"slowSQLMillis"`
}

// defaultDatabaseConfig 默认使用 SQLite
func defaultDatabaseConfig() databaseConfig {
	return databaseConfig{
		DSN:                   "file:minragdatadir/minrag.db?mode=rw&_foreign_keys=on&_busy_timeout=5000",
		DriverName:            "sqlite3",
		Dialect:               "sqlite",
		MaxOpenConns:          1,
		MaxIdleConns:          1,
		ConnMaxLifetimeSecond: 600,
		SlowSQLMillis:         -1,
	}
}

// loadDatabaseConfig 读取 config.yaml 中的 database 节点
// 文件缺失时使用默认连接参数
func loadDatabaseConfig(path string) (databaseConfig, error) {
	cfg := defaultDatabaseConfig()

	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return cfg, nil
		}
		return cfg, err
	}

	var doc yaml.Node
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&doc); err != nil {
		return cfg, fmt.Errorf("解析配置文件 %s 失败: %w", path, err)
	}
	var extra yaml.Node
	if err := decoder.Decode(&extra); err != io.EOF {
		return cfg, fmt.Errorf("配置文件 %s 只支持一个 YAML 文档", path)
	}
	if len(doc.Content) == 0 {
		return cfg, nil
	}
	root := doc.Content[0]
	if root.Kind != yaml.MappingNode {
		return cfg, fmt.Errorf("配置文件 %s 的根节点必须是映射", path)
	}
	var databaseNode *yaml.Node
	for i := 0; i+1 < len(root.Content); i += 2 {
		if root.Content[i].Value == "database" {
			databaseNode = root.Content[i+1]
			break
		}
	}
	if databaseNode == nil {
		return cfg, nil
	}

	nodeData, err := yaml.Marshal(databaseNode)
	if err != nil {
		return cfg, err
	}
	parsed := cfg
	strict := yaml.NewDecoder(bytes.NewReader(nodeData))
	strict.KnownFields(true)
	if err := strict.Decode(&parsed); err != nil {
		return cfg, fmt.Errorf("解析配置文件 %s 的 database 节点失败: %w", path, err)
	}
	return parsed, nil
}

// normalizeDatabaseConfig 填充默认值并校验驱动与方言的组合
func normalizeDatabaseConfig(cfg databaseConfig) (databaseConfig, error) {
	if cfg.DriverName == "" {
		cfg.DriverName = "sqlite3"
	}
	if cfg.Dialect == "" {
		if cfg.DriverName == "postgres" {
			cfg.Dialect = "postgresql"
		} else {
			cfg.Dialect = "sqlite"
		}
	}
	if cfg.DSN == "" {
		if cfg.DriverName == "sqlite3" {
			cfg.DSN = defaultDatabaseConfig().DSN
		} else {
			return cfg, errors.New("database.dsn 不能为空")
		}
	}
	if cfg.MaxOpenConns <= 0 {
		cfg.MaxOpenConns = 1
	}
	if cfg.MaxIdleConns <= 0 {
		cfg.MaxIdleConns = 1
	}
	if cfg.ConnMaxLifetimeSecond <= 0 {
		cfg.ConnMaxLifetimeSecond = 600
	}
	switch cfg.DriverName {
	case "sqlite3":
		if cfg.Dialect != "sqlite" {
			return cfg, errors.New("database.dialect 必须为 sqlite")
		}
	case "postgres":
		if cfg.Dialect != "postgresql" {
			return cfg, errors.New("database.dialect 必须为 postgresql")
		}
	default:
		return cfg, fmt.Errorf("不支持的 database.driverName: %s", cfg.DriverName)
	}
	return cfg, nil
}

// initDBDao 初始化 zorm 数据库连接
func initDBDao(cfg databaseConfig) (err error) {
	// zorm 对字符串主键的自动生成也使用可排序的 32 位字符串
	zorm.FuncGenerateStringID = func(ctx context.Context) string {
		return generateStringID()
	}
	dbDialect = cfg.Dialect
	dbDao, err = zorm.NewDBDao(&zorm.DataSourceConfig{
		DSN:                   cfg.DSN,
		DriverName:            cfg.DriverName,
		Dialect:               cfg.Dialect,
		MaxOpenConns:          cfg.MaxOpenConns,
		MaxIdleConns:          cfg.MaxIdleConns,
		ConnMaxLifetimeSecond: cfg.ConnMaxLifetimeSecond,
		SlowSQLMillis:         cfg.SlowSQLMillis,
	})
	if err != nil {
		return err
	}
	if dbDao == nil {
		return errors.New("初始化数据库连接失败")
	}
	return nil
}

// requiredTables 启动时必须存在的表
var requiredTables = []string{
	tableUsersName,
	tableApiKeysName,
	tableModelsName,
	tableSettingsName,
	tableAgentsName,
	tableKnowledgeBasesName,
	tableKnowledgeFilesName,
	tableAgentKnowledgeBasesName,
	tableConversationsName,
	tableMessagesName,
	tableAgentRunsName,
}

// requiredColumns 启动时必须存在的用户隔离和目录字段
var requiredColumns = map[string][]string{
	tableModelsName:              {"user_id"},
	tableAgentsName:              {"user_id"},
	tableKnowledgeBasesName:      {"user_id", "root_id", "parent_id"},
	tableKnowledgeFilesName:      {"user_id", "name"},
	tableAgentKnowledgeBasesName: {"user_id", "folder_id"},
	tableMessagesName:            {"user_id"},
	tableAgentRunsName:           {"user_id"},
}

// checkDatabaseStructure 校验数据库已完成初始化,并检查 settings 基础记录
func checkDatabaseStructure(ctx context.Context) error {
	for _, tableName := range requiredTables {
		exists, err := tableExist(ctx, tableName)
		if err != nil {
			return err
		}
		if !exists {
			if dbDialect == "sqlite" {
				return fmt.Errorf("数据库缺少表 %s,请先执行 minragdatadir/minrag.sql", tableName)
			}
			return fmt.Errorf("数据库缺少表 %s,请先执行 minragdatadir/minrag.pgsql.sql", tableName)
		}
	}
	for tableName, columns := range requiredColumns {
		for _, columnName := range columns {
			exists, err := tableColumnExist(ctx, tableName, columnName)
			if err != nil {
				return err
			}
			if !exists {
				return fmt.Errorf("数据库缺少字段 %s.%s,请按 AGENTS.md 升级说明补充并回填用户 ID", tableName, columnName)
			}
		}
	}
	setting, err := findSettings(ctx)
	if err != nil {
		return err
	}
	if setting.Id != settingsId {
		return errors.New("数据库缺少 settings.id='default-setting' 基础记录")
	}
	return nil
}

// tableExist 判断表是否存在
func tableExist(ctx context.Context, tableName string) (bool, error) {
	var sqlstr string
	if dbDialect == "postgresql" {
		sqlstr = "SELECT count(*) FROM information_schema.tables WHERE table_schema=current_schema() AND table_name=?"
		finder := zorm.NewFinder().Append(sqlstr, tableName)
		count := 0
		_, err := zorm.QueryRow(ctx, finder, &count)
		if err != nil {
			return false, err
		}
		return count > 0, nil
	}
	sqlstr = "SELECT count(*) FROM sqlite_master WHERE type=? AND name=?"
	finder := zorm.NewFinder().Append(sqlstr, "table", tableName)
	count := 0
	_, err := zorm.QueryRow(ctx, finder, &count)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// tableColumnExist 判断表字段是否存在
func tableColumnExist(ctx context.Context, tableName string, columnName string) (bool, error) {
	var sqlstr string
	if dbDialect == "postgresql" {
		sqlstr = "SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND column_name=?"
		finder := zorm.NewFinder().Append(sqlstr, tableName, columnName)
		count := 0
		_, err := zorm.QueryRow(ctx, finder, &count)
		if err != nil {
			return false, err
		}
		return count > 0, nil
	}
	sqlstr = "SELECT count(*) FROM pragma_table_info(?) WHERE name=?"
	finder := zorm.NewFinder().Append(sqlstr, tableName, columnName)
	count := 0
	_, err := zorm.QueryRow(ctx, finder, &count)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// findSettings 查询全局设置
func findSettings(ctx context.Context) (Setting, error) {
	finder := zorm.NewSelectFinder(tableSettingsName).Append("WHERE id=?", settingsId)
	setting := Setting{}
	has, err := zorm.QueryRow(ctx, finder, &setting)
	if err != nil {
		return setting, err
	}
	if !has {
		return setting, errors.New("未找到 settings.id='default-setting' 记录")
	}
	return setting, nil
}

// markInterruptedRuns 服务重启后把未结束的任务标记为中断
func markInterruptedRuns(ctx context.Context) error {
	finder := zorm.NewUpdateFinder(tableAgentRunsName).Append(
		"status=0, error_summary=?, finished_at=? WHERE status=1",
		"interrupted by service restart", string(nowDBTime()))
	_, err := execUpdate(ctx, finder)
	return err
}

// nowDBTime 当前时间,保留微秒,SQLite 与 PostgreSQL 通用
func nowDBTime() DBTime {
	return DBTime(time.Now().Format("2006-01-02 15:04:05.000000"))
}

// generateStringID 生成可排序的 32 位字符串主键
func generateStringID() string {
	randNum, randErr := rand.Int(rand.Reader, big.NewInt(1000000000))
	if randErr != nil {
		return ""
	}
	rand9 := fmt.Sprintf("%09d", randNum)
	pk := time.Now().Format("2006.01.02.15.04.05.000000000")
	pk = strings.ReplaceAll(pk, ".", "")
	return pk + rand9
}

// pathExist 文件或者目录是否存在
func pathExist(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// execInsert 在事务中写入实体
func execInsert(ctx context.Context, entity zorm.IEntityStruct) (int, error) {
	affected := -1
	_, err := zorm.Transaction(ctx, func(ctx context.Context) (interface{}, error) {
		var insertErr error
		affected, insertErr = zorm.Insert(ctx, entity)
		return nil, insertErr
	})
	return affected, err
}

// execUpdate 在事务中执行更新或删除 Finder
func execUpdate(ctx context.Context, finder *zorm.Finder) (int, error) {
	affected := -1
	_, err := zorm.Transaction(ctx, func(ctx context.Context) (interface{}, error) {
		var updateErr error
		affected, updateErr = zorm.UpdateFinder(ctx, finder)
		return nil, updateErr
	})
	return affected, err
}
