# Changelog

All notable changes to **AITerminal** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-17

### Added

#### 终端内联 AI + Shell 统一工作流
- 在同一 SSH / 串口终端中融合标准 Shell 交互与自然语言 AI 命令规划，支持 **智能自动识别** 与 **前缀触发（`#` / `?`）** 两种模式。
- 新增完全不透明实体卡片式 AI 命令确认浮窗，支持一键执行（`Ctrl+Enter`）、编辑修改（`Ctrl+E`）、拒绝（`Ctrl+Backspace` / `Esc`）及高危命令红色风险警示。
- 内置 OpenAI、DeepSeek、通义千问、Ollama、OpenRouter 及自定义 OpenAI 兼容接口预设与实时连通性测试。
- 支持智能 `Ctrl+C` / `Ctrl+V` 复制粘贴（选中复制不触发 `^C` 中断）、`Ctrl+Shift+F` 全窗口终端搜索高亮、命令历史自动补全及多行命令浮动发送器。

#### SFTP / SCP / FTP 多协议文件工作区
- 支持 SFTP、SCP（远端未启用 SFTP 时自动降级兼容）与 FTP / FTPS 协议浏览、上传、下载、新建、重命名、权限修改（`chmod`）及删除。
- 实现无蒙层精准拖拽上传：拖拽本地文件经过目录树或列表视图时，目标文件夹与 `..` 行以醒目翠绿色高亮；悬停在子目录文件上自动定位其父目录；悬停折叠文件夹 650ms 自动展开。
- 新增实体不透明上传确认弹窗（`将下列文件上传到指定文件夹`），展示待上传本地完整路径，支持核对或手动修改目标远端目录，支持 `Ctrl+Enter` 确认与 `Esc` 取消。
- 新增 **树状 / 列表双视图**、**跟随终端目录（Follow-CWD）** 开关、常用目录收藏、路径栏直达与当前目录实时过滤。

#### 内置离线 VS Code 内核编辑器（Monaco Editor）
- 集成完整离线 Monaco Editor 资源，双击远程文件即可在终端上方分屏编辑并支持 `Ctrl+S` 保存回传服务器。
- 支持多标签页管理、语法高亮、LF / CRLF 换行符与编码保持、查找替换及编辑区最大化切换。

#### 无代理服务器实时监控与进程管理
- 基于现有 SSH 连接实现免探针实时遥测，可视化展示 CPU 总览与分核曲线、内存/缓存使用率、网络实时上下行速率、磁盘挂载空间与 I/O 及系统负载。
- 内置进程管理器，支持关键字过滤进程及一键发送 `SIGTERM` / `SIGKILL` 信号。

#### 连接管理、密码模板与硬件串口（COM）调试
- 新增分组连接管理器，支持树状文件夹整理主机、SSH 密码/私钥认证、配置 JSON 导入导出与 Traceroute 网络诊断。
- 新增可复用 **密码模板** 管理，支持在新建或编辑连接时下拉一键套用凭据。
- 新增 Windows 硬件串口（COM）连接支持，可配置波特率、数据位、停止位、校验位与流控，支持串口日志保存与内联 AI 辅助。

#### 护眼配色主题与便携配置模式
- 提供多套护眼深色终端背景预设、自定义拾色器、实体 AI 卡片背景色与自定义终端背景图片（含不透明度调节）。
- 支持 Electron 便携模式（Portable）：自动在可执行文件同级目录读写 `aiterminal-config.json`，并兼容标准 NSIS 安装模式。
