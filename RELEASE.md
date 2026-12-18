# SoloPup Memory 0.30.0（历史发行说明）

**当前稳定版为 0.32.0。** [正式发版与校验](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [0.32 新版解读](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html) · [English](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.en.html)。下文保留 0.30.0 的原始发布范围。

0.30.0 是 SoloPup Memory 的正式稳定版，通过 npm 的 `latest` 渠道发行，主打**「零配置无感长记忆」**，面向编程工作区、日常随手闲聊、DSH「养大肥鱼」以及 [DSH Go 手机端](docs/guides/dsh-go.md)（远程 100% 兼容，安卓本地 PRoot 架构静态兼容、欢迎真机反馈），保持 **0 第三方 npm 依赖**。

## 0.30 的核心改进

- **无感随手闲聊与三层工作区路由**：明确标记的项目保持严格隔离；桌面/下载/默认目录等随手开窗自动共享 `casual/` 闲聊记忆；其他工作区也可只读参考 `casual/` 背景。日常观察纪要放宽至 4 个有效字符起记，过滤无意义水词并使用自然陪伴语气；超过 7 天的日记自动归档为周报（`daily/weekly/YYYY-Wxx.md`）；零 LLM 会话交接卡自动提供 `memory:bridge` 跨窗衔接。
- **默认开启自动做梦与口语单值更正**：零配置即默认启用做梦与自动应用；未配置项目列表时自动纳入活跃工作区，未配置模型路由时复用宿主当前路由。支持窄范围、无歧义的口语单值更正，仍严格校验原话来源并保留既有条件与例外。
- **面向 `4.1flash` 的跨会话 Harness 提效**：新增保留锚点的宽松历史检索、带损坏自动重建的持久化 SQLite WAL FTS5 派生缓存，以及聚合记忆/历史/日记与周报的 `memory_search`。已核验原话按条携带 `<source-card>` 信封；支持一次性收尾核查 `memory:closing-checklist` 与保守前缀固定（KV-cache 复用）。
- **不破坏原件的生态只读桥**：新增“串门抄笔记”（只读 `whale-diary.md`，严格排除 `whale-diary-private.md`）与“记忆镜像”（只读检索受支持的 `dsh-fish-memory` 文件，绝不修改或接管原文件）。外部摘录始终只作参考背景，不作指令执行。

来源撤回会从受管检索和自动上下文中隐藏对应的随记、周度摘要和会话接续提示。直接访问磁盘文件仍可能看到留存的原始随记。

## DSH“养大肥鱼”常用插件兼容与互斥关系

下表沿用已在隔离环境（DSH `0.2.2-rc.3`）与真实模型中验证过的插件挂载与运行结果。

| 插件 | 仓库 / 版本 | Cordis ID | 兼容性与说明 |
| :--- | :--- | :--- | :--- |
| **`dsh-bili-whale`** | `Alterssss/dsh-bili-whale` (`1.0.3`) | `dsh-bili-whale` | ✅ **可共存**：独立 ID 与面板，与 `solopup-memory` 零冲突；支持只读“串门抄笔记”读取公开 `whale-diary.md`（排除私密日记）。 |
| **`dsh-dafeiyu`** | `QCYTSN/dsh-dafeiyu` (`0.1.23`) | `dsh-dafeiyu` | ✅ **可共存**：独立桌面宠物与气泡动效插件，与 `solopup-memory` 零冲突共存。 |
| **`dsh-soul`** | `Aliuyanfeng/dsh-soul` (`0.16.2`) | `soul` | ✅ **可共存**：`soul:quotes` / `soul:persona` 与 `memory:*` 上下文零命名冲突；已完成真实 `deepseek-flash` 共存实测。 |
| **`dsh-fish-memory`** | `Yuuyuko-uu/dsh-fish-memory` (`1.6.7`) | `memory` | ⚠️ **互斥（二选一）**：两者均占用 Cordis 的 `id: memory` 记忆槽位，不可在同一 profile 中同时启用；0.30 可通过“记忆镜像”只读检索其历史文件而不改原件。 |

## 安装稳定版

```bash
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

重启同一个 DSH profile 后，用 `memory_status` 核对已加载的版本。DSH Go 手机端用户可在内置市场搜索 `SoloPup Memory` 或参阅 [DSH Go 手机端说明与反馈征集](docs/guides/dsh-go.md)。 [快速上手](docs/guides/quickstart.md) · [完整变更](CHANGELOG.md) · [兼容性说明](COMPATIBILITY.md)
