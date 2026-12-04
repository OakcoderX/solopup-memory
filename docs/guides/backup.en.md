---
title: "Complete backups"
lang: en
locale: en_US
alternate_zh: /guides/backup.html
alternate_en: /guides/backup.en.html
---

[简体中文](backup.md)

# Complete backups

Copying Markdown is not a complete backup. Sources, candidates, the history ledger and the separate control store are also part of the state.

Stop every DSH host and writer using the store. Use `backup.mjs create` and `verify` as documented in the repository README. Preview a restore first, then verify the target, review and hash. Do not delete control files to bypass safeguards.

[Repository documentation](https://github.com/OakcoderX/solopup-memory/blob/main/README.en.md)

[Capabilities and limitations](limits.en.md)
