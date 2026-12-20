---
title: "常见问题"
lang: zh-CN
locale: zh_CN
alternate_zh: /faq.html
alternate_en: /faq.en.html
---

[English](faq.en.md)

# 常见问题

**支持 Codex 或 Claude Code 吗？** 不支持。这是面向 DeepSeek Harness 的插件。

**免费吗？** MIT 开源，不收插件许可费。DSH 配置的模型服务可能计费。

**完全离线吗？** 本地存储不等于自动整理和模型辅助复核全程离线。

**为什么说记住了却找不到？** 先核对实际写入结果，再检查项目归属、召回表达和当前会话上下文。待审或拒绝不等于成功。

**现在是稳定版吗？** 是。当前稳定版见 [npm latest](https://registry.npmjs.org/-/package/solopup-memory/dist-tags)。[快速上手](guides/quickstart.md)提供安装步骤、发行说明和桌面验收；[DSH Go 指南](guides/dsh-go.md)单独说明 Android 模拟器验证范围和真机招测。完整原生 Super Agent 链路仍属实验。

**会记住所有聊天吗？** 不会。候选须经检查，自动整理通常每四轮尝试。明确要求记住的持久信息应走当轮正式工具，仍要检查模型是否实际照做。

**只备份 Markdown 可以吗？** 不完整。来源、历史与控制库也要备份。

**撤回会影响哪些地方？** 检索和新会话上下文会隐藏已撤回来源对应的正式记忆、随记、周度摘要和接续提示。发生过撤回的安装也会隐藏无法核对来源的旧随记和接续提示。磁盘上的原始随记、聊天、远端历史和备份有各自的保留策略，直接打开文件仍可能看到留存原文。

[开始试用](guides/quickstart.md) · [反馈](feedback.md)
