# MedReader 本地安装

在 macOS 上，从 GitHub 克隆后使用 Node.js 22.13+ 和 macOS 命令行开发工具运行 `npm run setup:local`。安装脚本准备依赖、数据库和构建，在桌面生成「启动MedReader」和「停止MedReader」，并打开登录入口。

新安装的 PDF 目录是桌面的 `MedReader 文献`。账号、阅读记录、批注和应用管理的 PDF 副本存放在 `~/Library/Application Support/MedReader`。已有安装继续使用 `.env` 里的本地数据库和存储目录。部署细节、目录移动与升级步骤见 [LOCAL_DEPLOY.md](LOCAL_DEPLOY.md)。
