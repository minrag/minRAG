v0.2.0
- 按 AGENTS.md 技术设计规范重建项目
- 引入 Codex App Server 适配,每回合独立子进程,共享 CODEX_HOME,Agent 独立工作目录
- 新增用户、API Key、模型预设、全局设置、Agent、知识库、会话、消息、任务队列数据模型
- 新增多用户归属校验、Argon2id 密码、HS256 JWT、应用 API Key
- 新增知识库文件管理与 MarkItDown 转换
- 新增 OpenAI 兼容 `/v1/models` 与 `/v1/chat/completions`
- 新增 React + TypeScript + Tailwind 4 + shadcn/ui 前端

v0.1.8
- 升级组件
- 完善注释,文档

v0.1.7
- user 修改为 userinfo
- room 修改为 conversation
- 数据库字段名有驼峰修改为下划线小写
- 升级go 1.26
- 修改组件关联方式
- 完善注释,文档

v0.1.6
- 默认使用DeepSeek-V3.2
- 异步执行下游组件
- 增加```Status```组件执行状态
- ```servicePipeline```重命名为```componentPipeline```
- 完善注释,文档

v0.1.5
- 流水线和组件的实例进行隔离
- 修改组件的组装方式,支持多对多节点汇聚
- 增加```search_document_toc_by_id```函数,查找文档目录
- ```FtsKeywordRetriever```组件基于```search_content_by_keyword```函数实现
- ```search_knowledge_base```函数修改为```search_content_by_node```
- 完善注释,文档

v0.1.4
- ```WebSearch```组件基于```web_search```函数实现
- 修复nil值异常
- ```search_knowledge_base```支持关键字全文检索
- 完善注释,文档

v0.1.3
- 优化日志输出
- 完善注释,文档

v0.1.2
- ```OpenAIChatGenerator```组件支持多次深度迭代分析
- 爬虫增加大模型转换内容为markdown的功能
- 使用```search_knowledge_base```知识库搜索函数代替直接调用大模型
- 完善注释,文档

v0.1.1
- 配置增加默认大语言模型```llmModel```
- 增加```MarkdownIndex``` 和 ```MarkdownRetriever```组件,支持markdown目录索引方式 
- 增加Dockerfile
- 增加联网搜索组件
- 默认使用[markitdown](https://gitee.com/minrag/markitdown)处理文档
- json无法序列化error类型,使用Message返回错误信息
- 完善注释,文档

v0.1.0
- 增加MCP服务
- 升级依赖
- 完善注释,文档

v0.0.9
- 升级FTS5分词组件 
- 增加WebScraper组件,实现网络爬虫
- 增加HtmlCleaner组件,清理html标签
- 完善注释,文档

v0.0.8 
- 修复日志记录的bug,只记录文本内容
- OpenAIChatMemory默认上下文长度为3
- 完善注释,文档

v0.0.7 
- 目录需要是755权限,才能正常读取,上传的文件默认是644
- 完善注释,文档

v0.0.6
- 全平台兼容DeepSeek R1思维链输出方式
- 完善注释,文档

v0.0.5
- 增加TikaConverter组件,支持tika文档解析
- 增加文档说明
- 修复删除按钮功能
- 完善注释,文档

v0.0.4
- 支持DeepSeek R1思维链
- 优化聊天界面
- 项目Logo
- 完善注释,文档

v0.0.3
- 依赖Go 1.24
- 支持字节火山引擎
- 支持阿里云百炼平台,新增BaiLianDocumentChunkReranker组件
- 完善注释,文档

v0.0.2
- 增强windows系统的兼容性
- 组件默认初始化DefaultHeaders
- 支持百度千帆平台和腾讯云LKE知识引擎,新增LKEDocumentEmbedder,LKETextEmbedder,LKEDocumentChunkReranker和GiteeDocumentChunkReranker组件
- 完善注释,文档

v0.0.1
- 实现14个核心组件
- 支持function calling
- 支持完整的Pipeline功能
- 基于gpress代码初始化版本
- 完善注释文档