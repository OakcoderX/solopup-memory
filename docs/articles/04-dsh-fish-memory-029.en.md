---
title: "DSH Companion Memory Tutorial: A Three-Minute SoloPup Memory 0.29 Trial"
description: "Try a fictional shortlist in a fresh DeepSeek Harness chat. Check source recall and workspace isolation, and see why dsh-fish-memory must not share the same profile."
lang: en
locale: en_US
alternate_zh: /articles/04-dsh-fish-memory-029.html
alternate_en: /articles/04-dsh-fish-memory-029.en.html
---

[中文](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html) · [Guide home](https://oakcoderx.github.io/solopup-memory/)

# Raising a DSH companion: keep its activity separate from your instructions

**npm default: 0.29.0-beta.2 (preview). To stay on stable, pin 0.27.0.** [Stable release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.27.0) · [Preview archive and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2) · [Pinned npm version](https://www.npmjs.com/package/solopup-memory/v/0.29.0-beta.2). Pin the version when reproducing a result.

Your fish can browse on its own. Its scheduled activity should not become something you told it to do. A passing “I’m picking films today” should not replace a project rule you explicitly changed.

The 0.29 preview keeps temporary workspace observations separate from durable, source-linked decisions. Daily notes are kept for seven days by default and use relative date labels. Recognized scheduled, synthetic and external-origin events are excluded from those notes. The preview also adds native Chinese word segmentation, concept aliases and gentle freshness ranking. These are retrieval changes, not guarantees of correct recall or model behavior.

## A three-minute check, before installing anything

In a fictional workspace, ask for long films first, then explicitly replace that rule with “keep only films of ten minutes or less.” In a fresh chat in that workspace, supply three invented films lasting 6, 10 and 24 minutes and ask the assistant to save a shortlist. Don't repeat the rule. Check the saved file, then ask for the original correction. In another empty workspace, the rule should not carry over. If you can safely generate a fictional scheduled event and inspect receipts, check that the event does not appear in the owner's daily notes. Keep this separate from whether the file is correct.

This is a trial protocol, not a score. [More examples](https://oakcoderx.github.io/solopup-memory/guides/dsh-fish-memory.html) · [Share a synthetic reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose).

## Already using a companion plugin?

The [release notes](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2) carry forward isolated DSH 0.2.2-rc.3 coexistence checks from the previous preview: `dsh-bili-whale` 1.0.3 and `dsh-dafeiyu` 0.1.23 passed installation and configuration startup; real Bilibili activity was not exercised. The release also documents a live DeepSeek Flash coexistence scenario with `dsh-soul` 0.16.2. SoloPup and `dsh-fish-memory` 1.6.7 share the `memory` slot: choose one per profile and back up before switching. This is for native DSH text chats, not migration or sharing of QQ, Bilibili or desktop-pet memory.

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0-beta.2 --ignore-scripts
```

See the [engineering overview](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.en.html), [CI](https://github.com/OakcoderX/solopup-memory/actions/runs/46266056191) or [fork the source](https://github.com/OakcoderX/solopup-memory/fork). Share your exact host, model and plugin versions, a fictional case and the outcome, including failures.
