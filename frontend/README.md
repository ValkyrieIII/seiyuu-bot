# Seiyuu Bot 工作台

使用 Node.js 24 和 pnpm 10。运行 `pnpm install`、`pnpm dev`，访问 http://localhost:5173。默认使用内存演示数据，刷新即恢复。演示账号 admin、trusted、contributor 共用初始密码 admin123。

真实接口模式在 `.env.local` 写入以下配置并重启 Vite 或重新构建。部署前显式关闭 Mock，生产服务器需将 /admin 和 /health 代理给管理服务，并对前端页面启用 SPA 回退。

```dotenv
VITE_USE_MOCK=false
VITE_BACKEND_TARGET=http://localhost:8080
```

上传需要 HTTPS 或 localhost，以及对象存储允许来自工作台的 PUT、Content-Type 和 If-None-Match。图片最长边缩至 2560 像素，按压缩后的 WebP 计算 SHA-256。未单独上传缩略图时由后端返回原图地址。

`pnpm test` 运行 Mock 接口测试，`pnpm build` 执行类型检查并生成 dist。
