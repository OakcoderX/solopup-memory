---
title: "快速上手"
lang: zh-CN
locale: zh_CN
alternate_zh: /guides/quickstart.html
alternate_en: /guides/quickstart.en.html
---

[English](quickstart.en.md)

# 快速上手

**稳定版安装请使用 0.29.0。0.30.0 候选版正在验收。** npm 默认安装使用 [`latest` 渠道](https://registry.npmjs.org/-/package/solopup-memory/dist-tags)。 [DSH Go 手机端说明与反馈](dsh-go.md) · [三分钟养鱼自测](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html)

先确认正在使用 DeepSeek Harness（DSH），Node >=24.9，DSH >=0.2.1-rc.0 且 <0.3.0。当前本地验证环境为 macOS。

```sh
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

新版发布当天，使用 pnpm 11 的 DSH 安装器可能暂时从浮动标签解析到较早版本。指定 `solopup-memory@0.29.0` 可固定版本。离线安装可下载 `solopup-memory-0.29.0.tgz` 和 `SHA256SUMS`。 [下载发布包和校验文件](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [pnpm 的新包观察期](https://pnpm.io/blog/releases/11.0#security--build-defaults)

```sh
shasum -a 256 -c SHA256SUMS &&
  dsh plugin --profile desktop add "$PWD/solopup-memory-0.29.0.tgz" --offline --ignore-scripts
```

重启对应 profile，运行 `memory_status`，核对已加载的版本。新会话说「记住：本项目使用两空格缩进」，等记忆写入后，再开新会话询问此约定。

在 DSH 里养大肥鱼？用[换会话与改口自测](dsh-fish-memory.md)检查新称呼、原话来源和项目边界。

从旧版本升级时，先退出所有使用该记忆库的 DSH 和写入进程，再[完成备份](backup.md)并另备份完整 `memory.dream` 目录；0.27 的 v5 做梦队列不能由 0.26 打开，回退时须遵循[离线停放流程](../dream-rollback.md)。然后运行 `dsh plugin --profile desktop remove solopup-memory`，再运行上面的安装命令。此前的 0.25 → 0.26 → 0.25 隔离回退测试验证了同一份已有记忆在该过程中保留，并在每次启动时重新读到。Web 用户把 `desktop` 换成实际 profile。

[0.29.0 桌面验收回执](https://github.com/OakcoderX/solopup-memory/releases/download/v0.29.0/desktop-acceptance.json) · [0.27.0 历史桌面验收](https://github.com/OakcoderX/solopup-memory/releases/download/v0.27.0/desktop-acceptance.json) · [0.26.0 旧库验收](../runs/2026-11-24-stable-desktop.md)

闲置复核默认关闭。开启后选择项目和模型，让 DSH 保持运行，再到该项目会话查看报告。采用建议前请核查来源。普通 DSH 可独立运行复核，Super Agent 仍属实验。

## 自动应用更正

做梦和自动应用均需主动开启。先备份，再按指南为选定项目开启 `autoApply`。仅严格格式的交付语言、交付格式和交付模板版本单值更正可自动应用，其他情况留待复核。[做梦设置](../dream-review.md) · [0.27 跨版本回退](../dream-rollback.md) · [beta.2 真机对照及范围](../runs/2026-11-25-dream-auto.md)
