---
title: "完整备份"
lang: zh-CN
locale: zh_CN
alternate_zh: /guides/backup.html
alternate_en: /guides/backup.en.html
---

[English](backup.en.md)

# 完整备份

仅复制 Markdown 不足以完整备份：来源、候选、历史账本和独立控制库也属于系统状态。

先关闭所有使用该库的宿主与写入器。按 README 的 backup.mjs create 和 verify 生成并验证新快照。恢复先预览，再核对目标、review 与哈希；不要删除控制文件绕过屏障。

[当前能力与限制](limits.md)
