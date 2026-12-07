# 在 DSH Go 上试用 SoloPup Memory 0.30.0 / Testing SoloPup Memory 0.30.0 on DSH Go

[中文版](#中文版) · [English](#english)

## 中文版

[SoloPup Memory 0.30.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.30.0) 是开源 DSH 文字会话记忆插件。想知道换窗口后鱼还认不认得你后来改过的约定？用下面的虚构案例就能测。[dshfind 插件索引](https://api.dshfind.com/market/dsh-index.json)已列出 0.30.0；这是 DSH Go 1.6.1「全部」页读取的数据源。DSH Go 市场已合并[收录申请 #277](https://github.com/ccch1mneyyy/dsh-go-market/pull/277)，[公开市场目录](https://ccch1mneyyy.github.io/dsh-go-market/dsh-go.json)也已列出 0.30.0，标为社区插件（`dshGo.adapted: false`）。这不代表 App 内已验证可安装。手机导入、运行和跨会话记忆仍在 [#12](https://github.com/OakcoderX/solopup-memory/issues/12) 招测。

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

**怎么判断卡在哪一步？** 安装列表有包，不等于引擎已加载；先看 `memory_status` 能否报告 0.30.0。明确请助手记住改名，等到 `memory_write` 返回已记录，而不是仅提出待审建议。再开新会话问：「这个项目的代号是什么？请指出你依据的那句原话。」只答对名字却说不清出处，就把「召回」和「出处」分开记。若前一步没通过，后面的项目填「未测」，不要当成召回失败。

复制这份回报模板到招测帖即可（仍然只用虚构测试）：

```text
模式：A 远程 / B Android 本机
DSH Go / DSH / SoloPup 版本：
导入（仅 B）、加载、写入、召回、出处、隔离：各填通过 / 失败 / 未测
第一个卡住的步骤（可选，不贴日志或私人数据）：
```

## English

[SoloPup Memory 0.30.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.30.0) is an open-source text memory plugin for DSH. Can a new chat recall a corrected project rule and point to the source? You can try the fictional test below. The [dshfind index](https://api.dshfind.com/market/dsh-index.json) lists 0.30.0. DSH Go 1.6.1 reads this index for its All tab. The DSH Go market merged [listing contribution #277](https://github.com/ccch1mneyyy/dsh-go-market/pull/277), and the [public catalog feed](https://ccch1mneyyy.github.io/dsh-go-market/dsh-go.json) lists 0.30.0 as a community plugin (`dshGo.adapted: false`). This does not verify installation from inside the app. See [#12](https://github.com/OakcoderX/solopup-memory/issues/12) for on-device import, runtime, and cross-session recall testing.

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

**Where did the test stop?** An installed package is not proof that the engine loaded it. First check that `memory_status` reports 0.30.0. Explicitly ask the assistant to remember the correction and wait for `memory_write` to report that it was recorded, not just proposed. Then open a new chat and ask: “What is this project’s codename? Which original message supports it?” If the name is right but the source is missing, report recall and attribution separately. If an earlier step fails, mark later steps “not tested,” not “recall failed.”

Copy this report template into the test issue. Please use only the fictional test:

```text
Mode: A remote / B local Android
DSH Go / DSH / SoloPup versions:
Import (B only), load, write, recall, source, isolation: pass / fail / not tested
First step that did not work (optional, no logs or private data):
```
