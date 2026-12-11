# minRAG Frontend

React 19 + TypeScript 6 + Vite 8 + Tailwind CSS 4 + shadcn/ui.

```bash
npm ci
npm run dev      # 开发服务器, /api 与 /v1 代理到 127.0.0.1:738
npm run build    # 构建到 ../minragdatadir/front
npm run lint
```

界面通过同源相对路径请求 `api/v1/...`，因此支持部署在任意 `base_path` 下。
