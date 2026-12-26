# dsh-plugin-gateway

[English](./README.md) | 简体中文

面向 **DeepSeek Harness（DSH）** 的轻量级统一插件网关——将体量庞大的插件工具 Schema 改为**按需展开**，通过宿主正规工具执行管道调用，并提供**只读自动盘点 + 手动确认纳管**能力，在不破坏前缀缓存的前提下给上下文瘦身。

![version](https://img.shields.io/badge/version-0.3.0-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![node](https://img.shields.io/badge/node-%3E%3D20-339933)
![dsh](https://img.shields.io/badge/DSH-web%20profile-7c3aed)

## 核心特性

- **按需展开工具 Schema**：把设置为 `on-demand` 的插件工具从 `system-prompt/assemble` 中收起，发给模型的工具外壳保持固定不变（不按轮伸缩，保护 Prompt Prefix Cache）；模型需要时调用 `plugin_inspect` → `plugin_call`。
- **走宿主正规执行管道**：`plugin_call` 执行前现算实时 `schemaVersion` 并完成严格 JSON Schema 参数校验（不匹配/缺参时零副作用返回结构化错误与当前签名），通过 `ctx.tools.execute(...)` 执行，完整保留权限门、`pre-execute` / `post-execute`（如 `save-token`）与取消信号。
- **三表分离的只读自动盘点（v0.3.0）**：将「运行中插件（`runningFibers`）」「已安装包（`installedPackages`）」「可下载市场目录（仅手动刷新）」严格分开，绝不混算工具数或节省量。
- **默认直通 + 主人显式纳管**：新发现、新安装的插件默认保持未纳管原样直通；前缀启发式只作为候选提示（`owner: "unknown"`），绝不自动接管；必须由主人在面板或 API 显式确认后才纳入 `on-demand`。
- **硬保护红线**：核心工具（`pwsh`、`ops_bash`、`read`/`write`/`edit`/`glob`/`grep`、`memory_search`/`memory_write`、`send_meme`、`schedule_*` 等）、网关自身（`plugin_inspect`/`plugin_call`）以及 `mcp__*` 均受硬保护，不可误收。
- **故障安全兜底**：状态文件损坏或无法解析时自动强制 `enabled: false`（直通还原）并显示 `loadError`。
- **零运行时依赖**：纯原生 ESM，无需 `npm install`，无需构建步骤。

---

## 安装指南

要求：已安装 DeepSeek Harness（DSH）与 Node.js >= 20。

### 方式一：DSH 官方 CLI 一键安装（推荐，零手改 JSON）

```bash
# 从 GitHub 安装到 desktop profile
dsh plugin --profile desktop add github:W-H0o0/dsh-plugin-gateway

# 或安装到 web profile
dsh plugin --profile web add github:W-H0o0/dsh-plugin-gateway

# 或从本地解压目录安装
dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-gateway
```

卸载命令：

```bash
dsh plugin --profile desktop remove dsh-plugin-gateway
```

### 方式二：无 BOM 一键安装脚本（适合下载 ZIP 或 `git clone`）

解压或克隆 [W-H0o0/dsh-plugin-gateway](https://github.com/W-H0o0/dsh-plugin-gateway) 后，进入插件目录运行自带的零依赖安装脚本（自动备份 `package.json`、自动剥离已有 UTF-8 BOM、以纯无 BOM UTF-8 写入 `dependencies` 和 `dsh.profile.bundles` 并创建 `node_modules` 联接）：

```bash
node install.mjs                       # 默认挂入 ~/.dsh/profiles/desktop
node install.mjs --profile web         # 或挂入 web profile
node install.mjs --uninstall           # 一键干净卸载
node install.mjs --fix-bom             # 仅修复 profile package.json 的 UTF-8 BOM 问题
```

### 方式三：直接让 DSH 里的 AI 帮你装

把下面这句话直接发给 DSH：

> 请帮我从 https://github.com/W-H0o0/dsh-plugin-gateway 安装 `dsh-plugin-gateway` 到我当前的 profile（`desktop` 或 `web`），优先使用 `dsh plugin add` 或仓库自带的 `node install.mjs`（确保写入无 BOM 的 UTF-8），装好后提醒我重启 DSH。

### 方式四：手动安装与 Windows UTF-8 BOM 排障

如果手动编辑 `~/.dsh/profiles/desktop/package.json`：
1. 将插件目录放到例如 `<DSH_HOME>/plugins/dsh-plugin-gateway`；
2. 在 `dependencies` 加入 `"dsh-plugin-gateway": "link:<使用正斜杠的绝对路径>"`，并在 `dsh.profile.bundles` 末尾追加 `"dsh-plugin-gateway"`；
3. 在 `~/.dsh/profiles/desktop/node_modules/dsh-plugin-gateway` 创建指向插件目录的目录联接（Windows junction / macOS & Linux symlink）；
4. 重启 DSH，左侧栏出现 **插件网关**，且 `GET http://127.0.0.1:<gui-port>/plugin-gateway/api/state` 返回 `version: "0.3.0"` 即成功。

> **⚠️ Windows 常见启动报错排障：`Unexpected token '﻿', "{\n  "n"... is not valid JSON`**
> 原因是在 Windows 上使用 **PowerShell 5.1 的 `Set-Content -Encoding UTF8` / `Out-File -Encoding UTF8`** 或旧版自带记事本编辑 `package.json`，被强行写入了 **UTF-8 BOM 头（`\uFEFF`）**，导致 Node.js `JSON.parse()` 崩溃。
>
> **3 秒修复**：在插件目录运行 `node install.mjs --fix-bom`，或在 PowerShell 中直接执行：
> ```powershell
> $p = "$env:USERPROFILE\.dsh\profiles\desktop\package.json"
> $txt = [System.IO.File]::ReadAllText($p).TrimStart([char]0xFEFF)
> [System.IO.File]::WriteAllText($p, $txt, (New-Object System.Text.UTF8Encoding($false)))
> ```
> 执行完毕后点击 DSH 弹窗的「重启」即可恢复。

---

## 快速上手

1. 重启 DSH 后，点击左侧栏 **插件网关** 打开面板：
   - **总开关**：取消勾选即可一键直通还原（恢复网关接管前的原始工具暴露）；
   - **四数账本**：逐插件分开展示「清单声明 / 已注册 / 本会话可见 / 本轮实际移除」及实时 `schemaBytes`，未加载插件标注 `not-loaded` 且不计节省；
   - **Top 12 胖工具排行**：按真实 JSON 字节降序展示最占上下文的工具，方便精准挑大户；
   - **自动盘点四页签**：`运行中插件` / `已安装包` / `可下载目录（仅手动刷新）` / `工具归属证据表`（勾选确认过的工具即可手动 **确认纳管**）。
2. 模型侧按需调用流程：
   - 先调 `plugin_inspect({ plugin: "<插件名>" })` 获取实时 `actionId`、`schemaVersion` 与参数签名；
   - 再调 `plugin_call({ plugin, actionId, schemaVersion, arguments })` 执行动作。

---

## 离线一键直通恢复

即使不进界面，也可以随时离线回退：
1. 打开 `~/.dsh/plugin-gateway.json`（Windows 为 `%USERPROFILE%\.dsh\plugin-gateway.json`），将 `"enabled"` 改为 `false`（注意保存为无 BOM UTF-8）；
2. 重启 DSH；
3. 确认面板与 `/plugin-gateway/api/state` 显示 `enabled: false`，所有工具已恢复原样暴露。

---

## 开发与测试

```bash
npm test
# 等价于依次运行：
node check-gateway.mjs   # 7 项核心管道与缓存/权限回归
node check-v03.mjs       # 10 项 v0.3.0 自动盘点、归属证据、手动纳管与客户端沙箱回归
node check-portable.mjs  # 跨机可移植性回归
```

## 开源许可

[MIT](./LICENSE) © 2026 YG
