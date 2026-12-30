# MedReader 本地安装

在 macOS 或 Windows 10/11 上，从 GitHub 克隆后使用 Node.js 22.13+ 运行 `npm run setup:local`（macOS 另需 macOS 命令行开发工具）。安装脚本准备依赖、数据库和构建，在桌面生成「启动MedReader」和「停止MedReader」，并打开登录入口。

新安装的 PDF 目录是桌面的 `MedReader 文献`。账号、阅读记录、批注和应用管理的 PDF 副本：macOS 存放在 `~/Library/Application Support/MedReader`，Windows 存放在 `%LOCALAPPDATA%\MedReader`。已有安装继续使用 `.env` 里的本地数据库和存储目录。部署细节、目录移动与升级步骤见 [LOCAL_DEPLOY.md](LOCAL_DEPLOY.md)，面向最终用户的安装与 API 配置见 [docs/QUICKSTART.zh-CN.md](docs/QUICKSTART.zh-CN.md)。

## PDF 回归检查

首次安装或更新依赖后执行 `npm ci`。PDF.js 资源在安装后和构建前自动同步，不要手动修改生成文件。运行 `npm run test:pdf`、`npm run test:reader`、`npm run lint`、`npx tsc --noEmit` 及 `npm run build`。不要将个人数据库、论文、截图和模型密钥加入仓库。已有安装的升级与备份见 [LOCAL_DEPLOY.md](LOCAL_DEPLOY.md#已有部署升级)。
