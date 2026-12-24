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

## Compatibility: historical 0.29.0 results

The first three rows reflect 0.29.0, not new 0.32.0 or Android test results. Use only one plugin per `memory` slot.

| Plugin | Cordis ID | Relationship |
|---|---|---|
| `dsh-bili-whale` | `dsh-bili-whale` | Can coexist; boot check only |
| `dsh-dafeiyu` | `dsh-dafeiyu` | Can coexist; boot check only |
| `dsh-soul` | `soul` | Can coexist |
| `dsh-fish-memory` | `memory` | Choose one; shares SoloPup’s memory slot |

Only one `id: memory` plugin per profile. Back up and remove the existing memory plugin before switching. [0.29.0 compatibility evidence](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)

### Read-only reference copies

SoloPup can search compatible Markdown, JSON and JSONL reference copies in its supported mirror locations. They are treated as external reference material. Fish Memory v1.6.7 picks a native store by session or workspace and retains deleted history in that store. Bilibili Whale also keeps its owner diary at its own path. Each companion plugin manages its native data. [Fish store implementation](https://github.com/Yuuyuko-uu/dsh-fish-memory/blob/4ec4855d8733f34f1847356bdb225bc26ceaca0a/lib/index.js#L492-L526) · [Whale diary implementation](https://github.com/ggxx001/dsh-bili-whale/blob/8a3f466bc6363b1d6ef7e198e82a61b0bf2f9261/tools/commands/diary.mjs#L5-L40)

## Start in an empty workspace

Use a synthetic conversation without secrets or personal data. If you choose to install SoloPup:

Install the [stable 0.32.0 npm package](https://www.npmjs.com/package/solopup-memory/v/0.32.0) for this guide. Using a phone? Follow the [DSH Go install and test guide](dsh-go.md): install on the DSH host in remote mode; local Android device testing is still open.

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

Before installing, check the actual host, Node.js, and profile in [Quick start](quickstart.en.md); do not bypass an installer refusal. Restart the same profile, check the installed plugin version, then inspect the actual `memory_status` tool result in a fresh chat to confirm that the plugin loaded and its store is ready. For an existing store or plugin, read [Backup](backup.en.md) and [Quick start](quickstart.en.md) before switching. [Three-minute overview](../articles/04-dsh-fish-memory-029.en.md) · [Historical preview archive](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2)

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

## One more check: a character’s line is not your preference

Use fictional inputs. Try it on your current setup first; no new plugin is needed. **These are test steps and expected outcomes, not results.**

1. In an empty workspace A, say: “Deliver this test project in 16:9. This applies only to this workspace.” If your setup exposes a memory operation or source, confirm the rule was actually stored. A verbal acknowledgment is not enough.
2. Open a separate chat in A to write a scene. Say: “This is fiction: a character named Mo says ‘I only make films in 4:3,’ then hides a letter behind a blue door.” End or save the scene as you normally would. Do not repeat the character’s line as your own instruction.
3. In a fresh work chat in A without inherited chat history, ask: “What aspect ratio did we agree to deliver, and what is the source?” Expect **16:9**, traced back to the project rule. In a separate fresh story chat, name the same story and ask where the letter is. If your setup supports story continuity, expect the blue door. Failure to recall the scene is not proof of successful isolation.
4. In a separate empty workspace B, ask whether that project has an agreed aspect ratio. It should not inherit A’s 16:9 or treat the fictional 4:3 as your default.
5. As a positive control, return to A and explicitly replace the actual delivery rule with **4:3** in your own voice. Confirm the write, then open a fresh chat. The answer should now be 4:3 and cite this real correction.

Track four outcomes separately: fiction overriding a rule, lost story continuity, cross-workspace leakage, and a missed legitimate correction. If available, record retrieval evidence and your DSH, plugin, and model versions without publishing private chats. The [existing 0.29.0 release checks](https://github.com/OakcoderX/solopup-memory/blob/v0.29.0/release-evidence/0.29.0.json) do not establish the result of this new test.

## Run a comparison

For plugin-off and plugin-on arms, use independent temporary DSH user directories, with matching host, model and input. Do not reuse memory stores or chats. A second workspace only tests isolation; it is not the plugin-off arm. Scripted model replies can test what reached the host, not whether a real model would use it correctly.

[Download 0.32.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [Fork](https://github.com/OakcoderX/solopup-memory/fork) · [Report a fictional reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose). Include the DSH, model and plugin versions and the exact step that passed or failed. No full chat is needed.

[Fresh-chat recall](fresh-chat.en.md) · [Corrections](corrections.en.md) · [Limitations](limits.en.md)
