# 本地部署和 v0.3.4 升级

## v0.3.4 参赛展示版

- 页面介绍统一为四维度，并将论证思路、实验方法与结果、论证逻辑解析整合为「论证主线」。
- 移除网页署名、学校标识、个人仓库入口及相关网页元信息；工作区使用「已登录」代替姓名或邮箱，公开截图更新为匿名版。
- 「问题与背景」保留外层标题，其中「已有不足」小标题显示为「研究现状」，已有分析正文和数据库内容保持不变。

本版本不增加数据库字段。升级后重新构建并重启服务即可看到新的展示界面。

## macOS 本地运行

新安装时，从 GitHub 克隆后用 Node.js 22.13+ 和 macOS 命令行开发工具运行以下命令。

```sh
npm run setup:local
```

安装完成后双击桌面「启动MedReader」。快捷方式打开登录入口；登录后可从阅读首页进入「文献」「批注」「知识库」和「工作台」。已有会话会直接进入阅读首页。首页的「了解项目」打开原来的介绍页。

新安装在桌面创建 `MedReader 文献`，并将数据库和导入副本存到 `~/Library/Application Support/MedReader`。已有安装使用原 `.env` 的设置。也可按下文手动初始化。

本地展示建议在 `.env` 设置 `PDF_PARSE_MODE=local`，直接提取本机 PDF 文字和图表页面，跳过 MinerU 上传与排队。需要云端精准解析时设为 `mineru` 并重启服务。AI 问答/分析仍需联网；本地模式不提供 OCR 或精准图表裁剪。

需要 Node.js 22.13+ 或 24+、npm，以及可访问 MinerU 的网络。克隆仓库后：

```sh
cp .env.production.example .env
```

编辑 `.env`，将 `DATABASE_URL` 设为 `file:/你的项目绝对路径/data/local.db`，`UPLOADS_DIR` 设为 `/你的项目绝对路径/uploads`，`NEXTAUTH_URL` 设为 `http://localhost:3000`。用 `openssl rand -hex 32` 生成 `NEXTAUTH_SECRET`，填写 MinerU Token；AI 模型可在网页“模型设置”中配置。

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

知识库使用资料、检索片段及词项索引表。自助添加资料还需要保存账号归属和原文。从旧版升级时，先备份已有数据库，再按以下步骤同步结构：

```sh
git pull --ff-only
npm ci
npx prisma db push
npx tsx --env-file=.env scripts/index-paper-pdfs.ts
npm run build
```

确认同步成功后重启本地服务。Docker 的启动命令已经会运行 `prisma db push`，升级时重新构建并启动容器即可。备份方法及服务器配置见 [DEPLOY.md](DEPLOY.md)。不要加 `--accept-data-loss`，若 Prisma 提示数据丢失风险，先检查数据库和结构差异。

`index-paper-pdfs.ts` 会识别已有账号下的原 PDF，供「继续阅读」匹配。若以前重复导入过同一个文件，会优先关联已有分析的记录，历史链接仍可打开各自的记录。

### 知识库与工作台引用

PDF 解析完成后自动加入知识库。旧论文在打开知识库或工作台检索时从已保存的解析结果补建索引。知识库内可以按词条、参考资料或论文检索，论文的资料详情支持下载 Markdown。工作台会将相关片段交给配置的模型生成带引用的回答，翻译的参考资料显示在译文下方。

登录后可在「知识库 → 添加资料」新建词条、粘贴资料正文或导入 UTF-8 编码的 Markdown 和 TXT 文件。「我添加的」汇总个人资料，工作台仅在本人账号的检索范围内引用。程序也可在已登录会话中通过 `POST /api/knowledge` 提交 JSON。词条用 `kind: "dictionary"`、`term`、`translation`，可选 `aliases` 数组和 `definition`。参考资料用 `kind: "reference"`、`title`、`content`，可选 `sourceUrl`。成功返回 `201`、资料 `id` 和可打开的 `href`。

默认使用 SQLite 全文索引和中英文术语匹配。要启用向量检索，可在本机 `.env` 中设置 `KNOWLEDGE_EMBEDDING_URL`（兼容 OpenAI Embeddings 的完整接口地址）和 `KNOWLEDGE_EMBEDDING_MODEL`，按提供方要求设置 `KNOWLEDGE_EMBEDDING_API_KEY`，然后重启。启用后，查询和检索范围内待计算的文本片段会发送到该地址，本地保存向量以便后续复用。

## 与 v0.3.0 的差异

- MinerU 云端轮询从 3 分钟改为 15 分钟，前端等待上限从 4 分钟改为 20 分钟；显示创建任务、上传、排队、解析及结果下载阶段。
- 上传成功后保存 batch_id；刷新页面或服务重启后按原任务续查，避免进程内重复运行同一论文。任务恢复以页面状态查询触发，仅适用于同一服务器进程的去重，不是跨进程任务队列。
- 正文和 blocks 先入库，再提取图表、引用，完成后才设置 done。
- 云端失败直接使用本地 PDF.js，不再通过兜底路径重复提交 MinerU；修正 Node worker 路径，拒绝空 Markdown 结果。
- 上传保留无 Content-Type 的 OSS 请求，上传上限 5 分钟；状态查询等其他网络阶段分别设限。
- 上传后保留论文 URL；打开未完成论文会继续等状态，已保存论文可点“生成分析”，无需重新上传。
- 公共 polyfills 文件不再被认证中间件重定向；修正两处类型错误，排除不属于应用的 websocket 示例类型检查。
- 提供 npm 锁文件、macOS 启停入口和受控 MinerU 测试。

## 展示和验证

展示前先解析所需论文，保存 `/app?paperId=...` 链接。保留本机数据库、原 PDF 和提取图片，展示时通过此链接读取结果。只搬数据库而没有上传文件会导致原文和图片缺失。缓存、账号、Token、模型 Key 和本机演示凭据不包含在 GitHub 版本中。

```sh
npm run test:mineru
npx tsc --noEmit
npm run build
```

受控测试使用模拟接口，验证上传头、ZIP/图片提取、任务续查及空结果拒绝；它不证明外部 MinerU 队列可用。2026-10-03 本机真实提交和上传成功，但 VLM 测试及官方 pipeline 示例仍返回 pending；队列等待的具体原因需要 MinerU 侧确认。本地 PDF.js 文字提取、缓存正文/PDF/图片接口和浏览器渲染已验证。图像理解、问答及分析需另外配置并测试模型 API。

## v0.3.2 本地图表兜底

云端失败后，本地 PDF.js 现在保留文字块、页码，并生成包含主图图注的完整原文页面图；页面明确显示解析来源。这不是 OCR，也不是 MinerU 的精确版面或图表裁剪。双栏正文按左右列排列，减少左右文字混在同一行的情况。

已有文字兜底论文可在备份数据库后运行：

```sh
npx tsx --env-file=.env scripts/repair-local-figures.ts PAPER_ID
```

脚本读取原 PDF，重建文字、图表页面和引用，不会覆盖完整 MinerU 结果。刷新后点“重新分析”可按当前内容重算 AI 分析。框选图片问答还需要单独配置“模型设置 → 图像识别”的模型和 Key。

两篇实际医学论文的本地修复分别恢复 6 个和 5 个主图页面。正式版上传、兜底保存和 PNG 图片接口已验证。
