# Installation choices / 安装方式

桌面用户优先打开[稳定版安装指南](guides/quickstart.md)。指南提供当前 0.27.0 发布包、校验文件和安装命令。 The guide links to the current stable archive and explains how to verify it before installation.

```sh
dsh plugin --profile desktop add solopup-memory@0.27.0 --ignore-scripts
```

npm [`latest` and `beta`](https://registry.npmjs.org/-/package/solopup-memory/dist-tags) now both point to `0.29.0-beta.2`. An unversioned install defaults to this preview. To stay on the stable release, pin `solopup-memory@0.27.0`. A DSH installer using pnpm 11 can still resolve an older version on release day. Verify and use the [0.27.0 GitHub release archive](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.27.0) for an exact installation. Pin an exact version when reproducing results.

**0.29.0-beta.2 预览 / opt-in preview:** [release archive](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2) · [npm exact version](https://www.npmjs.com/package/solopup-memory/v/0.29.0-beta.2). Use the pinned command to reproduce an issue. Pin `0.27.0` if you prefer stable. Do not enable `dsh-fish-memory` alongside SoloPup in the same profile.

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0-beta.2 --ignore-scripts
```

Custom plugin markets users can add `https://raw.githubusercontent.com/OakcoderX/solopup-memory/main/market/index.json` in Discover → Add index source after enabling the experimental feature. This is a self-hosted source, not an official endorsement.

在「发现」选择 SoloPup Memory 卡片，进入「版本」列表手动选 `0.29.0-beta.2`。只要列表中有与当前宿主兼容的稳定版，卡片的「安装」按钮仍会推荐稳定版；它不受 npm `latest` 的切换影响。

Open the SoloPup Memory card in Discover and explicitly pick `0.29.0-beta.2` under **Versions**. The card still recommends a compatible stable release when one is available, regardless of the npm `latest` tag.

重启同一 profile 并核对 memory_status。卸载保留数据；从旧名 dsh-memory 迁移时先完整备份、关闭宿主、移除旧包，避免两个插件同时启用。

[Quick start](guides/quickstart.md) · [Compatibility](../COMPATIBILITY.md) · [Optional idle review](dream-review.md) · [Test results and limits](runs/2026-11-13-dream-review-beta1.md)
