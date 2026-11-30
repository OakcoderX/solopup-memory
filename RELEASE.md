# SoloPup Memory 0.29.0

0.29.0 是 SoloPup Memory 的正式稳定版，通过 npm 的 `latest` 渠道发行。它汇集 0.28 与 0.29 的改进，面向编程工作区和 DSH「养大肥鱼」会话，保持 **0 第三方 npm 依赖**。

## 0.28 的改进

- 混合检索使用 Node 原生 SQLite FTS5，结合 n-gram 余弦重排、中英查询归一化和考虑否定条件的单跳实体扩展。
- 任务简报优先呈现常驻约定，交付复核识别更多 Shell 文件写入。新增会话级工作记忆，通过 `memory_working_state` 按版本保留最新状态，供交付复核读取。

## 0.29 的改进

- 自动将用户日常对话中的轻量事实记录到项目 `daily/YYYY-MM-DD.md`，默认保留 7 天，无需调用模型。低权威纪要通过 `memory:daily` 提供，并标注今天、昨天或距今几天。
- 中文口语召回使用原生 `Intl.Segmenter` 分词，结合中英概念同义词、语义标签和 30 天半衰期的新鲜度加权。
- 日常纪要过滤定时任务、系统和插件通知、外部身份事件及合成唤醒提示。

## DSH“养大肥鱼”常用插件兼容与互斥关系

下表沿用上一预览版在隔离环境（DSH `0.2.2-rc.3`）中的插件挂载与运行结果。

| 插件 | 仓库 / 版本 | Cordis ID | 兼容性与说明 |
| :--- | :--- | :--- | :--- |
| **`dsh-bili-whale`** | `Alterssss/dsh-bili-whale` (`1.0.3`) | `dsh-bili-whale` | ✅ **可共存**：独立 ID 与面板，与 `solopup-memory` 零冲突；已通过隔离环境安装与 `--dump-config` 启动验证（因需真实 B 站 Cookie，未触发线上接口）。 |
| **`dsh-dafeiyu`** | `QCYTSN/dsh-dafeiyu` (`0.1.23`) | `dsh-dafeiyu` | ✅ **可共存**：独立桌面宠物与气泡动效插件，已通过隔离环境安装与 `--dump-config` 零冲突启动验证。 |
| **`dsh-soul`** | `Aliuyanfeng/dsh-soul` (`0.16.2`) | `soul` | ✅ **可共存**：`soul:quotes` / `soul:persona` 与 `memory:*` 上下文零命名冲突；已完成与上一预览版的真实模型（`deepseek-flash`）共存全流程实测。 |
| **`dsh-fish-memory`** | `Yuuyuko-uu/dsh-fish-memory` (`1.6.7`) | `memory` | ⚠️ **互斥（二选一）**：两者均占用 Cordis 的 `id: memory` 记忆槽位，不可在同一 profile 中同时启用；切换前请先移除另一个。 |

## 安装稳定版

```bash
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

重启同一个 DSH profile 后，用 `memory_status` 核对已加载的版本。 [快速上手](docs/guides/quickstart.md) · [完整变更](CHANGELOG.md) · [兼容性说明](COMPATIBILITY.md)
