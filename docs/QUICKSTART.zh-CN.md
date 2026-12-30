# MedReader Agent 快速开始

**MedReader Agent** 是一个把「读图 / 翻译 / 问答 / 原文定位」收进一个界面的医学文献 AI 阅读器。本地运行时，PDF、账号、批注都保存在你自己的电脑上。

- 仓库：<https://github.com/Cymene1205/Medreader>
- 版本：v0.4.0（npm 包名 `medreader-agent`）
- 系统：macOS 12+（Apple Silicon / Intel）· Windows 10 / 11（64 位）
- 时间：首次安装约 5–15 分钟（取决于网络）
- 空间：约 2 GB（依赖 + 构建产物）

> 另有 **CNS 发表指南**：7 章、56 题的案例式阅读训练。读数据题直接对照原文图，完成后生成期刊式成就封面。用法见第 4 节。

---

## 0. 开始前

需要：

1. 一台 macOS 或 Windows 10/11 电脑，能联网；
2. **Node.js 22.13+** 和 **Git**；
3. 至少 2 GB 可用磁盘空间；
4. 选配文本和视觉模型。单纯阅读、解析、标注和做选择题无需 API Key。
5. 一个能在终端执行命令的 AI Agent（Claude Code / Codex / DeepSeek Harness 等），或者你自己会复制粘贴命令。

按系统准备环境：

| | macOS | Windows 10/11 |
|---|---|---|
| Node.js | `brew install node`，或 [nodejs.org](https://nodejs.org) 下载 LTS | [nodejs.org](https://nodejs.org) 下载 LTS 安装包（勾选 Add to PATH），或 `winget install OpenJS.NodeJS.LTS` |
| Git | 装 Xcode 命令行工具时自带：`xcode-select --install` | [git-scm.com](https://git-scm.com) 安装，或 `winget install Git.Git` |
| 额外要求 | Xcode 命令行工具（`xcode-select --install`） | 无，PowerShell 系统自带 |

装完重开一个终端，确认 `node -v` 输出 v22.13 以上、`git --version` 正常。

> Linux 服务器请走 Docker 部署（见仓库 `DEPLOY.md`），本地一键安装只覆盖 macOS 和 Windows。

---

## 1. 安装

### 方式 A：让 AI Agent 帮你装（推荐给非技术用户）

把下面整段话复制给 Agent（它需要终端权限）：

```text
请在这台电脑上帮我安装 MedReader Agent（macOS 或 Windows 10/11）：

1. 检查环境：`node -v` 需要 ≥ 22.13，`git --version` 需要可用，磁盘至少留 2 GB。
   缺 Node 就装 LTS：Windows 用 `winget install OpenJS.NodeJS.LTS`，
   macOS 用 `brew install node` 或去 nodejs.org 下载；缺 Git 也要先装。
   macOS 还要确认 `xcode-select -p` 可用，否则运行 `xcode-select --install`。
2. 克隆并安装：
   git clone https://github.com/Cymene1205/Medreader.git
   cd Medreader
   npm run setup:local
3. 脚本会自动建数据库、构建、创建桌面快捷方式并启动，约 5–15 分钟。
   完成后确认 http://localhost:3000/login 能打开，左侧导航有「CNS 指南」，
   并把登录地址和日志路径发给我。
4. 不要改 .env、不要写入任何 API Key，我稍后自己在网页「模型设置」里填。
```

Agent 完成后，你只需要做第 2 步（注册）和第 3 步（填 API Key）。

> Agent 能帮你完成下载、安装、启动，但**注册账号**和**申请 API Key** 需要你本人操作（涉及邮箱、手机号、支付）。

### 方式 B：自己敲三条命令

macOS 用「终端」，Windows 用 PowerShell（开始菜单搜索 PowerShell）：

```sh
git clone https://github.com/Cymene1205/Medreader.git
cd Medreader
npm run setup:local
```

如果 PowerShell 报「npm.ps1 无法加载，因为在此系统上禁止运行脚本」，把命令换成 `npm.cmd run setup:local` 即可（或直接用「命令提示符」）。

`setup:local` 会自动完成：

- 检查 Node 版本（macOS 还会编译文件夹书签工具）；
- 安装依赖（`npm ci`，约 900 个包）；
- 生成 `.env`（随机 `NEXTAUTH_SECRET`）；
- 建数据库，并把已有 PDF 建立索引；
- 创建桌面文件夹 `MedReader 文献`；
- 构建生产版本并启动，自动打开 <http://localhost:3000/login>；
- 在桌面生成「启动MedReader」「停止MedReader」两个快捷方式（macOS 为 `.command`，Windows 为 `.lnk`）。

---

## 2. 注册第一个账号

浏览器会打开 <http://localhost:3000/login>。

1. 点「注册」；
2. 填昵称、邮箱、密码（至少 8 位）；
3. 注册后自动登录。

账号只存在本机数据库里，不会上传。之后打开桌面「启动MedReader」即可继续使用。

---

## 3. 配置 API

PDF 阅读和结构化解析可直接使用。翻译、问答和分析需要配置相应的模型。

### 3.1 使用 AI 功能时配置文本模型

用于 AI 分析、翻译、大纲、Agent 提问，以及 CNS 开放题评分。（DeepSeek 的 `deepseek-flash` 也原生支持图片，见 3.2。）

1. 打开 <https://platform.deepseek.com> → 登录 → 「API Keys」→ 创建 → 复制 `sk-` 开头的 Key（只显示一次）；
2. 在 MedReader 网页右上角点 **「模型设置」**；
3. 「文本模型」标签 → 服务商选 **DeepSeek（默认）** → 粘贴 Key；
4. 模型名 `deepseek-chat` 已自动填好，点保存。

费用参考：约 ¥1 / 百万输入 tokens、¥2 / 百万输出 tokens，读一篇论文通常几分钱。

想用其他服务商：同一窗口可切 OpenAI、智谱 GLM、Moonshot Kimi、Anthropic（需 OpenAI 兼容代理）；也可以选「自定义（OpenAI 兼容）」，填自己的 baseUrl / Key / 模型名。

### 3.2 图像识别（可选）

只有「对着 figure 提问」才需要。两种选法：

**A. 直接用 DeepSeek（推荐，和文本共用一个 Key）**

1. 右上角「模型设置」→ **「图像识别」** 标签；
2. 服务商选 **「DeepSeek（deepseek-flash）」**，模型名已自动填好；
3. Key 会自动复用文本模型的那个（没自动填就手动粘贴同一个 Key），保存即可。
   DeepSeek 的 `deepseek-flash` 原生支持图片（JPEG / PNG / GIF / WebP），图片按 token 计费。

**B. 用智谱 GLM-4V（有免费额度）**

1. 打开 <https://open.bigmodel.cn> → 注册 → 「API Keys」→ 复制 Key；
2. 「模型设置」→ **「图像识别」** → 服务商选「智谱 GLM-4V（免费额度）」；
3. 粘贴 Key → 保存（模型 `glm-4v-flash` 已填好）。

文本模型和图像模型可以分别用不同服务商，互不影响。配置保存在浏览器本地，换浏览器需重填。

### 3.3 本地 PDF 解析

导入的文件由运行 MedReader 的设备解析。程序通过 PDF.js 获取标题、段落、页码和图注，按版面裁出插图。边界不明确时显示原页预览。在全文框架的图表卡片里点击「查看图注」，再选「问这张图」可附图提问。

### 3.4 完全本地模型（可选）

装了 Ollama 的话，可以在「模型设置 → 自定义」里填：

- Base URL：`http://localhost:11434/v1`
- API Key：`ollama`（随意非空值）
- 模型：`qwen2.5:14b` 之类

这样分析文本不会离开你的电脑（但速度取决于本机性能）。

---

## 4. CNS 发表指南

左侧导航 **「CNS 指南」** 是一套「像审稿人一样读、像作者一样想」的案例式训练：把一个真实研究从选题到审稿拆成 7 章、56 题，做完会按首次通过率生成期刊式成就封面。

### 4.1 入口与结构

1. 左侧导航点 **「CNS 指南」**；
2. 打开案例 **「案例一 · 一个不寻常的器官」**（Science 2026，机械负荷与心脏肿瘤）；
3. 进入后是 **章节目录**：选题、预实验、主实验、组学、机制、成稿、审稿，每章显示题目数和完成进度，可以分几次做完，进度自动保存。

### 4.2 怎么练

- **读数据题**：8 道题直接显示论文原文图（Fig. 1–6），点图片可以看大图；先读图，再选结论。
- **单选题**：先自己判断，再提交。第一次答错只给提示，第二次才揭示答案和考点。
- **开放题**：用自己的话回答，系统按评分点打分；写不完整会提示「还差哪几点」。
- **机制链**：最后一章把整条通路串起来（感受器 → 擦除酶 → 组蛋白标记 → 染色质状态 → 靶基因）。

### 4.3 计分与刊级

- 只看 **首次作答是否通过**；100% → Science，90–99% → Nature，80–89% → Cell，70–79% → 专业顶刊，低于 70% → 大修后接收。
- 全部完成后进入 **成就页**：期刊式封面、模拟接收邮件、首次通过率 / 返修题数 / 用时。
- 时间紧可以走 **快速体验**（7 题，约 12 分钟），完整案例约 60 分钟。

![完成案例后生成的期刊式成就封面（示意）](assets/achievement-cover.jpg)

### 4.4 说明

- 原文图随仓库一起分发，不联网也能看；
- 开放题评分需要第 3.1 节的文本模型；没有 Key 时选择题、读图题仍可正常做；
- 练习进度存在本机数据库，换浏览器不丢，重装系统前请按第 7 节备份。

---

## 5. 导入并读第一篇论文

1. 把 PDF 放进桌面的 **「MedReader 文献」** 文件夹（或任意位置）；
2. 网页「阅读首页」→ 右上角 **「导入 PDF」**；
3. 弹窗里选「待读文献」中的文件，或点「选择其他 PDF」从别处选；
4. 打开原文后，右侧「段落对照」显示当前页正文。点击 PDF 正文选中对应段落，点击译文回到 PDF 高亮整段。长段可点击「展开原文」，折叠状态也会翻译整段。跨页段落的页码可以单独点击。
5. 按需选择「翻译本段」「翻译本页」或「全文翻译」。默认折叠部分出版信息、脚注与图内小字，勾选后可加入翻译。全文翻译可中途停止。已保存的译文在同一账号、文献与模型下会复用。数字、术语和统计阈值的提示仅供核对。
6. 在原文中拖选文字，可高亮、批注或追问。点击段落下方的「追问」会将整段带到 Agent 浮窗。框选图片也可提问。浮窗可收起，电脑上还可以展开到右侧全栏。
7. 左侧按页导航，点击「生成分析」后可查看全文框架、图表和思维导图。顶部可下载分析稿或思维导图。

「文献」页管理在读 / 已读，「批注」页汇总所有标注，「知识库」页可以检索已解析论文与词条。

> 功能差异：macOS 的「选择文件夹」和「移到废纸篓」依赖系统原生书签工具；Windows 上这两项不可用，待读文件夹固定为桌面 `MedReader 文献`。想换位置，改 `.env` 里的 `MEDREADER_READING_DIR` 后重启即可。

---

## 6. 日常启动与停止

| 操作 | 方法 |
|---|---|
| 启动 | 双击桌面「启动MedReader」，或 `npm run start:local` |
| 停止 | 双击桌面「停止MedReader」，或 `npm run stop:local` |
| 打开 | <http://localhost:3000>（服务只监听本机） |

服务启动后会一直在后台运行，关掉终端不会停；电脑重启后需重新双击启动。

如果 MedReader 已经在运行，再次双击「启动MedReader」不会报错，会直接打开现有页面。

---

## 7. 数据在哪、怎么备份

| 内容 | macOS | Windows |
|---|---|---|
| 你的原始 PDF | 桌面 `MedReader 文献` | 桌面 `MedReader 文献` |
| 账号、阅读记录、批注、译文、PDF 副本、CNS 练习进度 | `~/Library/Application Support/MedReader/` | `%LOCALAPPDATA%\MedReader\` |
| 运行日志 | `~/Library/Application Support/MedReader/local-server.log` | `%LOCALAPPDATA%\MedReader\local-server.log` |
| 密钥与端口配置 | 项目目录 `.env` | 项目目录 `.env` |

Windows 上可以在文件资源管理器地址栏输入 `%LOCALAPPDATA%\MedReader` 直接打开。

备份：先停止服务，把上面「账号、阅读记录」那个目录整个拷走即可；换电脑时放回同一路径再启动。

---

## 8. 升级到新版本

请先保存未提交的笔记。在原来克隆的 `Medreader` 目录执行 `npm run stop:local`。按第 7 节备份数据目录、原始 PDF 和项目里的 `.env`。旧安装可能将数据库和上传文件放在项目目录，以 `.env` 的 `DATABASE_URL` 和 `UPLOADS_DIR` 为准。

确认 `git status --short` 没有需要保留的本地改动，然后逐行执行以下命令。任何一步报错都请暂停，保留备份和错误信息。

```sh
git pull --ff-only
npm ci
npx prisma db push
node --env-file=.env --import tsx scripts/index-paper-pdfs.ts
npm run build
npm run start:local
```

v0.4.0 新增译文缓存表。数据库同步时若提示会删除数据，请暂停检查。索引脚本为旧文件补充识别记录，方便重复导入时找到同一篇论文。通过 ZIP 安装的用户请按[本地部署说明](../LOCAL_DEPLOY.md#已有部署升级)处理。

升级后如果页面还是旧版本，强制刷新一次浏览器（macOS `Cmd + Shift + R`，Windows `Ctrl + Shift + R`）。

---

## 9. 常见问题

| 现象 | 处理 |
|---|---|
| `请使用 Node.js 22.13 或更高版本` | Windows 去 nodejs.org 装 LTS 并重开终端；macOS `brew install node`，再重跑 `npm run setup:local` |
| Windows 提示 `npm 不是内部或外部命令` | Node 安装时没勾选 Add to PATH；重装 Node 或手动把安装目录加入 PATH |
| PowerShell 提示 `npm.ps1 ... 禁止运行脚本` | 改用 `npm.cmd run setup:local`，或执行 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| macOS 提示 `请先安装 macOS 命令行开发工具` | 终端执行 `xcode-select --install`，装完重跑 |
| 双击启动却打开旧页面 | 浏览器强制刷新；仍不对就 `npm run stop:local` 后再启动 |
| 3000 端口被别的程序占用 | 关掉占用 3000 的程序再启动；如果占用者就是 MedReader，启动器会自动复用它 |
| 页面打不开 / 启动失败 | 看 `local-server.log`（第 7 节路径），再 `npm run start:local` |
| 构建很慢或失败 | 关闭其他吃内存的程序，确认磁盘至少剩 2 GB，再执行 `npm run build` |
| 不显示原文，但能下载 | 强制刷新并试「按页看图」。从源码升级的电脑需在项目目录执行 `npm ci` 和 `npm run build`，随后重新启动。无需单独安装 PDF.js。 |
| 原件缺失或已损坏 | 在同一账号重新导入相同内容的 PDF。如果已有文件识别记录，系统会补回副本并沿用原论文编号、标注和译文。仅修复原文不会重建缺失的图表图片。没有识别记录的旧文献请优先恢复备份。 |
| 正文缺行或串栏 | 先勾选包含出版信息、脚注与图内小字，核对 PDF。复杂跨栏排版仍可能需要手动框选或用选段追问。 |
| 提示模型鉴权失败 | 在「模型设置」核对所选服务、模型名、接口地址和密钥，测试连接。原文阅读可继续使用。 |
| 扫描件没有正文 | 可查看原页并选图提问。翻译和全文分析需要带 OCR 文字层的 PDF。 |
| 提示 `LLM API key 未配置` | 右上角「模型设置」重填 Key；确认账号有余额 |
| CNS 开放题一直「评审中」 | 文本模型未配置或超时；到「模型设置」检查 Key 后重试 |
| 做完 CNS 没看到封面 | 需要全部题目通过后才会进入成就页；刷新页面再试 |
| 图表提问报错 | 单独配置「图像识别」Key（3.2） |
| 想重来一次 | 停止服务，删掉系统数据目录和项目里的 `.env`，重跑 `npm run setup:local` |

---

## 10. 卸载

1. 双击「停止MedReader」；
2. 删除项目目录 `Medreader`、系统数据目录、桌面两个快捷方式：
   - macOS：`~/Library/Application Support/MedReader`
   - Windows：`%LOCALAPPDATA%\MedReader`
3. 桌面 `MedReader 文献` 里的 PDF 是你的文件，可自行保留。

---

## 11. 隐私说明

- 账号、批注、译文缓存、PDF 和图片保存在 MedReader 部署设备上。解析过程不会把 PDF 转交第三方解析服务。
- 翻译、生成分析、展开待解读的图表、向 Agent 提问或提交开放题时，会将相关文字或图片发送到配置的模型服务。可选的向量检索会把查询与相关文本片段发送到配置的向量接口。
- 分享链接前请确认接收者有权阅读文献。同一部署中，持有链接并已登录的用户可以打开原文。
- 日常阅读与标注不需要配置模型。使用本地模型时，请同时检查文本、视觉和向量服务地址。

---

*MedReader Agent v0.4.0 · MIT License · <https://github.com/Cymene1205/Medreader>*
