---
title: "Select the right draft and check the delivered file"
lang: en
locale: en_US
alternate_zh: /guides/manuscript-delivery.html
alternate_en: /guides/manuscript-delivery.en.html
---

[简体中文](manuscript-delivery.md)

# Select the right draft and check the delivered file

Suppose one project contains a main draft and a review draft. A saved project decision has the condition `edition=review`. In a normal DSH turn, put the selection on its own line, leave a blank line, then write the task:

```text
Current edition: review

Continue Chapter 7.
```

The choice applies only to that turn. Discussing two drafts need not resolve the condition. Use a [bound Markdown reference](markdown-reference.en.md) to preserve an approved source draft and heading across chats.

To require an exact last line in the output, send this as a separate message and confirm that it is saved or adopted:

```text
Delivery rule: the last line of final.md must be "Lights out."
```

Ask DSH to find that project decision and use `memory_check_delivery` with the full ID from `memory_search`. It reads the project-relative file afresh and returns `matched` or `mismatch` with its path and SHA-256 digest. Move any review notes before the final line, then check again. One terminating newline is fine; an extra blank line or trailing space affects an exact match.

This checks only the last line, not the whole document. The saved rule's wording must agree with its full source message. Older decisions retain their original source attribution. Source and output may be different files. Missing files, unresolved editions and withdrawn rules have separate outcomes. A host may prompt a final check when its conditions are met; you can also request one yourself.
