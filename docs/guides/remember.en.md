---
title: "Ask DSH to remember something"
lang: en
locale: en_US
alternate_zh: /guides/remember.html
alternate_en: /guides/remember.en.html
---

[简体中文](remember.md)

# Ask DSH to remember something

Try a short, scoped request: “Remember: use English for this project’s delivery notes.”

Check whether DSH called `memory_write` and whether it succeeded. `pending-review`, `rejected` and `not-applied` are not successful writes. If it fails, keep the error code and report it rather than fabricating a source or patching the store.

[Capabilities and limitations](limits.en.md)
