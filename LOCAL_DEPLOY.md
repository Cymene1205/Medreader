# MedReader v0.4.0 本地部署和升级

Windows 和 macOS 共用一套解析和渲染流程。PDF.js、字体、字符映射、颜色配置与图片解码资源随应用构建。无需另装 PDF.js 或配置解析令牌。已有安装请先看[升级步骤](#已有部署升级)。

## macOS 本地运行

新安装时，从 GitHub 克隆后用 Node.js 22.13+ 和 macOS 命令行开发工具运行以下命令。

```sh
npm run setup:local
```

安装完成后双击桌面「启动MedReader」。快捷方式打开登录入口；登录后可从阅读首页进入「文献」「批注」「知识库」和「工作台」。已有会话会直接进入阅读首页。首页的「了解项目」打开原来的介绍页。

新安装在桌面创建 `MedReader 文献`，并将数据库和导入副本存到 `~/Library/Application Support/MedReader`。已有安装使用原 `.env` 的设置。也可按下文手动初始化。

PDF.js 在运行 MedReader 的设备上提取标题、正文、图注和页码。结构化解析无需令牌。原页上的矢量图形、图片和坐标轴一起渲染，在能识别边界时裁出插图。表格和边界不明确的图保留原页预览。

扫描页面可以查看原页并选图提问。系统没有自动 OCR，翻译和全文分析需要带文字层的 PDF。图像问答由单独配置的视觉模型处理。

段落对照使用原始 PDF 的文字层和坐标。基于缩进、行间距、字号和栏位识别段落。翻译按需调用当前模型，超出单批限制的长段会在请求时分块，合并为一段展示。首次访问对照缓存时会用 `CREATE TABLE IF NOT EXISTS` 创建 SQLite 表 `SentenceTranslation`，无需清空或重导旧文献。旧版逐句缓存保留，按段翻译会使用新的缓存键。缓存按账号、论文、接口、模型、翻译提示词和原文区分。每批最多 6 段或 3600 个字符，命中缓存不扣翻译额度，未命中按请求计次。选中文字可做标注或带入 Agent 提问。

可以运行 `npx tsx scripts/test-reader.ts` 验证分栏、分段和译文检查。追加 Alagapan 等人 2023 年 Nature 论文原版 PDF 的路径，可额外测试摘要、图注和跨页定位。

需要 Node.js 22.13+ 或 24+ 和 npm。克隆仓库后：

```sh
cp .env.production.example .env
```

编辑 `.env`，将 `DATABASE_URL` 设为 `file:/你的项目绝对路径/data/local.db`，`UPLOADS_DIR` 设为 `/你的项目绝对路径/uploads`，`NEXTAUTH_URL` 设为 `http://localhost:3000`。用 `openssl rand -hex 32` 生成 `NEXTAUTH_SECRET`。AI 模型可在网页“模型设置”中配置。

```sh
mkdir -p data uploads
npm ci
npx prisma db push
npm run build
npm run start:local
```

打开网页后注册账号。需要管理员账号时，可以显式指定邮箱、密码运行：

```sh
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='请换成自己的强密码' npx tsx --env-file=.env scripts/create-admin.ts
```

之后可双击 `start-local.command` 启动和打开网页；`stop-local.command` 或 `npm run stop:local` 停止该项目的本地服务。启动脚本只监听本机地址，不会在退出终端时停止。该脚本针对 macOS；Docker 部署继续使用 `docker compose`。

### Windows 本地运行

Windows 10/11 使用同一套命令：安装 Node.js 22.13+ 和 Git 后，在 PowerShell 中克隆仓库并运行 `npm run setup:local`。脚本创建 `%LOCALAPPDATA%\MedReader`（数据库、日志、PDF 副本）和桌面 `MedReader 文献`，并生成「启动MedReader」「停止MedReader」两个 `.lnk` 快捷方式。Windows 不需要 Xcode 命令行工具；macOS 专有的「选择文件夹」「移到废纸篓」不可用，待读文件夹由 `.env` 的 `MEDREADER_READING_DIR` 指定。服务器 Docker 部署不受影响。

### 待读文献文件夹

创建一个存放待读 PDF 的文件夹，并在本机的 `.env` 中将 `MEDREADER_READING_DIR` 设为该文件夹的绝对路径。重启服务并登录本机工作区后，点击「导入 PDF」，从「待读文献」中选择一篇论文。放入新文件后可点击「刷新列表」，也可用「选择其他 PDF」导入别处的文件。列表显示文件夹顶层的 PDF，导入会保留原文件。

已解析的文件显示「继续阅读」。同一账号导入内容相同的 PDF 时，会打开已有的论文记录，包括已保存的正文、图表和 AI 分析。解析中的论文可以查看原任务进度，解析失败的论文可以重试。

在首页的「文献」可拖入 PDF，也可以把源文件移到废纸篓。已归档的 PDF 和批注可从阅读记录或批注库打开。macOS 启动脚本为文件夹保存书签，移动或改名后刷新文献列表便可更新位置；找不到目录时用「选择文件夹」重新关联。

在「原文 PDF」选中文字后，可以高亮、添加批注或翻译。右侧「标注」按页码列出当前论文的高亮和批注，点击可跳回对应位置。标注随账号和论文保存。

首页的「批注」汇总已登录账号的所有标注。点击位置标签可直接定位原文选区。打开论文会记录「在读」，点击「标为已读」后计入首页的已读数量。

## 已有部署升级

停止服务后，先备份 `.env`、SQLite 数据库、上传副本和提取图片。旧安装的路径以 `.env` 为准。使用 iCloud 或 OneDrive 时，请确认源码、数据库及原件已下载到本机。不要把只有占位文件的目录当作可用备份。

对于 Git 安装，在项目根目录逐条执行以下命令。先检查 `git status --short`，有本地修改时先另行保存。ZIP 安装请将新版解压到独立目录，复制旧 `.env`，核实数据路径并恢复使用相对路径的旧数据，跳过 `git pull`。如更换安装路径，在新目录运行 `npm ci` 后执行 `npm run setup:local`，让桌面快捷方式指向新目录。

```sh
npm run stop:local
git pull --ff-only
npm ci
npx prisma db push
node --env-file=.env --import tsx scripts/index-paper-pdfs.ts
npm run build
npm run start:local
```

每步成功后再继续。v0.4.0 增加 `SentenceTranslation` 缓存表，保留旧库的可空解析任务列。若 Prisma 提示丢失数据，请先核对备份与表结构。Docker 用户按 [DEPLOY.md](DEPLOY.md) 重新构建并启动。

### 知识库与工作台引用

PDF 解析完成后自动加入知识库。旧论文在打开知识库或工作台检索时从已保存的解析结果补建索引。知识库内可以按词条、参考资料或论文检索，论文的资料详情支持下载 Markdown。工作台会将相关片段交给配置的模型生成带引用的回答，翻译的参考资料显示在译文下方。

登录后可在「知识库 → 添加资料」新建词条、粘贴资料正文或导入 UTF-8 编码的 Markdown 和 TXT 文件。「我添加的」汇总个人资料，工作台仅在本人账号的检索范围内引用。程序也可在已登录会话中通过 `POST /api/knowledge` 提交 JSON。词条用 `kind: "dictionary"`、`term`、`translation`，可选 `aliases` 数组和 `definition`。参考资料用 `kind: "reference"`、`title`、`content`，可选 `sourceUrl`。成功返回 `201`、资料 `id` 和可打开的 `href`。

默认使用 SQLite 全文索引和中英文术语匹配。要启用向量检索，可在本机 `.env` 中设置 `KNOWLEDGE_EMBEDDING_URL`（兼容 OpenAI Embeddings 的完整接口地址）和 `KNOWLEDGE_EMBEDDING_MODEL`，按提供方要求设置 `KNOWLEDGE_EMBEDDING_API_KEY`，然后重启。启用后，查询和检索范围内待计算的文本片段会发送到该地址，本地保存向量以便后续复用。

## 解析与恢复

- 导入后立即保存论文链接，打开仍在解析的文献时会检查本地任务状态，同一进程内按论文编号去重。
- 正文和 blocks 先入库，再提取图表、引用，完成后才设置 done。
- 上传后保留论文 URL；打开未完成论文会继续等状态，已保存论文可点“生成分析”，无需重新上传。
- 公共 polyfills 文件不再被认证中间件重定向；修正两处类型错误，排除不属于应用的 websocket 示例类型检查。

## 展示和验证

展示前先解析所需论文，保存 `/app?paperId=...` 链接。保留本机数据库、原 PDF 和提取图片，展示时通过此链接读取结果。只搬数据库而没有上传文件会导致原文和图片缺失。缓存、账号、Token、模型 Key 和本机演示凭据不包含在 GitHub 版本中。

```sh
npm run test:pdf
npm run test:reader
npm run lint
npx tsc --noEmit
npm run build
```

使用 `npm run test:pdf -- /path/to/paper.pdf 5 --crops` 可额外验证某篇已知有 5 张主图的论文，并检查所有主图都已裁出。按需更改预期张数，允许原页预览时去掉 `--crops`。

## 旧文献

正常升级保留已保存的正文、图表和批注。有文件指纹的论文，在相同账号重新导入相同文件时复用原记录。若副本缺失、截断或内容不匹配，系统会补写副本。仅补回原文不会重建丢失的旧图片。

已有文字兜底论文可在备份数据库后运行：

```sh
npx tsx --env-file=.env scripts/repair-local-figures.ts PAPER_ID
```

脚本会替换指定文献的本地解析结果，重建图表、引用和知识库索引。旧版独立保存的其他结构化结果会跳过。已有图表分析可能需要重新生成。
