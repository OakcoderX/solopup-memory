---
title: "安装方式"
lang: zh-CN
locale: zh_CN
alternate_zh: /install-options.html
alternate_en: /install-options.en.html
---

> 本源码对应尚未发布的 0.30.0 候选版。下方 0.29.0 安装链接与验收记录属于上一已发布版本。0.30.0 默认开启 Dream 复核及受限自动应用。

[English](install-options.en.md)

# 安装方式

## 稳定版

桌面用户先读[快速上手](guides/quickstart.md)。默认安装使用 npm 的 [`latest` 渠道](https://registry.npmjs.org/-/package/solopup-memory/dist-tags)，目前是稳定版 `0.29.0`。如果需要复现评测，或安装器在发版当天解析到旧包，请用下面的固定版本命令。

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0 --ignore-scripts
```

离线安装请从 [0.29.0 GitHub Release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) 下载发布包和 `SHA256SUMS`，按快速上手校验后再装。

## 固定预览版

仅在复现预览版问题时使用 `0.29.0-beta.2`。 [发行附件](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2) · [npm 固定版本](https://www.npmjs.com/package/solopup-memory/v/0.29.0-beta.2).

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0-beta.2 --ignore-scripts
```

## DSH 发现页

启用实验性自定义市场后，可在「发现」→「添加索引源」加入[项目自建索引](https://raw.githubusercontent.com/OakcoderX/solopup-memory/main/market/index.json)。它不是 DSH 官方背书。这个索引已列出 `0.29.0` 和 `0.29.0-beta.2`；在插件卡片的「版本」列表核对并选择所需版本。第三方市场有各自的更新周期，不随 npm 标签自动更新。

重启同一 profile，用 `memory_status` 核对已加载版本。旧版升级或从旧名 `dsh-memory` 迁移前请按[快速上手](guides/quickstart.md)备份；不要在同一 profile 同时启用 `dsh-fish-memory` 和 SoloPup Memory，它们使用同一个记忆槽位。
