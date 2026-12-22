---
title: "快速上手"
lang: zh-CN
locale: zh_CN
alternate_zh: /guides/quickstart.html
alternate_en: /guides/quickstart.en.html
---

[English](quickstart.en.md)

# 快速上手

**当前稳定版为 0.32.0。** npm 默认安装使用 [`latest` 渠道](https://registry.npmjs.org/-/package/solopup-memory/dist-tags)。 [DSH Go 手机端说明与反馈](dsh-go.md) · [三分钟养鱼自测](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html)

先在实际运行插件的 DSH 宿主上用 `dsh --version` 核对版本。DSH Go 远程模式看远程宿主；本地引擎模式看内置引擎，不看手机 App 版本。稳定版 0.32.0 [声明的范围](https://registry.npmjs.org/solopup-memory/0.32.0)为 DSH `>=0.2.1-rc.0 <0.3.0`、`0.3.0-rc.1` 或 `0.3.0-rc.2`。插件需要 Node.js 24.9 或更高版本；若宿主要求更高，以宿主要求为准。桌面验收在 macOS 完成。

**DSH `0.3.0-rc.4`：** 官方宿主[版本判定器](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/boot/app-boot/src/plugin-compatibility.ts#L45-L65)启用预发行版本匹配（`includePrerelease: true`）；0.32.0 的实际声明通过 rc.3、rc.4 判定，但不通过最终版 0.3.0。2026-12-23 使用未经修改的 npm 发布包，在隔离 Linux Web profile 上完成官方 rc.4 离线安装、启动、重启，14 个记忆工具均注册，记忆历史与来源控制就绪。该结果不证明真实模型交付、实际读写或手机真机链路。若安装器拒绝，请勿绕过检查。按实际 profile 安装，下例用 `desktop`。

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

新版发布当天，使用 pnpm 11 的 DSH 安装器可能暂时从浮动标签解析到较早版本。上面的命令固定了 0.32.0。离线安装可下载 `solopup-memory-0.32.0.tgz` 和 `SHA256SUMS`。 [下载发布包和校验文件](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [pnpm 的新包观察期](https://pnpm.io/blog/releases/11.0#security--build-defaults)

```sh
shasum -a 256 -c SHA256SUMS &&
  dsh plugin --profile desktop add "$PWD/solopup-memory-0.32.0.tgz" --offline --ignore-scripts
```

在对应 profile 的已安装插件列表核对版本；重启后运行 `memory_status`，检查工具是否可调用、记忆库是否可用。新会话说「记住：本项目使用两空格缩进」，等记忆写入后，再开新会话询问此约定。

在 DSH 里养大肥鱼？用[换会话与改口自测](dsh-fish-memory.md)检查新称呼、原话来源和项目边界。

从旧版本升级时，先退出所有使用该记忆库的 DSH 和写入进程，再[完成备份](backup.md)并另备份完整 `memory.dream` 目录；0.27 的 v5 做梦队列不能由 0.26 打开，回退时须遵循[离线停放流程](../dream-rollback.md)。然后运行 `dsh plugin --profile desktop remove solopup-memory`，再运行上面的安装命令。此前的 0.25 → 0.26 → 0.25 隔离回退测试验证了同一份已有记忆在该过程中保留，并在每次启动时重新读到。Web 用户把 `desktop` 换成实际 profile。

[0.32.0 桌面验收回执](https://github.com/OakcoderX/solopup-memory/releases/download/v0.32.0/desktop-acceptance.json) · [0.27.0 历史桌面验收](https://github.com/OakcoderX/solopup-memory/releases/download/v0.27.0/desktop-acceptance.json) · [0.26.0 旧库验收](../runs/2026-11-24-stable-desktop.md)

0.30.0 默认开启闲置复核。未指定项目时会纳入活跃工作区，未配置模型时会复用宿主模型。可在设置里关闭；普通 DSH 可独立运行复核，Super Agent 仍属实验。

## 自动应用更正

0.30.0 默认开启做梦与受限自动应用。升级前请先备份。仅窄范围、无歧义的单值更正可自动应用，复杂变更留待复核。[做梦设置](../dream-review.md) · [0.27 跨版本回退](../dream-rollback.md) · [beta.2 真机对照及范围](../runs/2026-11-25-dream-auto.md)
