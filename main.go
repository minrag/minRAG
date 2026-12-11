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
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/app/server"
)

func main() {
	// https://github.com/cloudwego/hertz/issues/292
	defer InitLog().Close()

	configPath := flag.String("config", defaultConfigFile, "path to config.yaml")
	flag.Parse()

	if err := os.MkdirAll(datadir, 0o755); err != nil {
		panic(err)
	}

	// 1. 读取数据库连接配置并连接已初始化的数据库
	databaseCfg, err := loadDatabaseConfig(*configPath)
	if err != nil {
		panic(err)
	}
	databaseCfg, err = normalizeDatabaseConfig(databaseCfg)
	if err != nil {
		panic(err)
	}
	if err := initDBDao(databaseCfg); err != nil {
		panic(err)
	}
	ctx := context.Background()
	if err := checkDatabaseStructure(ctx); err != nil {
		panic(err)
	}

	// 2. 读取全局设置并校验运行参数
	if err := initRuntimeSettings(ctx); err != nil {
		panic(err)
	}
	if err := initAgentDirectories(); err != nil {
		panic(err)
	}
	if err := initUsersDirectory(); err != nil {
		panic(err)
	}
	// 服务重启后把未结束任务标记为中断
	if err := markInterruptedRuns(ctx); err != nil {
		FuncLogError(ctx, err)
	}

	// 3. 使用 settings 初始化 Hertz 并注册路由
	h := server.Default(
		server.WithHostPorts(settings.ServerPort),
		server.WithBasePath(settings.BasePath),
		server.WithMaxRequestBodySize(settings.MaxRequestBodySize),
		server.WithKeepAliveTimeout(600*time.Second),
	)
	registerRoutes(h)

	// 4. 输出访问地址
	httpServerPath := "http://"
	if strings.HasPrefix(settings.ServerPort, ":") {
		httpServerPath += "127.0.0.1"
	}
	httpServerPath += settings.ServerPort + settings.BasePath
	if !strings.HasSuffix(httpServerPath, "/") {
		httpServerPath += "/"
	}
	message := "Open minRAG in the browser" + ": " + httpServerPath
	fmt.Println(message)

	// 启动服务
	h.Spin()
}
