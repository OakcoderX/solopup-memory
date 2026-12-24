# 在 DSH Go 上试用 SoloPup Memory 0.32.0 / Testing SoloPup Memory 0.32.0 on DSH Go

[中文版](#中文版) · [English](#english)

## 中文版

SoloPup Memory 是 DSH 的开源会话记忆插件。下面的虚构案例可检查跨会话记忆和出处。手机端测试结果可回报到招测帖。 [0.32.0 发行页](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [招测帖 #12](https://github.com/OakcoderX/solopup-memory/issues/12)

### A. 手机连电脑或服务器（远程模式）

插件装在手机连接的 **DSH 主机**，不是装到手机上。用独立测试 profile，在目标主机运行：

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

把 `desktop` 换成手机实际连接的测试 profile；在该主机和 profile 的已安装插件列表核对版本为 0.32.0，再重启引擎。新旧会话应位于同一主机、同一 profile 和同一项目目录。插件不跨主机同步，也不接管 DSH Go 的伙伴小屋。

macOS 桌面验收回执记录了桌面宿主的测试。手机连远程宿主仍欢迎实机回报。 [桌面验收回执](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0.json)

### B. Android 本机引擎（招测）

在 DSH Go 的「设置 → 插件 → 从本地文件导入」选择正式发行的 `solopup-memory-0.32.0.tgz`。升级已安装的同名插件时，先用应用的卸载功能移除旧插件，再导入新版。DSH Go 会保留插件的数据和设置。 [下载正式归档](https://github.com/OakcoderX/solopup-memory/releases/download/v0.32.0/solopup-memory-0.32.0.tgz)

DSH Go 1.9.2、本地引擎 0.3.0-rc.1 和 Android 13 ARM64 模拟器已完成同一归档的导入、工具加载和冷启动复核。真机、Android 后台行为和手机端真实模型交付仍在招测。插件需要 Node.js ≥24.9，宿主支持范围包括 DSH 0.3.0-rc.1 和 rc.2。

现在优先招测 [DSH Go 2.3.3](https://github.com/ccch1mneyyy/dsh-Go/releases/tag/v2.3.3) 的 Android 真机（2.2.0 / 2.3.0 的回报也欢迎）。[该标签的 Android 构建配置](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.3.3/runtime/build-runtime.sh#L44-L46) 默认使用 DSH `0.3.0-rc.2` 和 Node.js `24.22.3`，符合插件声明的要求；这只是源码核对，不是 APK、Android 真机或 iPhone 本机的实测。远程连接请另记实际的 DSH 宿主版本。欢迎用虚构项目在 [#12 招测帖](https://github.com/OakcoderX/solopup-memory/issues/12) 回报。

同一 profile 不要同时启用另一个占用 `memory` 槽位的插件（例如 `dsh-fish-memory`）。若无法隔离，请用 A；不必重置引擎或替换日常记忆。

不要把本机引擎的「重置运行环境」当作普通插件升级。[DSH Go 引擎指南](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/guide/zh/03-engine-hosts.md) 说明，默认重置会删除本机 `/root` 下的数据，包括插件自行保存的记忆；工作区索引恢复则是另一项非破坏性功能。重置前先停止写入，按[完整备份说明](backup.md)创建并校验快照，并安全地保存在该运行环境之外。仅导出聊天或 Markdown 不能代替完整记忆备份。此处是官方文档核对，不是手机重置或恢复实测。

### 三分钟测试

用空白项目，把代号从「纸鲸」明确改成「蓝纸鲸」；等写入确认后，新开会话，检查是否能答出新值并指出原话。换到另一个空白项目，确认不会把「蓝纸鲸」当成那里的约定。请在 [#12](https://github.com/OakcoderX/solopup-memory/issues/12) 标注 A 或 B、版本，以及**导入／加载、写入、召回、出处、隔离**哪些通过、失败或未测。助手只说「记住了」不算写入确认；不用上传真实聊天、记忆库、路径、账号或密钥。

**怎么判断卡在哪一步？** 安装列表有包，不等于引擎已加载；重启后，在实际使用的 DSH Agent 新会话里查看 `memory_status` 的工具结果，不能只看助手的文字。若提示迁移或不可用，记录为「工具已响应，记忆库未就绪」；结果不显示版本号不是失败。明确请助手记住改名，等到 `memory_write` 返回已记录，而不是仅提出待审建议。再开新会话问：「这个项目的代号是什么？请指出你依据的那句原话。」只答对名字却说不清出处，就把「召回」和「出处」分开记。若前一步没通过，后面的项目填「未测」，不要当成召回失败。

复制这份回报模板到招测帖即可（仍然只用虚构测试）：

```text
模式：A 远程 / B Android 本机
DSH Go / DSH / SoloPup 版本：
导入（仅 B）、加载、写入、召回、出处、隔离：各填通过 / 失败 / 未测
第一个卡住的步骤（可选，不贴日志或私人数据）：
如额外测试后台复核：当前 Agent 是否为 DSH、测试 profile（用代号）、是否插电、引擎是否重启、首份完成回执在首次解锁前／后／未见、仅报告／已应用：
```

## English

SoloPup Memory is an open-source conversation memory plugin for DSH. Use the fictional case below to check cross-chat recall and source attribution, then share the result in the test issue. [0.32.0 release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [Test issue #12](https://github.com/OakcoderX/solopup-memory/issues/12)

### A. Remote mode

Install the plugin on the **DSH host** your phone connects to, not on the phone. Use an isolated test profile:

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

Replace `desktop` with the test profile your phone actually connects to. Check for version 0.32.0 in the installed plugins list on that host and profile, then restart the engine. Use the same host, profile, and project directory across chats. The plugin neither syncs across hosts nor takes over the DSH Go companion room.

The macOS receipt covers the desktop host. Reports from phones connecting to a remote host are welcome. [Desktop acceptance receipt](https://github.com/OakcoderX/solopup-memory/blob/v0.32.0/release-evidence/0.32.0.json)

### B. Android local engine

In DSH Go, open **Settings → Plugins → Import from local file** and select `solopup-memory-0.32.0.tgz` from the release. To replace an installed copy, use the app’s Uninstall action first, then import the new bundle. DSH Go keeps the plugin’s data and settings. [Download the release archive](https://github.com/OakcoderX/solopup-memory/releases/download/v0.32.0/solopup-memory-0.32.0.tgz)

An Android 13 ARM64 emulator running DSH Go 1.9.2 and engine 0.3.0-rc.1 imported this archive and loaded its tools again after a cold restart. Physical devices, background operation, and live-model delivery on Android are open for testing. The plugin requires Node.js ≥24.9 and supports DSH 0.3.0-rc.1 and rc.2.

We are prioritizing physical Android testing on [DSH Go 2.3.3](https://github.com/ccch1mneyyy/dsh-Go/releases/tag/v2.3.3) (reports on 2.2.0 / 2.3.0 are also welcome). Its [tagged Android build configuration](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.3.3/runtime/build-runtime.sh#L44-L46) defaults to DSH `0.3.0-rc.2` and Node.js `24.22.3`, within the plugin’s declared requirements. This is a source check, not a test of the APK, a physical Android device, or the local iPhone runtime. For remote mode, report the actual DSH host version separately. Share fictional-project results in [testing issue #12](https://github.com/OakcoderX/solopup-memory/issues/12).

Do not enable another plugin that uses the `memory` slot (such as `dsh-fish-memory`) in the same profile. If you cannot isolate the test, use A instead of resetting the engine or replacing everyday memory.

Do not treat the local engine's Reset runtime action as a routine plugin update. The [DSH Go engine guide](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/guide/en/03-engine-hosts.md) says a default reset deletes data under the phone's `/root`, including plugin-stored memories; workspace index recovery is a separate, non-destructive operation. Before any reset, stop writers, create and verify a snapshot following the [full backup guide](backup.en.md), and keep it securely outside that runtime. Exporting chats or Markdown alone is not a complete memory backup. This is a documentation check, not a phone reset or restore test.

### Three-minute test

In a blank project, record “paper whale” as the codename, correct it to “blue paper whale,” and confirm the write. In a new chat, check whether it recalls the correction and cites the original wording. A different blank project should not inherit the codename. Tell us in [#12](https://github.com/OakcoderX/solopup-memory/issues/12) whether you used A or B, your versions, and which of **import/load, write, recall, source, and isolation** passed, failed, or were not tested. An assistant saying it remembered something does not confirm a write. Please do not share personal chats, stored memories, paths, accounts, or secrets.

**Where did the test stop?** An installed package is not proof that the engine loaded it. After restarting, inspect an actual `memory_status` tool result in a new DSH agent chat, not just the assistant's text. If it reports that migration is required or memory is unavailable, record “tool responded; store not ready.” No version string in the result is not a failure. Explicitly ask the assistant to remember the correction and wait for `memory_write` to report that it was recorded, not just proposed. Then open a new chat and ask: “What is this project’s codename? Which original message supports it?” If the name is right but the source is missing, report recall and attribution separately. If an earlier step fails, mark later steps “not tested,” not “recall failed.”

Copy this report template into the test issue. Please use only the fictional test:

```text
Mode: A remote / B local Android
DSH Go / DSH / SoloPup versions:
Import (B only), load, write, recall, source, isolation: pass / fail / not tested
First step that did not work (optional, no logs or private data):
Optional background review: Was the active agent DSH? Record a test-profile alias, charging state, whether the engine restarted, first completed receipt before/after first unlock or none, and report only/applied:
```
