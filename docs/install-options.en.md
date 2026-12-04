---
title: "Installation choices"
lang: en
locale: en_US
alternate_zh: /install-options.html
alternate_en: /install-options.en.html
---

> This checkout documents the 0.30.0 release candidate (not yet published). The 0.29.0 installation links and acceptance records below refer to the previous published release. In 0.30.0, Dream Review and restricted automatic application are enabled by default.

[简体中文](install-options.md)

# Installation choices

## Stable

Start with the [Quick start](guides/quickstart.en.md). The default installation uses npm’s [latest tag](https://registry.npmjs.org/-/package/solopup-memory/dist-tags), currently stable `0.29.0`. Pin it for reproducibility or if the installer resolves an older version:

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0 --ignore-scripts
```

For offline installation, download the archive and `SHA256SUMS` from the [0.29.0 release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) and follow the quick-start verification steps.

## Pinned preview

Use [0.29.0-beta.2](https://www.npmjs.com/package/solopup-memory/v/0.29.0-beta.2) for preview-specific reproduction. [Archive and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2).

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0-beta.2 --ignore-scripts
```

## DSH Discover

Enable experimental custom markets, then add the [project-maintained index](https://raw.githubusercontent.com/OakcoderX/solopup-memory/main/market/index.json) under **Discover → Add index source**. It is not an official endorsement. The index lists stable and preview; choose under **Versions**. Third-party indexes update independently of npm tags.

Restart the same profile and verify with `memory_status`. Back up before upgrades or migration from `dsh-memory`. Do not enable `dsh-fish-memory` and SoloPup in the same profile: they share a memory slot.

[Compatibility](../COMPATIBILITY.md) · [Idle review](dream-review.en.md) · [Historical evaluation](runs/2026-11-13-dream-review-beta1.md)
