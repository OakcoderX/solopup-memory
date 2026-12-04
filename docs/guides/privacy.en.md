---
title: "Privacy and cost"
lang: en
locale: en_US
alternate_zh: /guides/privacy.html
alternate_en: /guides/privacy.en.html
---

[简体中文](privacy.md)

# Privacy and cost

Local storage does not make model-assisted capture and review fully offline. The MIT plugin has no license fee; the configured model, host and network may incur costs. Do not save passwords, verification codes or third-party private data. Withdrawing a source does not erase original chats, remote history, outside backups or unknown copies.

**Historical beta.3 privacy note:** Recognized private content was omitted from automatic projection and unrelated context. Default search hid it; explicit relevant retrieval used `includePrivate: true` in `memory_search`. Detection is heuristic, not access control. File tools can still read plaintext. On-demand retrieval still enters the current logs and model request. Existing chats, exports, caches, backups and sent data are not erased, and the original index was not converted into a pointer store.

[Capabilities and limitations](limits.en.md)
