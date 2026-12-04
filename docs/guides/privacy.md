---
title: "隐私与费用"
lang: zh-CN
locale: zh_CN
alternate_zh: /guides/privacy.html
alternate_en: /guides/privacy.en.html
---

[English](privacy.en.md)

# 隐私与费用

本地保存不等于整个工作过程完全离线。自动整理和审查会涉及所配置的模型调用。

不要保存密码、验证码或第三方隐私。检查 DSH 的模型服务与计费设置。插件是 MIT 开源；模型服务、网络和宿主的费用另计。来源撤回不承诺清除原始对话、远端服务或外部备份。

[当前能力与限制](limits.md)


历史 beta.3 隐私说明：已识别的个人资料默认不自动注入，也不参与无关的旧记忆整理；普通搜索隐藏，需要相关资料时明确用 `memory_search` 的 `includePrivate: true`。识别规则不完整，文件工具仍可读明文；按需读取仍会进入当前日志及模型请求。既有会话、导出、缓存、备份和已发送数据未擦除，原始索引也没有迁移成指针库。
