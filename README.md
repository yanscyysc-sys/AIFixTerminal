# AITerminal

<p align="center">
  <strong>新一代 AI 驱动的一体化 SSH 终端、SFTP/SCP/FTP 文件工作区、离线 VS Code 编辑器与服务器实时监控桌面客户端</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v1.0.0-2ea043?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square" alt="License" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-0078d6?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Electron-31-47848f?style=flat-square" alt="Electron" />
  <img src="https://img.shields.io/badge/React-18-61dafb?style=flat-square" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178c6?style=flat-square" alt="TypeScript" />
</p>

---

## 核心特性

### 1. 终端内联 AI + Shell 统一交互
- **同一终端直接对话**：在标准 SSH / 串口终端中直接输入命令或中文自然语言。常规 Shell 命令直通远端 PTY，自然语言需求自动唤醒内联 AI 命令卡片。
- **双触发模式**：支持 **智能自动识别** 与 **前缀触发（`#` / `?` 开头）**，兼顾高效操作与零误触。
- **安全可控**：支持人工确认执行（执行 / 修改 / 拒绝）与高危命令（`rm -rf`、`mkfs`、`reboot` 等）红色风险提示；AI 浮窗卡片采用完全不透明实体深色背景，不透字、不遮挡阅读。
- **全功能终端体验**：基于 xterm.js，内置智能 `Ctrl+C` / `Ctrl+V` 复制粘贴（选中复制不发送 `^C` 中断）、`Ctrl+Shift+F` 全窗口正则/文本搜索高亮、历史命令与上下文自动补全、多行命令浮动发送器。
- **非阻塞多标签连接与两阶段自动重连**：
  - 新建连接与断线重连均在对应页签内后台异步执行，绝不阻塞切换其他页签、编辑文件或菜单操作；顶部页签栏直观区分 `已连接（绿点）`、`连接中（蓝色旋转）`、`重连中（琥珀旋转）` 与 `已停止（红点）`。
  - **第一阶段（无感后台重连）**：支持按主机或全局配置断线自动重连时长（默认 `30s`，`0~300s` 可调），保留现有终端输出与滚屏，网络恢复即无缝续连。
  - **第二阶段（MobaXterm 风格停止提示）**：重连超时或手动停止后，在当前终端内输出 `Session stopped` 交互提示，支持按 `R` 立即重连、按 `Enter` 关闭页签、按 `S` 保存终端输出，或点击顶部条修改配置。

### 2. SFTP / SCP / FTP 多协议文件工作区
- **多协议无缝兼容**：原生支持 SFTP、SCP（远端未开启 SFTP 子系统时自动降级兼容）与 FTP / FTPS。
- **精准拖拽到子目录上传 + 确认弹窗**：
  - 拖拽本地文件经过左侧目录树或列表视图时，无遮挡蒙层，直接以醒目翠绿色高亮悬停的目标文件夹（或 `..` 上一级目录）；悬停在展开子目录内的文件上时自动指向其所在目录。
  - 悬停在折叠文件夹上约 650ms 自动展开目录树，方便直达深层子目录。
  - 松手后弹出不透明上传确认弹窗，完整展示待上传本地路径并支持审阅/手动修改远端目标文件夹，确认后逐一上传并自动刷新目录。
- **树状 / 列表双视图 & 跟随终端目录**：支持勾选 **跟随终端目录（Follow-CWD）**，终端执行 `cd` 时文件树自动同步；支持收藏常用目录、路径栏直达、过滤搜索、右键菜单（新建、重命名、权限 `chmod`、上传/下载、终端 `cd`）。

### 3. 内置离线 VS Code 内核编辑器（Monaco Editor）
- 双击远程文件即在终端上方分屏打开，完整打包离线 Monaco 资源，内网/无外网环境零延迟运行。
- 支持语法高亮、编码与换行符（LF / CRLF）保持、撤销/重做、查找替换、`Ctrl+S` 一键保存回传远端服务器，并可最大化编辑区。

### 4. 无代理服务器实时监控与进程管理
- **零侵入 Agentless 监控**：无需在远端服务器安装任何探针，通过现有 SSH 会话自动采集 CPU 总负载与分核使用率、内存/缓存占用、网络实时上下行速率、磁盘挂载点空间与 I/O、系统运行时间与 Top 进程。
- **可视化进程管理器**：支持搜索筛选进程、按资源查看，并可一键发送 `SIGTERM` 或 `SIGKILL` 终止异常进程。

### 5. 连接管理、密码模板与串口（COM）调试
- **分组连接管理**：支持文件夹树状归类主机、SSH 密码与私钥（含口令）认证、自定义连接超时、独立 FTP 凭据、配置 JSON 导入/导出、网络路由追踪（Traceroute）。
- **可复用密码模板**：统一维护多套常用用户名与密码/私钥模板，新建主机时下拉一键套用，大幅减少重复录入。
- **硬件串口调试（COM）**：原生支持 Windows 串口列表扫描、波特率 / 数据位 / 停止位 / 校验位 / 流控配置、日志导出，同样支持终端内联 AI 与全文搜索。

### 6. 护眼配色主题与便携模式
- **护眼深色主题**：提供多种终端背景色预设、自定义拾色器、实体 AI 卡片配色与自定义背景图片（可调不透明度）。
- **真正开箱即用的便携模式**：便携版自动在 `.exe` 同级目录生成并读写 `aiterminal-config.json`，U 盘随身携带或跨机同步配置零负担。

---

## 技术架构

| 层级 | 技术栈 |
| --- | --- |
| 桌面容器 | Electron 31（`contextIsolation: true` 安全预加载桥接） |
| 前端框架 | React 18 + TypeScript 5.6 + Tailwind CSS 3 + Lucide Icons |
| 终端内核 | `@xterm/xterm` 5.5 + `addon-fit` / `addon-search` / `addon-web-links` |
| 代码编辑器 | `monaco-editor` 0.52（离线打包，无外部 CDN 依赖） |
| 远程传输协议 | `ssh2`（SSH / SFTP / SCP） + `basic-ftp`（FTP / FTPS） + Windows 串口桥接 |
| 构建与打包 | Vite 5 + esbuild + `electron-builder` 24（Windows x64 Portable / NSIS） |

```text
AITerminal/
├── electron/                 # Electron 主进程、预加载脚本与系统服务
│   ├── main.ts               # 窗口生命周期与 IPC 路由
│   ├── preload.ts            # contextBridge 安全暴露 API（含 webUtils.getPathForFile）
│   └── services/             # SSH/SFTP/SCP、FTP、串口、AI 规划、配置持久化存储
├── src/                      # React 渲染进程
│   ├── App.tsx               # 主工作台布局与会话管理
│   ├── monacoSetup.ts        # 离线 Monaco 语言与 Worker 配置
│   └── components/           # TerminalPane、SftpSidebar、MonacoEditorPane、MonitorSidebar 等
├── scripts/                  # Electron 打包脚本与图标生成工具
├── build/                    # 应用图标资源
└── electron-builder.json5    # Windows Portable & NSIS 打包配置
```

---

## 下载与安装

前往 [GitHub Releases](https://github.com/yanscyysc-sys/AIFixTerminal/releases) 下载最新 Windows x64 安装包或便携版：

| 版本类型 | 文件名 | 适用场景 | 配置文件存储位置 |
| --- | --- | --- | --- |
| **便携版（Portable）** | `AITerminal-1.0.0-x64-Portable.exe` | 免安装、即点即用、U 盘或跨电脑随身携带 | 与 `.exe` 同级目录下的 `aiterminal-config.json`（首次启动若存在旧版 AppData 配置会自动迁移） |
| **安装版（Setup）** | `AITerminal-1.0.0-x64-Setup.exe` | 常规安装到本机，自动创建桌面与开始菜单快捷方式 | `%APPDATA%\AITerminal\aiterminal-config.json` |

---

## AI 模型配置指南

点击右上角设置图标进入 **系统设置 -> AI 模型配置**，AITerminal 支持任意 **OpenAI 兼容接口（`/v1/chat/completions`）**：

| 预设 / 服务商 | 推荐 Base URL | 示例 Model ID | 说明 |
| --- | --- | --- | --- |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o-mini` / `gpt-4o` | 官方接口，需填写 OpenAI API Key |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` | 高性价比中文运维命令生成 |
| **通义千问** | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-max` | 阿里云百炼 OpenAI 兼容模式 |
| **Ollama（本地离线）** | `http://127.0.0.1:11434/v1` | `qwen2.5-coder:14b` | 纯本地部署，API Key 可留空或填任意占位符 |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `anthropic/claude-3.7-sonnet` | 聚合多家前沿大模型 |
| **自定义** | `https://api.example.com/v1` | `your-model-id` | 适配自建 vLLM / One API / LiteLLM 等私有网关 |

配置完成后，可点击 **测试连接** 验证接口连通性与响应延迟。

---

## 常用快捷键

| 场景 | 快捷键 | 功能说明 |
| --- | --- | --- |
| **终端** | `Ctrl + C` / `Ctrl + Shift + C` | 选中文本时智能复制（不发送 `^C`）；未选中时发送标准终端中断信号 |
| **终端** | `Ctrl + V` / `Ctrl + Shift + V` | 粘贴剪贴板内容到当前终端 |
| **终端** | `Ctrl + Shift + F` | 打开终端顶部搜索栏，支持全窗口匹配高亮与上/下一个跳转 |
| **内联 AI 卡片** | `Ctrl + Enter` | 确认并执行当前 AI 生成的命令 |
| **内联 AI 卡片** | `Ctrl + E` | 编辑当前 AI 生成的命令后再执行 |
| **内联 AI 卡片** | `Ctrl + Backspace` / `Esc` | 拒绝或关闭当前 AI 建议卡片 |
| **多行命令面板** | `Ctrl + Enter` | 一键发送多行命令或脚本到当前终端 |
| **已停止会话终端** | `R` / `Enter` / `S` | 重新连接当前会话 / 关闭当前页签 / 保存终端输出日志 |
| **SFTP 上传确认弹窗** | `Ctrl + Enter` / `Esc` | 确认上传到目标文件夹 / 取消关闭弹窗 |
| **内置代码编辑器** | `Ctrl + S` | 保存修改并自动回传覆盖远端文件 |
| **内置代码编辑器** | `Ctrl + F` / `Ctrl + Z` / `Ctrl + Y` | 查找与替换 / 撤销 / 重做 |

---

## 本地开发与构建

### 环境要求
- **Node.js** `18+`（推荐 `22 LTS`）
- **npm** `9+`
- **Windows 10 / 11 x64**（用于构建 Windows 桌面安装包）

### 启动与构建命令

```bash
# 0. 克隆仓库
git clone https://github.com/yanscyysc-sys/AIFixTerminal.git
cd AIFixTerminal

# 1. 安装依赖
npm install

# 2. 编译 Electron 主进程与预加载脚本（含 TypeScript 类型检查）
npm run build:electron

# 3. 编译前端渲染层（Vite + React）
npm run build:renderer

# 4. 一键全量构建并本地启动 Electron 应用
npm start

# 5. 打包 Windows x64 便携版 (.exe) 与安装版 (.exe) 到 release/ 目录
npm run pack:win
```

如需热更新开发前端界面，可在终端 A 运行 `npm run dev:vite`，在终端 B 运行 `npm run build:electron` 后启动 Electron。

---

## 安全与隐私说明

- **纯本地存储**：您的所有 SSH 主机配置、登录密码、私钥路径、密码模板、收藏目录及 AI API Key 均**仅保存在本机 `aiterminal-config.json` 文件中**，不会上传至任何第三方服务器或云端账号。
- **无内置私有凭据**：开源发行版本不含任何硬编码 API Key、内网地址或遥测追踪代码。
- **可控的 AI 请求**：仅当您主动触发内联 AI 时，才会将您输入的指令与配置长度内的最近终端上下文发送至您自行配置的模型 API 接口。
- **防误操作保护**：默认开启人工确认执行与高危命令红色警示，确保生产环境运维安全可控。

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源发布。
