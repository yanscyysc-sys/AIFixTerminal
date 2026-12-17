# AITerminal v1.0.0

AITerminal 首个正式开源版本发布！集 **终端内联 AI + Shell**、**SFTP/SCP/FTP 文件工作区**、**离线 VS Code（Monaco）编辑器**、**无代理服务器监控** 与 **串口（COM）调试** 于一体的 Windows 桌面端运维工具。

## 版本亮点

- **终端内联 AI 与 Shell 合一**：在同一终端中直接输入命令或中文自然语言，支持智能识别与 `#` / `?` 前缀触发、高危命令红色警示、实体不透明确认卡片（`Ctrl+Enter` 执行 / `Ctrl+E` 编辑 / `Esc` 取消），兼容 OpenAI、DeepSeek、通义千问、Ollama、OpenRouter 及任意 OpenAI 兼容接口。
- **精准拖拽到子目录上传 + 确认弹窗**：SFTP / SCP / FTP 目录树与列表视图支持逐文件夹翠绿色精准拖拽高亮（无全屏遮挡蒙层）、悬停 650ms 自动展开折叠目录，松手弹出确认弹窗核对本地路径并可编辑远端目标目录；同步支持 **跟随终端目录（Follow-CWD）** 与树状/列表切换。
- **离线 VS Code 内核编辑器**：内置完整离线 Monaco Editor，双击远程文件即可分屏高亮编辑、`Ctrl+S` 一键回传，内网无外网环境即开即用。
- **无代理实时监控与进程管理**：无需远端部署任何 Agent，实时查看 CPU/内存/网络/磁盘与 Top 进程，支持可视化筛选与终止进程。
- **连接分组、密码模板与串口调试**：支持文件夹管理主机、可复用密码/私钥模板、JSON 配置导入导出、Traceroute 诊断与 Windows COM 串口调试。
- **护眼主题与纯本地隐私**：内置护眼深灰配色与自定义主题，所有主机凭据与 API Key 仅存储在本地 `aiterminal-config.json`，零云端上传。

## 安装包选择（Windows x64）

| 文件名 | 类型 | 说明 |
| --- | --- | --- |
| `AITerminal-1.0.0-x64-Portable.exe` | 便携免安装版 | 双击即用，配置文件 `aiterminal-config.json` 保存在 `.exe` 同级目录，适合随身携带与跨机复用 |
| `AITerminal-1.0.0-x64-Setup.exe` | 标准安装版 | NSIS 安装向导，支持自选安装路径并创建桌面/开始菜单快捷方式，配置保存在 `%APPDATA%\AITerminal\` |

## SHA256 校验和

<!-- SHA256_CHECKSUMS_START -->
```text
ddb71098e31e202215b272a6026272115e05af0f2955b07a527c55dafddcf464  AITerminal-1.0.0-x64-Portable.exe
7a4d1cae84f7572ad17e59a51f23466ee2d7a52d548376551a8d22e6a1c5181e  AITerminal-1.0.0-x64-Setup.exe
```
<!-- SHA256_CHECKSUMS_END -->

完整变更记录请查看 [CHANGELOG.md](./CHANGELOG.md)。
