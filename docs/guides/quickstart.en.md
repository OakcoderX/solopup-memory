---
title: "Quick start"
lang: en
locale: en_US
alternate_zh: /guides/quickstart.html
alternate_en: /guides/quickstart.en.html
---

> This checkout documents the 0.30.0 release candidate (not yet published). The 0.29.0 installation links and acceptance records below refer to the previous published release. In 0.30.0, Dream Review and restricted automatic application are enabled by default.

[简体中文](quickstart.md)

# Quick start

**Previous published stable release: 0.29.0.** The default installation follows [npm latest](https://registry.npmjs.org/-/package/solopup-memory/dist-tags). Use Node 24.9 or newer and DSH 0.2.1-rc.0 or newer, below 0.3.0. The documented local verification was on macOS.

```sh
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

On release day a pnpm 11 installer may initially resolve an older version. Pin `solopup-memory@0.29.0` or download the archive and `SHA256SUMS` from the [stable release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) and verify locally:

```sh
shasum -a 256 -c SHA256SUMS &&
  dsh plugin --profile desktop add "$PWD/solopup-memory-0.29.0.tgz" --offline --ignore-scripts
```

Restart the same profile and verify the loaded version with `memory_status`. Say “Remember: use two-space indentation in this project.” Confirm the write, then ask about it in a fresh chat. If you use DSH with a Dafeiyu companion, try the [companion checklist](dsh-fish-memory.en.md) for corrections, source lines and workspace isolation.

Before updating: exit all DSH hosts and writers using the store. [Back up the store](backup.en.md) and separately back up the full `memory.dream` directory. Follow the [offline rollback procedure](../dream-rollback.en.md) if returning to 0.26, which cannot open the v5 queue. Remove the old plug-in with `dsh plugin --profile desktop remove solopup-memory`, then install as above. For web use your actual profile in place of `desktop`. In a historical isolated 0.25 → 0.26 → 0.25 test, the same memory files were retained and read after each restart.

[0.29.0 desktop acceptance](https://github.com/OakcoderX/solopup-memory/releases/download/v0.29.0/desktop-acceptance.json) · [0.27.0 historical acceptance](https://github.com/OakcoderX/solopup-memory/releases/download/v0.27.0/desktop-acceptance.json) · [0.26.0 historical scope](../runs/2026-11-24-stable-desktop.md)

## Optional idle review and automatic corrections

Choose a project and configured model, leave DSH running, and ask that project’s session to open the latest report. Check its sources before adopting a correction. Ordinary DSH can run review without Super Agent; the latter is experimental.

In 0.30, Dream Review and restricted automatic application are enabled by default; each can be disabled in configuration. Back up before enabling `autoApply` for a selected project. Only supported single-value corrections in the required format are eligible; other suggestions stay in the report. [Setup](../dream-review.en.md) · [Rollback](../dream-rollback.en.md) · [Historical direct comparison](../runs/2026-11-25-dream-auto.md)
