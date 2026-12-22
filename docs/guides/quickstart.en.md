---
title: "Quick start"
lang: en
locale: en_US
alternate_zh: /guides/quickstart.html
alternate_en: /guides/quickstart.en.html
---


[简体中文](quickstart.md)

# Quick start

**Current stable release: 0.32.0.** Run `dsh --version` on the host that will load the plugin. For DSH Go, check the remote host in remote mode or the bundled engine in local mode, not the phone app version. Version 0.32.0 [declares support](https://registry.npmjs.org/solopup-memory/0.32.0) for DSH `>=0.2.1-rc.0 <0.3.0`, `0.3.0-rc.1`, or `0.3.0-rc.2`. The plugin requires Node.js 24.9 or newer; follow any stricter Node.js requirement from your host. The desktop acceptance run was on macOS.

**DSH `0.3.0-rc.4`:** The official host [version evaluator](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/boot/app-boot/src/plugin-compatibility.ts#L45-L65) enables prerelease matching (`includePrerelease: true`); the actual 0.32.0 manifest passes rc.3 and rc.4 but rejects final 0.3.0. On 2026-12-23 the unmodified npm release archive passed offline installation, startup and restart on an isolated official rc.4 Linux Web profile. All 14 memory tools registered, with memory history and source control ready. This is not proof of live-model delivery, actual memory reads/writes or physical-phone connectivity. Do not bypass installer checks. Use your actual profile; the example below uses `desktop`.

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

On release day a pnpm 11 installer may initially resolve an older version. The command above pins 0.32.0. For offline installation, download the archive and `SHA256SUMS` from the [stable release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) and verify locally:

```sh
shasum -a 256 -c SHA256SUMS &&
  dsh plugin --profile desktop add "$PWD/solopup-memory-0.32.0.tgz" --offline --ignore-scripts
```

Check the installed version in the same profile's plugin list. Restart the host, then call `memory_status` to check tool and store readiness. Say “Remember: use two-space indentation in this project.” Confirm the write, then ask about it in a fresh chat. If you use DSH with a Dafeiyu companion, try the [companion checklist](dsh-fish-memory.en.md) for corrections, source lines and workspace isolation.

**Using DSH Go?** Follow the [0.32.0 DSH Go setup and three-minute test](https://oakcoderx.github.io/solopup-memory/guides/dsh-go.html#english). In remote mode, install the plugin on the DSH host your phone connects to, not on the phone. In local-engine mode, an Android 13 ARM64 emulator verified import, tool loading, and cold start with DSH Go 1.9.2 and engine 0.3.0-rc.1. Physical devices, background operation, and live-model delivery on Android still need testing. [Report your result](https://github.com/OakcoderX/solopup-memory/issues/12).

Before updating: exit all DSH hosts and writers using the store. [Back up the store](backup.en.md) and separately back up the full `memory.dream` directory. Follow the [offline rollback procedure](../dream-rollback.en.md) if returning to 0.26, which cannot open the v5 queue. Remove the old plug-in with `dsh plugin --profile desktop remove solopup-memory`, then install as above. For web use your actual profile in place of `desktop`. In a historical isolated 0.25 → 0.26 → 0.25 test, the same memory files were retained and read after each restart.

[0.32.0 desktop acceptance](https://github.com/OakcoderX/solopup-memory/releases/download/v0.32.0/desktop-acceptance.json) · [0.27.0 historical acceptance](https://github.com/OakcoderX/solopup-memory/releases/download/v0.27.0/desktop-acceptance.json) · [0.26.0 historical scope](../runs/2026-11-24-stable-desktop.md)

## Idle review and automatic corrections

Leave DSH running and open the latest report from that project’s session. By default, 0.30.0 includes active workspaces and uses the host model unless you choose a project or set a model explicitly. Check the sources in the report. Super Agent remains experimental.

Dream Review and restricted automatic application are enabled by default. Back up before upgrading. Only supported, unambiguous single-value corrections can apply automatically. Other suggestions stay in the report. [Setup](../dream-review.en.md) · [Rollback](../dream-rollback.en.md) · [Historical direct comparison](../runs/2026-11-25-dream-auto.md)
