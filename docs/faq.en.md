---
title: "Frequently asked questions"
lang: en
locale: en_US
alternate_zh: /faq.html
alternate_en: /faq.en.html
---

[简体中文](faq.md)

# Frequently asked questions

**Does it work in Codex or Claude Code?** No integration is claimed. This plugin targets DeepSeek Harness.

**Is it free?** The MIT-licensed plugin has no license fee; the configured model service may charge.

**Is it fully offline?** Local storage does not make automated capture and model-assisted review fully offline.

**Why can’t it find what it says it remembered?** Check the actual write result, then look at project scope, query wording and the current chat context. Pending or rejected writes are not successful.

**Is there a stable release?** Yes. See [npm latest](https://registry.npmjs.org/-/package/solopup-memory/dist-tags) for the current stable version. The [quick start](guides/quickstart.en.md) links to installation steps, release notes, and desktop test evidence. The [DSH Go guide](guides/dsh-go.md#english) separates Android emulator results from physical-device testing. The full native Super Agent workflow remains experimental.

**Does it remember every chat?** No. Candidate records must pass checks. Automatic capture usually attempts a review every four turns. Explicit durable requests should use the native tool in the same turn; verify that the model actually called it.

**Is backing up Markdown enough?** No. Sources, histories and the control store are also part of a complete backup.

**Does withdrawal erase every copy?** No. It covers managed sources and projections, not every original conversation, remote history, outside backup or unknown copy.

[Get started](guides/quickstart.en.md) · [Send feedback](feedback.en.md)
