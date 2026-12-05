# MedReader Agent 快速开始（macOS / Windows 本地版）

**MedReader Agent** 是一个把「读图 / 翻译 / 问答 / 原文定位」收进一个界面的医学文献 AI 阅读器。本地运行时，PDF、账号、批注都保存在你自己的电脑上。

- 仓库：<https://github.com/Cymene1205/Medreader>
- 版本：v0.3.4（npm 包名 `medreader-agent`）
- 系统：macOS（Apple Silicon / Intel）· Windows 10 / 11（64 位）
- 时间：首次安装约 3–10 分钟

---

## 0. 开始前

需要：

1. 一台 macOS 或 Windows 10/11 电脑，能联网；
2. **Node.js 22.13+** 和 **Git**；
3. 一个 [DeepSeek](https://platform.deepseek.com) 账号（充值几元即可，按量计费）；
4. 一个能在终端执行命令的 AI Agent（Claude Code / Codex / DeepSeek Harness 等），或者你自己会复制粘贴命令。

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

1. 检查环境：`node -v` 需要 ≥ 22.13，`git --version` 需要可用。
   缺 Node 就装 LTS：Windows 用 `winget install OpenJS.NodeJS.LTS`，
   macOS 用 `brew install node` 或去 nodejs.org 下载；缺 Git 也要先装。
   macOS 还要确认 `xcode-select -p` 可用，否则运行 `xcode-select --install`。
2. 克隆并安装：
   git clone https://github.com/Cymene1205/Medreader.git
   cd Medreader
   npm run setup:local
3. 脚本会自动建数据库、构建、创建桌面快捷方式并启动，约 3–10 分钟。
   完成后把登录地址（应为 http://localhost:3000/login）和日志路径发给我。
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
- 安装依赖（`npm ci`）；
- 生成 `.env`（随机 `NEXTAUTH_SECRET`，`PDF_PARSE_MODE=local`）；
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

AI 功能需要你自己提供模型 API。**文本模型是必需的**，图像和云端解析可选。

### 3.1 文本模型（必需）

用于 AI 分析、翻译、大纲、Agent 提问。

1. 打开 <https://platform.deepseek.com> → 登录 → 「API Keys」→ 创建 → 复制 `sk-` 开头的 Key（只显示一次）；
2. 在 MedReader 网页右上角点 **「模型设置」**；
3. 「文本模型」标签 → 服务商选 **DeepSeek（默认）** → 粘贴 Key；
4. 模型名 `deepseek-chat` 已自动填好，点保存。

费用参考：约 ¥1 / 百万输入 tokens、¥2 / 百万输出 tokens，读一篇论文通常几分钱。

想用其他服务商：同一窗口可切 OpenAI、智谱 GLM、Moonshot Kimi、Anthropic（需 OpenAI 兼容代理）；也可以选「自定义（OpenAI 兼容）」，填自己的 baseUrl / Key / 模型名。

### 3.2 图像识别（可选）

只有「对着 figure 提问」才需要。推荐智谱 `glm-4v-flash`，有免费额度。

1. 打开 <https://open.bigmodel.cn> → 注册 → 「API Keys」→ 复制 Key；
2. MedReader 右上角「模型设置」→ **「图像识别」** 标签；
3. 服务商选「智谱 GLM-4V（默认）」→ 粘贴 Key → 保存（模型 `glm-4v-flash` 已填好）。

文本模型和图像模型可以分别用不同服务商，互不影响。配置保存在浏览器本地，换浏览器需重填。

### 3.3 云端 PDF 解析（可选）

新安装默认 `PDF_PARSE_MODE=local`：直接在本机提取文字和图表页面，**不需要 MinerU，也不消耗额度**。扫描版 PDF 或需要更精准的图表/OCR 时再开云端：

1. 打开 <https://mineru.net> → 注册 → 「API 管理」→ 创建 Token；
2. 编辑项目目录里的 `.env`，改两行：

```ini
MINERU_API_TOKEN=sk-你的token
PDF_PARSE_MODE=mineru
```

3. 停止并重新启动：桌面「停止MedReader」→「启动MedReader」，或 `npm run stop:local` + `npm run start:local`。

### 3.4 完全本地模型（可选）

装了 Ollama 的话，可以在「模型设置 → 自定义」里填：

- Base URL：`http://localhost:11434/v1`
- API Key：`ollama`（随意非空值）
- 模型：`qwen2.5:14b` 之类

这样分析文本不会离开你的电脑（但速度取决于本机性能）。

---

## 4. 导入并读第一篇论文

1. 把 PDF 放进桌面的 **「MedReader 文献」** 文件夹（或任意位置）；
2. 网页「阅读首页」→ 右上角 **「导入 PDF」**；
3. 弹窗里选「待读文献」中的文件，或点「选择其他 PDF」从别处选；
4. 解析完成后：

- 左侧：全文框架 / 大纲；
- 中间：原文 PDF、图表卡片、思维导图；
- 右侧：Agent 提问、翻译、标注；
- 在原文里选中文字，可以高亮、写批注、翻译；
- 顶部可以下载 Markdown 分析稿或思维导图 HTML。

「文献」页管理在读 / 已读，「批注」页汇总所有标注。

> 功能差异：macOS 的「选择文件夹」和「移到废纸篓」依赖系统原生书签工具；Windows 上这两项不可用，待读文件夹固定为桌面 `MedReader 文献`。想换位置，改 `.env` 里的 `MEDREADER_READING_DIR` 后重启即可。

---

## 5. 日常启动与停止

| 操作 | 方法 |
|---|---|
| 启动 | 双击桌面「启动MedReader」，或 `npm run start:local` |
| 停止 | 双击桌面「停止MedReader」，或 `npm run stop:local` |
| 打开 | <http://localhost:3000>（服务只监听本机） |

服务启动后会一直在后台运行，关掉终端不会停；电脑重启后需重新双击启动。

---

## 6. 数据在哪、怎么备份

| 内容 | macOS | Windows |
|---|---|---|
| 你的原始 PDF | 桌面 `MedReader 文献` | 桌面 `MedReader 文献` |
| 账号、阅读记录、批注、PDF 副本 | `~/Library/Application Support/MedReader/` | `%LOCALAPPDATA%\MedReader\` |
| 运行日志 | `~/Library/Application Support/MedReader/local-server.log` | `%LOCALAPPDATA%\MedReader\local-server.log` |
| 密钥与端口配置 | 项目目录 `.env` | 项目目录 `.env` |

Windows 上可以在文件资源管理器地址栏输入 `%LOCALAPPDATA%\MedReader` 直接打开。

备份：先停止服务，把上面「账号、阅读记录」那个目录整个拷走即可；换电脑时放回同一路径再启动。

---

## 7. 升级到新版本

macOS / Windows 相同（先关掉正在读的网页）：

```sh
cd Medreader
git pull
npm ci
npx prisma db push
npm run build
npm run stop:local
npm run start:local
```

数据库和阅读记录在系统数据目录里，升级不会丢。若旧论文的图表缺失，再执行一次：

```sh
npx tsx --env-file=.env scripts/index-paper-pdfs.ts
```

---

## 8. 常见问题

| 现象 | 处理 |
|---|---|
| `请使用 Node.js 22.13 或更高版本` | Windows 去 nodejs.org 装 LTS 并重开终端；macOS `brew install node`，再重跑 `npm run setup:local` |
| Windows 提示 `npm 不是内部或外部命令` | Node 安装时没勾选 Add to PATH；重装 Node 或手动把安装目录加入 PATH |
| PowerShell 提示 `npm.ps1 ... 禁止运行脚本` | 改用 `npm.cmd run setup:local`，或执行 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| macOS 提示 `请先安装 macOS 命令行开发工具` | 终端执行 `xcode-select --install`，装完重跑 |
| `3000 端口已被其他服务占用` | 先关掉占用 3000 的程序（或重启电脑）再启动 |
| 页面打不开 / 启动失败 | 看 `local-server.log`（第 6 节路径），再 `npm run start:local` |
| 导入后一直解析失败 | 扫描版 PDF 需开云端解析（3.3）；或删掉该论文重新导入 |
| 提示 `LLM API key 未配置` | 右上角「模型设置」重填 Key；确认账号有余额 |
| 图表提问报错 | 单独配置「图像识别」Key（3.2） |
| 想重来一次 | 停止服务，删掉系统数据目录和项目里的 `.env`，重跑 `npm run setup:local` |

---

## 9. 卸载

1. 双击「停止MedReader」；
2. 删除项目目录 `Medreader`、系统数据目录、桌面两个快捷方式：
   - macOS：`~/Library/Application Support/MedReader`
   - Windows：`%LOCALAPPDATA%\MedReader`
3. 桌面 `MedReader 文献` 里的 PDF 是你的文件，可自行保留。

---

## 10. 隐私说明

- PDF、账号、批注、数据库都只在本机；
- 只有你主动点击分析 / 翻译 / 提问时，相关文本（或图表截图）才会发送到你在「模型设置」里选择的服务商；
- 想完全不出本机，用 Ollama（3.4）；想完全离线阅读，不配 API 也能导入和看原文。

---

*MedReader Agent v0.3.4 · MIT License · <https://github.com/Cymene1205/Medreader>*
