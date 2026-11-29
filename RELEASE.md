# SoloPup Memory 0.29.0-beta.2

0.29.0-beta.2 同步了 GitHub 与 npm 的中英文 README、养鱼指南和发行说明。0.29 预览系列保持 **0 第三方 npm 运行时依赖**，面向编程工作区与 DSH「养大肥鱼」伴侣会话，提供以下新增能力。

- **低权威零 LLM 日常观察纪要（`daily-notes.mjs`）**：自动记录主人日常对话中的轻量事实到项目 `daily/YYYY-MM-DD.md`（默认保留 7 天、独立 `memory:daily` 上下文注入），并附带 `[今天 YYYY-MM-DD]` / `[昨天 YYYY-MM-DD]` / `[N天前 YYYY-MM-DD]` 相对时间标签；严格区分低权威观察与正式长期记忆（`MEMORY.md`）。
- **中文口语召回与时间新鲜度增强（`query-normalize.mjs`、`sqlite-index.mjs`）**：引入 Node 原生 `Intl.Segmenter('zh', { granularity: 'word' })` 词级切分、中英双语概念同义词桥接、`tags` 索引，以及 30 天半衰期温和新鲜度加权，提升口语换说法回忆率并保持亚毫秒检索速度。
- **生态事件隔离与防污染**：自动纪要捕获严格过滤非主人来源（`cron`、`schedule`、`notice`、`system`、`plugin`、`solopup-*`、外部 `principal` 及合成唤醒提示），防止定时任务或伴侣插件通知污染主人记忆。

## DSH“养大肥鱼”常用插件兼容与互斥关系

下表沿用上一预览版在隔离环境（DSH `0.2.2-rc.3`）中的插件挂载与运行结果。

| 插件 | 仓库 / 版本 | Cordis ID | 兼容性与说明 |
| :--- | :--- | :--- | :--- |
| **`dsh-bili-whale`** | `Alterssss/dsh-bili-whale` (`1.0.3`) | `dsh-bili-whale` | ✅ **可共存**：独立 ID 与面板，与 `solopup-memory` 零冲突；已通过隔离环境安装与 `--dump-config` 启动验证（因需真实 B 站 Cookie，未触发线上接口）。 |
| **`dsh-dafeiyu`** | `QCYTSN/dsh-dafeiyu` (`0.1.23`) | `dsh-dafeiyu` | ✅ **可共存**：独立桌面宠物与气泡动效插件，已通过隔离环境安装与 `--dump-config` 零冲突启动验证。 |
| **`dsh-soul`** | `Aliuyanfeng/dsh-soul` (`0.16.2`) | `soul` | ✅ **可共存**：`soul:quotes` / `soul:persona` 与 `memory:*` 上下文零命名冲突；已完成与上一预览版的真实模型（`deepseek-flash`）共存全流程实测。 |
| **`dsh-fish-memory`** | `Yuuyuko-uu/dsh-fish-memory` (`1.6.7`) | `memory` | ⚠️ **互斥（二选一）**：两者均占用 Cordis 的 `id: memory` 记忆槽位，不可在同一 profile 中同时启用；切换前请先移除另一个。 |

## 安装预览

```bash
dsh plugin --profile desktop add solopup-memory@beta --ignore-scripts
```

> 2026-11-29 标签更新：npm `latest` 与 `beta` 均指向 `0.29.0-beta.2`。它仍是预览版；需要稳定版请固定 `solopup-memory@0.27.0`。 [完整变更](CHANGELOG.md) · [兼容性说明](COMPATIBILITY.md)
