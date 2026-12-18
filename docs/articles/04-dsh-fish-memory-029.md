---
title: "DSH 养大肥鱼记忆教程：SoloPup Memory 0.29 三分钟自测"
description: "用虚构片单验证换会话还按哪条规则，了解七天小记、后台事件过滤和 dsh-fish-memory 互斥。适用于 DSH 原生文字聊天。"
lang: zh-CN
locale: zh_CN
alternate_zh: /articles/04-dsh-fish-memory-029.html
alternate_en: /articles/04-dsh-fish-memory-029.en.html
---

[English](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.en.html) · [养鱼与下载首页](https://oakcoderx.github.io/solopup-memory/)

# 养大肥鱼：它的日常，和你交代的事，分开记

**历史复现版：0.29.0。** [GitHub 发行包与校验](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [npm 精确版本](https://www.npmjs.com/package/solopup-memory/v/0.29.0)。复现本文请固定这个版本。

**新安装请用稳定版 0.32.0。** [快速上手](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/quickstart.md) · [npm 0.32.0](https://www.npmjs.com/package/solopup-memory/v/0.32.0) · [GitHub Release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0)。 · [0.32 新版解读与手机招测](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html)

你可以让鱼自己逛 B 站，但它转一圈回来，不该把后台通知当成你今天交代的事。你随口说「今天在挑片」，和你明确说「这个项目以后只挑十分钟以内的片」，也不是同一回事。

SoloPup Memory 0.29 把两类信息分开：工作区小记标着今天、昨天或几天前，默认不把超过七个本地日历日的小记带入近期上下文；再次记录符合条件的小记时才尝试清理该工作区的旧文件，不保证闲置时到点删除。正式长期约定保留来源和更正历史。小记不是新指令。它会跳过已识别的定时、系统、伴侣插件及外部身份事件；这不等于通用的隐私过滤或跨机器人记忆同步。中文换种说法时，0.29 加入了词级切分、概念别名和温和的新旧排序；这不是模型更聪明了，也不保证每句都召回。

## 不装也能先测：昨天的规则，还是今天的？

1. 建一个不含私料的空白工作区。约定「给这个项目挑片，长片优先」，再明确改成「只收十分钟以内，替换上一条」。
2. 同一工作区另开不继承旧聊天的会话，给三部虚构短片：6、10、24 分钟；请它把候选写进片单，别在问题里重说规则。
3. 看文件里是不是只留下 6 和 10，再问改口的原话；换一个空白工作区，不应把这个规则当默认。想核日常小记，可另记一条无关紧要的主人观察，用已有宿主回执核是否进入日常层；如能安全提供一个虚构的定时事件，再核它没写进主人小记。记不到或无法观察，就把那一步标为未通过或未知。

这是复现方法，不是新成绩。[完整养鱼自测](https://oakcoderx.github.io/solopup-memory/guides/dsh-fish-memory.html) · [报告虚构样例与版本](https://github.com/OakcoderX/solopup-memory/issues/new/choose)。

## 我的鱼已经装了插件，还能试吗？

[0.29.0 桌面验收回执](https://github.com/OakcoderX/solopup-memory/releases/download/v0.29.0/desktop-acceptance.json)记录了 macOS、DSH 0.2.2-rc.3 上的分项测试：`dsh-bili-whale` 和 `dsh-dafeiyu` 通过启动配置检查，未做 B 站在线操作；`dsh-soul` 另有使用 DeepSeek Flash 的真实会话测试。Super Agent 未在本版重新验收。`dsh-fish-memory` 和 SoloPup 共用同一个 `memory` 槽，同一份 DSH 配置只启用一个，切换前先备份。QQ、桌宠和 B 站原有记忆不接管、不导入。

以下命令仅用于复现 0.29.0 的历史测试：

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0 --ignore-scripts
```

这是给想主动测试的人。可以先看[发布附件](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)、[CI](https://github.com/OakcoderX/solopup-memory/actions/runs/46390107360)和[工程全景](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.html)。欢迎 [Fork](https://github.com/OakcoderX/solopup-memory/fork)，只带虚构数据、DSH / 模型 / 插件版本和实际结果来贡献。
