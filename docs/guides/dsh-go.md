# 在 DSH Go（手机端）上使用 SoloPup Memory / Using SoloPup Memory on DSH Go

**本文是专门面向 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go)（DeepSeek Harness 手机端）用户的说明与反馈征集页。**

> **诚实说明现状**：作者手头目前没有安卓真机，SoloPup Memory 对 DSH Go 的兼容性核对目前基于**静态代码审计**与 **macOS 原生 DSH `0.2.2-rc.3` 实测**，尚未在安卓真机环境跑过完整端到端验收。非常欢迎正在用 DSH Go 的朋友帮我们实测并提反馈，一起把手机端体验打磨好。

---

## 一、两种运行模式的兼容性说明

### 1. 远程伴侣模式（Remote Companion，SSH / P2P 连电脑或服务器）

- **兼容性：100% 原生兼容。**
- 在这种模式下，SoloPup Memory 实际运行在你电脑或服务器上的 DSH 中，手机端只负责交互展示。所有记忆存储、自动做梦、跨会话检索与只读桥都与桌面端完全一致。

### 2. 安卓本地模式（Local：内置 PRoot Ubuntu 24.04 + Node 24+）

从代码静态核对来看，SoloPup Memory 的架构与手机本地 PRoot 环境契合度很高：

- **0 第三方 npm 依赖，纯 ESM**：无 `postinstall` 脚本、无原生 `.node` 二进制，不需要 ARM64 交叉编译或 `node-gyp`。
- **内置能力全由 Node 24 原生提供**：`node:sqlite`（FTS5 检索）和 `Intl.Segmenter('zh')`（中文口语分词）均为 Node 内置，不依赖外部二进制。
- **PRoot 权限收紧安全降级**：`chmodSync(0700/0600)` 失败时会自动安全忽略，不会因为虚拟文件系统挂载属性阻断记忆读写。
- **保持无感记忆**：不额外注册手机端面板，不打扰日常对话界面。

为什么 0.30.0 尤其适合手机端和“养大肥鱼”？

- **随手开窗闲聊不丢上下文**：三层工作区路由会把桌面/下载/默认目录等随手开窗自动归入 `casual/`，换个位置也能接上日常碎片。
- **4 字短句即可入日记**：去掉无意义水词（如“好的”“嗯嗯”），用自然陪伴语气组织，超过 7 天的日记自动归档为周报（`daily/weekly/YYYY-Wxx.md`）。
- **零配置默认开启自动做梦**：默认不用配项目列表和模型路由，空闲时自动整理并在有原话依据时执行窄范围单值口语更正。
- **只读“串门抄笔记”与“记忆镜像”**：只读参考 `whale-diary.md`（严格排除 `whale-diary-private.md`）与受支持的 `dsh-fish-memory` 文件，不改动原插件任何文件。

> **已知需真机确认的 3 个边界**：
> 1. **内置版本下限**：需 DSH Go 本地环境满足 `Node >= 24.9` 且内置 DSH 在 `>= 0.2.1-rc.0 < 0.3.0`。
> 2. **PRoot 文件系统与 WAL 锁**：写锁（`O_EXCL`）和 SQLite WAL 派生缓存在常规 PRoot 目录下应可工作；0.30 已内置损坏检测与自动降级重建。若遇 `unsafe-file`、`EPERM` 或 `memory-lock-busy`，请反馈路径环境。
> 3. **手机切后台休眠**：App 切后台时空闲定时器会随系统冻结而顺延（队列与日记已即时落盘，不丢数据，回到前台继续消化）。

---

## 二、如何在 DSH Go 安装

1. **通过 DSH Go 内置市场安装**：在 DSH Go 市场中搜索 **SoloPup Memory**，或打开分享链接 `https://go.dshtui.com/p/solopup-memory` 一键安装。
2. **命令行安装（Remote 或本地终端）**：

```sh
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

（请把 `desktop` 替换为你实际使用的 profile 名称；同一 profile 中请勿与 `dsh-fish-memory` 同时启用，两者共用 `id: memory` 槽位。）

安装后重启对应 profile，在对话或工具检查中运行 `memory_status`，确认已加载版本为 `0.30.0`。

---

## 三、最希望社区帮忙实测的 5 件事

如果你愿意帮我们测一测安卓本地模式，重点看这 5 项就够了：

1. **安装加载与版本下限**：`memory_status` 是否正常返回 `0.30.0`？内置 Node 与 DSH 版本是多少？
2. **随手开窗闲聊与跨会话召回**：在默认目录/随手开窗发一条 4 字以上的短偏好或日常（例如“记住我最近在追某部番”），再新开一个会话问 AI，看能否自然带出记忆。
3. **PRoot 连续读写与 SQLite WAL**：连续对话、口语改口、触发 `memory_search` 时，有没有出现 `EPERM`、`unsafe-file`、`memory-lock-busy` 或 SQLite 报错？
4. **切后台与自动做梦**：手机切到后台再切回来后，日记、会话交接卡和做梦整理是否正常推进，有没有明显卡顿或异常耗电？
5. **养大肥鱼共存与只读桥**：与 `dsh-soul`、`dsh-dafeiyu`、`dsh-bili-whale` 同时启用是否正常？读取 `whale-diary.md` 或镜像 `dsh-fish-memory` 是否只读无副作用？

---

## 四、如何提交反馈（可复制模板）

请前往 [SoloPup Memory Issues 页面](https://github.com/OakcoderX/solopup-memory/issues/new/choose)（选择 **Platform / 平台观察** 或 **Bug Report**），直接复制以下模板填写即可：

```text
- 机型与安卓版本：
- DSH Go 版本：
- 运行模式（Local 本地 / Remote 远程）：
- 内置 Node 与 DSH 版本（如知道）：
- memory_status 输出或报错信息：
- 实测场景与结果（切勿上传真实隐私记忆库）：
```

> **隐私提醒**：提交反馈时请使用虚构或脱敏后的测试短句，不要把包含个人隐私、路径账号或私人日记的原文件直接作为附件上传。

---

## English Summary

**SoloPup Memory `0.30.0` & DSH Go (`ccch1mneyyy/dsh-Go`) Compatibility Notes**

- **Remote Companion mode**: 100% compatible (the plugin runs on your desktop/server DSH host).
- **Android Local mode (PRoot Ubuntu 24.04 + Node 24+)**: Statically verified compatible (zero third-party npm dependencies, pure ESM, no native `.node` addons, built-in `node:sqlite` & `Intl.Segmenter('zh')`, non-blocking `chmodSync` fallback, and invisible headless operation with no extra mobile UI clutter).
- **Call for Android testers**: Because the maintainer currently does not have an Android device on hand, real-device PRoot verification is still open. Please share your test observations (version check, casual cross-session recall, SQLite WAL / file lock behavior, background resume, and companion plugin coexistence) via [GitHub Issues](https://github.com/OakcoderX/solopup-memory/issues/new/choose).
