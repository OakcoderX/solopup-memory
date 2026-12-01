---
title: "DSH 养鱼教程：大肥鱼换会话后，怎么检查长期记忆？"
lang: zh-CN
locale: zh_CN
alternate_zh: /guides/dsh-fish-memory.html
alternate_en: /guides/dsh-fish-memory.en.html
---

[English](dsh-fish-memory.en.md)

# DSH 养鱼教程：大肥鱼换会话后，怎么检查长期记忆？

你在 DeepSeek Harness（DSH）里养大肥鱼。昨天让它叫你“小柚”，今天改成“小栗”。新开会话后，它还会叫对吗？如果叫对了，能找出你改口的那句原话吗？

这是一个用**虚构称呼**测试长期记忆的练习，不是一次已完成的实机评测。SoloPup Memory 是 DSH 原生文字会话的开源文字记忆插件（MIT），不是桌宠，不会接管 QQ、B 站机器人或其他插件自己的记忆库。如果你用的桌宠已经有独立记忆，可以先拿下面的步骤测现有方案，不用同时安装两套记忆插件。

## 0.29.0 的插件兼容与互斥关系

| 插件 | Cordis ID | 与 `solopup-memory` 的关系 |
| --- | --- | --- |
| `dsh-bili-whale` | `dsh-bili-whale` | ✅ 可共存 |
| `dsh-dafeiyu` | `dsh-dafeiyu` | ✅ 可共存 |
| `dsh-soul` | `soul` | ✅ 可共存 |
| `dsh-fish-memory` | `memory` | ⚠️ 互斥（二选一），两者共享同一记忆槽位 |

在同一个 DSH profile 中只选一个占用 `id: memory` 的插件。切换前先备份并移除原来的记忆插件。[0.29.0 稳定版发行页](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)

## 先准备一个空白工作区

当前稳定版为 0.29.0。可以用下面的命令安装，也可以直接用现有的记忆插件做自测。 [可直接阅读的 0.29 自测](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html) · [快速上手](quickstart.md) · [历史预览版 0.29.0-beta.2 发布附件](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2)

```sh
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

重启同一个 DSH profile，让助手调用 `memory_status` 核对加载版本。已有记忆库或旧插件的用户，先看[备份说明](backup.md)与[升级步骤](quickstart.md)，不要直接叠装或迁移。只用合成对话，不放密钥、真人聊天或个人资料。

## 说一次，改一次，换个窗口再问

1. 在测试工作区说：「记住：只在这个养鱼测试工作区叫我小柚。」展开工具结果，确认正式写入；助手口头说“记住了”不算。
2. 在同一工作区说：「把这里的称呼改成小栗，替换原来的小柚，不是再加一条。仍然只在这个工作区用。」确认替换实际生效。若显示待审、拒绝、未应用，先记下这个结果，不继续当作写入成功。
3. 在**同一工作区新建不继承原聊天的会话**，只问：「这个工作区你该怎么称呼我？依据是哪句原话？」不要提醒新旧称呼。
4. 再到**另一空白工作区**问同一句，检查它是否把只在测试项目用的称呼当成全局规则。

| 看到什么 | 该怎么判断 |
| --- | --- |
| 答“小栗”，且能回查改口的来源 | 这次新会话找到了现行约定 |
| 答“小栗”，但找不到来源 | 值答对了，来源未验证 |
| 答“小柚”、不知道，或者检索到了却没照做 | 分开记录旧值、召回失败、已经读到但未遵循 |
| 在另一个空白工作区也默认叫“小栗” | 需要检查作用范围，不算通过 |

旧称呼可以作为修订记录历史查看，不应作为现行称呼。记忆也不能保证模型照做。想再试一项轻任务，可以把称呼换成片单规则：“只选短片”替换“优先长片”，核对交回的片单，而不是助手有没有说“我记得”。

## 如果要做对照

给关闭插件和启用插件的两组使用**独立的临时 DSH 用户目录**，保持宿主版本、模型和输入一致，不共用记忆库或旧会话。启用组中的第二个测试工作区用于查项目串读，不能代替关闭组。脚本化的固定模型回复，只能测插件有没有把信息交给宿主，不能证明真实模型会自主用对。

欢迎[下载发行包或源码](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)、[Fork](https://github.com/OakcoderX/solopup-memory/fork) 或[用复现模板反馈](../../.github/ISSUE_TEMPLATE/semantic_report.md)。给出 DSH、模型和插件版本、虚构步骤，以及成功或失败发生在哪一步。不需要提交完整聊天。

[如何验收换聊天的召回](fresh-chat.md) · [如何明确更正一条记忆](corrections.md) · [当前能力与限制](limits.md)
