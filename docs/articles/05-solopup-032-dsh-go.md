---
title: "SoloPup Memory 0.32：让 DSH 和大肥鱼记住最后一次改口"
description: "0.32 正式版：可追溯原话的项目约定、独立例外和交付复核。区分 DSH Go Android 模拟器、真机招测和 DeepSeek Flash 1214 桌面验收。"
lang: zh-CN
locale: zh_CN
alternate_zh: /articles/05-solopup-032-dsh-go.html
alternate_en: /articles/05-solopup-032-dsh-go.en.html
---

[English](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.en.html) · [首页](https://oakcoderx.github.io/solopup-memory/)

# 养大肥鱼，试试换个会话，它还认不认得你的最后一句话

你让鱼帮忙攒片单，先说「长片优先」，后来改成「只收十分钟以内的」。唯独之前答应保留的那部片，还是照旧。开个新会话，只说「接着挑吧」，它能找到后来那句，也不把那个例外丢了吗？

SoloPup Memory 0.32.0 是 DeepSeek Harness (DSH) 的开源文字记忆插件。这次重点不是让鱼记更多，而是让它**找对当前工作区、弄清哪句话还算数，再检查有没有写进交付物**。

## 0.32 改了什么

- **按项目找现行约定和独立例外。** 可以追溯到原始用户消息；修订时会提供匹配的现行记录 ID，交付复核保留有证据、仍适用的值。
- **撤回过的内容不该换个入口又回来。** 受管搜索与会话接续隐藏相关原话；隔离压缩测试也检查撤回内容不会重现。这不等于删除磁盘上的原始记录。
- **刷新上下文后，在已验证的宿主里保留一份有效记忆。** 支持 DSH 0.3.0-rc.1 与 rc.2。DSH Go 用户可在「全部功能」主动打开支持面板，外链仍由宿主确认。

## 用手机怎么试

使用 DSH Go 连接电脑或服务器时，把插件装到连接的 **DSH 主机**，不是手机。Android 本机引擎另有从文件导入路线。请在隔离环境里做测试，不要为了试用覆盖日常记忆，也不要与另一个占用 `memory` 槽位的插件同时启用。

取空白项目，把代号「纸鲸」改成「蓝纸鲸」，等工具确认写入。新开会话，看它能否给出新值和原话；再换另一个空白项目，看约定是否串过去。写入、召回、出处和隔离是不同成绩，没走到的步骤填「未测」。欢迎在 [#12](https://github.com/OakcoderX/solopup-memory/issues/12) 回报，不用贴真实聊天。

## 哪些已经测过

[桌面验收](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0.json)：macOS 原生 DSH 0.2.2-rc.5 搭配 **DeepSeek Flash 1214**，57 次真实模型调用，覆盖升级与回退回读、现行规则和例外、撤回与范围、正反交付。另有刷新和压缩回执。**不是手机端 57 次实测，也不是答对 57 题。**

[同模型文件交付对照](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0-parity.json)：两组都用 Flash 1214、DSH 0.2.2-rc.5 和相同的 12 道虚构任务，0.32.0 的实际文件通过 **12/12**，内部版 0.31.0-dev.3 为 **7/12**。5 题从失败变通过，无退步；非预期写入从 3 次降到 0。两组均关闭做梦和自动捕获。这是本测试集的插件改进，不是换模型的收益、手机实测，也不是和公开版 0.30.0 的对比。

[DSH Go 实测说明](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/dsh-go.md)：1.9.2 / 本机引擎 0.3.0-rc.1 / Android 13 ARM64 **模拟器**已复核同一发行包的导入、工具加载和冷启动。真机、后台行为、手机端真实模型交付仍待验证。插件不接管伙伴小屋，也不跨主机同步。

现在优先招测 [DSH Go 2.2.0](https://github.com/ccch1mneyyy/dsh-Go/releases/tag/v2.2.0) 的 Android 真机。[该标签的 Android 构建配置](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.2.0/runtime/build-runtime.sh#L41-L46) 默认使用 DSH `0.3.0-rc.2` 和 Node.js `24.22.3`，符合插件声明的要求；这只是源码核对，不是 APK、Android 真机或 iPhone 本机的实测。远程连接请另记实际的 DSH 宿主版本。欢迎用虚构项目在 [#12 招测帖](https://github.com/OakcoderX/solopup-memory/issues/12) 回报。

[npm 0.32.0](https://www.npmjs.com/package/solopup-memory/v/0.32.0) · [GitHub 发行与校验](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [DSH Go 安装与招测](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/dsh-go.md)
