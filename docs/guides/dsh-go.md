# 在 DSH Go 上试用 SoloPup Memory 0.30.0 / Testing SoloPup Memory 0.30.0 on DSH Go

[中文版](#中文版) · [English](#english)

## 中文版

[SoloPup Memory 0.30.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.30.0) 是开源 DSH 文字会话记忆插件。想知道换窗口后鱼还认不认得你后来改过的约定？用下面的虚构案例就能测。[dshfind 插件索引](https://api.dshfind.com/market/dsh-index.json)已列出 0.30.0；这是 DSH Go 1.6.1「全部」页读取的数据源，并非手机已验证或[官方市场 PR #277](https://github.com/ccch1mneyyy/dsh-go-market/pull/277)已通过。官方申请待审。

### A. 手机连电脑或服务器（远程模式）

插件装在手机连接的 **DSH 主机**，不是装到手机上。用独立测试 profile，在目标主机运行：

```sh
dsh plugin --profile desktop add solopup-memory@0.30.0 --ignore-scripts
```

把 `desktop` 换成手机实际连接的测试 profile；重启该 profile，用 `memory_status` 确认加载了 0.30.0。新旧会话应位于同一主机、同一 profile 和同一项目目录。插件不跨主机同步，也不接管 DSH Go 的伙伴小屋。

**已实测的范围**：正式版通过 [macOS 原生 DSH 0.2.2-rc.5 + DeepSeek V4.1 Flash 验收](https://github.com/OakcoderX/solopup-memory/blob/v0.30.0/release-evidence/0.30.0.json)。这不等于已验证 DSH Go 手机远程链路，请报告实机结果。

### B. Android 本机引擎（招测）

如果能隔离日常记忆，又看得到 DSH Go 的本地 `.tgz` 导入入口，可以按 [招测帖 #12](https://github.com/OakcoderX/solopup-memory/issues/12) 试导入 [正式插件包 solopup-memory-0.30.0.tgz](https://github.com/OakcoderX/solopup-memory/releases/download/v0.30.0/solopup-memory-0.30.0.tgz)。不要选 GitHub 自动生成的 Source code 压缩包。0.30.0 无第三方 npm 运行时依赖，但仍需要 Node.js ≥24.9，以及 DSH ≥0.2.1-rc.0 且 <0.3.0。**Android 本机的导入、运行及后台行为尚未完成真机验收。**

同一 profile 不要同时启用另一个占用 `memory` 槽位的插件（例如 `dsh-fish-memory`）。若无法隔离，请用 A；不必重置引擎或替换日常记忆。

### 三分钟测试

用空白项目，把代号从「纸鲸」明确改成「蓝纸鲸」；等写入确认后，新开会话，检查是否能答出新值并指出原话。换到另一个空白项目，确认不会把「蓝纸鲸」当成那里的约定。请在 [#12](https://github.com/OakcoderX/solopup-memory/issues/12) 标注 A 或 B、版本，以及**导入／加载、写入、召回、出处、隔离**哪些通过、失败或未测。助手只说「记住了」不算写入确认；不用上传真实聊天、记忆库、路径、账号或密钥。

## English

[SoloPup Memory 0.30.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.30.0) is an open-source text memory plugin for DSH. Can a new chat recall a corrected project rule and point to the source? You can try the fictional test below. The [dshfind index](https://api.dshfind.com/market/dsh-index.json) lists 0.30.0. DSH Go 1.6.1 reads this index for its All tab. A listing in the index is not an on-device test or approval of [official market PR #277](https://github.com/ccch1mneyyy/dsh-go-market/pull/277), which is still pending.

### A. Remote mode

Install the plugin on the **DSH host** your phone connects to, not on the phone. Use an isolated test profile:

```sh
dsh plugin --profile desktop add solopup-memory@0.30.0 --ignore-scripts
```

Replace `desktop` with the test profile your phone actually connects to. Restart it and check that `memory_status` reports 0.30.0. Use the same host, profile, and project directory across chats. The plugin neither syncs across hosts nor takes over the DSH Go companion room.

The [0.30.0 release acceptance test](https://github.com/OakcoderX/solopup-memory/blob/v0.30.0/release-evidence/0.30.0.json) passed on native macOS DSH 0.2.2-rc.5 with DeepSeek V4.1 Flash. It did not cover the phone-to-host path.

### B. Android local engine

If you can isolate your everyday memory and your app offers local `.tgz` import, follow [test issue #12](https://github.com/OakcoderX/solopup-memory/issues/12) and use the [exact 0.30.0 release bundle](https://github.com/OakcoderX/solopup-memory/releases/download/v0.30.0/solopup-memory-0.30.0.tgz), not a GitHub-generated source archive. There are no third-party npm runtime dependencies, but you still need Node.js ≥24.9 and DSH ≥0.2.1-rc.0 and <0.3.0. **Local Android import, runtime behavior, and background behavior have not completed device acceptance testing.**

Do not enable another plugin that uses the `memory` slot (such as `dsh-fish-memory`) in the same profile. If you cannot isolate the test, use A instead of resetting the engine or replacing everyday memory.

### Three-minute test

In a blank project, record “paper whale” as the codename, correct it to “blue paper whale,” and confirm the write. In a new chat, check whether it recalls the correction and cites the original wording. A different blank project should not inherit the codename. Tell us in [#12](https://github.com/OakcoderX/solopup-memory/issues/12) whether you used A or B, your versions, and which of **import/load, write, recall, source, and isolation** passed, failed, or were not tested. An assistant saying it remembered something does not confirm a write. Please do not share personal chats, stored memories, paths, accounts, or secrets.
