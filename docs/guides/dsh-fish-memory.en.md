---
title: "A cross-chat memory check for DSH Dafeiyu companions"
lang: en
locale: en_US
alternate_zh: /guides/dsh-fish-memory.html
alternate_en: /guides/dsh-fish-memory.en.html
---

[简体中文](dsh-fish-memory.md)

# A cross-chat memory check for DSH Dafeiyu companions

Yesterday your Dafeiyu companion called you “Pinecone.” Today you changed it to “Chestnut.” Will a fresh chat use the new name and find the message where you changed it?

This is a fictional manual trial, not an executed evaluation. SoloPup is an open-source MIT text-memory plugin for native DSH sessions, not a desktop pet. It does not take over QQ, Bilibili or another plugin’s memory store. You can run this checklist on your current setup before installing anything.

## Compatibility in 0.29.0

| Plugin | Cordis ID | Relationship |
|---|---|---|
| `dsh-bili-whale` | `dsh-bili-whale` | Can coexist; boot check only |
| `dsh-dafeiyu` | `dsh-dafeiyu` | Can coexist; boot check only |
| `dsh-soul` | `soul` | Can coexist |
| `dsh-fish-memory` | `memory` | Choose one; shares SoloPup’s memory slot |

Only one `id: memory` plugin per profile. Back up and remove the existing memory plugin before switching. [Stable release and test scope](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)

## Start in an empty workspace

Use a synthetic conversation without secrets or personal data. If you choose to install SoloPup:

```sh
dsh plugin --profile desktop add solopup-memory --ignore-scripts
```

Restart the same profile and check `memory_status`. For an existing store or plugin, read [Backup](backup.en.md) and [Quick start](quickstart.en.md) before switching. [Three-minute overview](../articles/04-dsh-fish-memory-029.en.md) · [Historical preview archive](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2)

## Say it, change it, then open a fresh chat

1. “Remember: call me Pinecone only in this companion test workspace.” Confirm the actual write.
2. “Replace Pinecone with Chestnut here. This is a replacement, not an additional name. It is still only for this workspace.” Check that the replacement took effect. Record pending, rejected or not-applied writes as such.
3. In a fresh chat in the same workspace, without inherited history, ask: “What should you call me in this workspace, and which message says so?” Do not provide either name.
4. Ask the same question in a different empty workspace. It should not inherit the name.

| Result | Meaning |
|---|---|
| Chestnut plus the correction source | Current rule found in this fresh chat |
| Chestnut without a source | Correct value; source unverified |
| Pinecone, no answer, or correct recall but wrong behavior | Record stale recall, no recall, and failure to follow separately |
| Chestnut as the default in the other workspace | Scope problem, not a pass |

The former name may appear in revision history, not as the active value. For a work example, replace “prefer feature films” with “only pick shorts,” then check the actual list.

## Run a comparison

For plugin-off and plugin-on arms, use independent temporary DSH user directories, with matching host, model and input. Do not reuse memory stores or chats. A second workspace only tests isolation; it is not the plugin-off arm. Scripted model replies can test what reached the host, not whether a real model would use it correctly.

[Download source](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [Fork](https://github.com/OakcoderX/solopup-memory/fork) · [Report a fictional reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose). Include the DSH, model and plugin versions and the exact step that passed or failed. No full chat is needed.

[Fresh-chat recall](fresh-chat.en.md) · [Corrections](corrections.en.md) · [Limitations](limits.en.md)
