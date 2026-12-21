---
title: "SoloPup Memory 0.32 for DeepSeek Harness and DSH Go"
description: "Source-linked project rules, exceptions and delivery checks. Read the separate Android emulator and DeepSeek Flash 1214 desktop validation scopes."
lang: en
locale: en_US
alternate_zh: /articles/05-solopup-032-dsh-go.html
alternate_en: /articles/05-solopup-032-dsh-go.en.html
---

[中文版](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html) · [Home](https://oakcoderx.github.io/solopup-memory/en/)

# Can a fresh DSH chat follow your latest instruction?

Say you start a project with “prioritize feature films,” then change it to “only shortlist films under ten minutes.” One agreed exception still stands. Tomorrow you open a new chat and say “keep going.” Will it find your latest wording and preserve that exception?

SoloPup Memory 0.32.0 is an open-source text-memory plugin for DeepSeek Harness (DSH). This release focuses on **applying the current rule in the right workspace and checking the actual deliverable**, not simply storing more notes.

## What changed

- **Trace current agreements and independent exceptions.** Follow the original message, use the matching current record ID when revising a rule, and keep applicable values backed by evidence during delivery review.
- **Keep withdrawn text out of managed recall.** Search and session handover hide affected quotes, and isolated compaction tests check that withdrawn values do not resurface. This does not erase original files.
- **Keep one effective memory copy after context refresh on verified hosts.** Supports DSH 0.3.0-rc.1 and rc.2. In DSH Go, users can choose to open the support panel from the full feature list; the host confirms external links.

## Try it from DSH Go

In remote mode, install on the **connected DSH host**, not on the phone. Android's local engine has a separate archive-import path. Use an isolated profile; do not replace your everyday memory or run another plugin that occupies the same `memory` slot.

In a fictional project, change its codename from “Paper Whale” to “Blue Paper Whale” and wait for a confirmed write. Open a fresh chat and ask for the current name and its source. Then switch to another blank project and check that the rule does not follow you. Report write, recall, source attribution and isolation separately in [#12](https://github.com/OakcoderX/solopup-memory/issues/12); mark anything you did not reach as untested. No real chat logs needed.

## What was tested

[Desktop acceptance](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0.json): native macOS DSH 0.2.2-rc.5 with **DeepSeek Flash 1214**, using 57 live model calls. It covered upgrade and rollback readback, current rules and exceptions, withdrawal and workspace scope, and positive and negative delivery cases. Refresh and compaction are recorded separately. **Those calls were on desktop, not mobile, and are not a benchmark score.**

[Paired file-delivery test](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0-parity.json): with Flash 1214, DSH 0.2.2-rc.5 and the same 12 fictional tasks, 0.32.0 passed **12/12**, versus **7/12** on the internal 0.31.0-dev.3 build. Five tasks improved and none regressed; unexpected writes dropped from three to zero. Dream and automatic capture were disabled in both arms. This measures the plugin in this suite, not a model upgrade, a mobile test, or a comparison against public 0.30.0.

[DSH Go test scope](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/dsh-go.md): DSH Go 1.9.2, local engine 0.3.0-rc.1 and an Android 13 ARM64 **emulator** verified import, tool loading and cold start with the release archive. Physical devices, background behavior and mobile live-model delivery still need testing. The plugin does not take over companion memory or sync between hosts.

We are prioritizing physical Android testing on [DSH Go 2.2.0](https://github.com/ccch1mneyyy/dsh-Go/releases/tag/v2.2.0). Its [tagged Android build configuration](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.2.0/runtime/build-runtime.sh#L41-L46) defaults to DSH `0.3.0-rc.2` and Node.js `24.22.3`, within the plugin’s declared requirements. This is a source check, not a test of the APK, a physical Android device, or the local iPhone runtime. For remote mode, report the actual DSH host version separately. Share fictional-project results in [testing issue #12](https://github.com/OakcoderX/solopup-memory/issues/12).

[npm 0.32.0](https://www.npmjs.com/package/solopup-memory/v/0.32.0) · [Release and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [DSH Go install and test guide](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/dsh-go.md)
