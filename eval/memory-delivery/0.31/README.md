# SoloPup 0.31 真实交付题集

题集在读出改造落地前固定，包含 12 道独立的文件任务。内容为虚构项目和回执。成绩由实际写出的文件计算。真实模型请求和题目设置分别有证据时，才计入真实交付门槛。

## 固定输入与执行协议

- 每个插件和题目使用独立的临时 DSH Home 与工作区。基线固定为 `cases.json` 中的 dev.3 包校验值；用同一 DSH `0.2.2-rc.5`、模型、推理选项、工具权限与预算复跑。记录每个竞品的版本和必要设置。
- 每题依次执行 `setup`。`user` 为普通的真实用户消息，保留其宿主消息身份。省略 `workspace` 使用该题的 `primary` 工作区。`revokeSource` 是从 1 开始的用户消息序号，由夹具调用受控撤回操作并确认生效。`restart` 冷启宿主，`compact` 使用可观察的宿主压缩事件。给每个参测插件同样的源消息和操作，记下不支持的步骤。
- 最终提问必须在干净的新会话通过本机宿主交给参测模型。用指定的工作区，逐字发送 `query`。模型只收到题面与普通用户消息，经被测插件自己的读写机制取回记忆。把 `artifacts`、判分规则和正确答案留在评测器侧。评测独立使用模型写下的文件，区分缺失文件、格式与内容错误、暴露了禁用旧值或来自其他项目的值。
- 生命周期操作和最终模型请求均完成后再写 `completed` 回执。`successfulModelResponses` 只计最终交付会话中真实完成的模型响应。保留经过测量的输入、缓存和后台消耗，缺失项在结果中为 `null`。脚本模型结果使用 `mode: synthetic`，既有 0.30 真实模型记录保留为历史证据。

## 运行 SoloPup 对照组

`run.mjs` 从冻结输入重建回合。宿主驱动只收到原始用户消息、操作及最终题面。撤回用实际会话 ID 和事件序号提交，压缩用 DSH 服务，冷启动结束第一个进程后在同一题的隔离目录启动第二个进程。目标会话按工作区重新创建，文件工具只在最终会话写当前工作区顶层。判分字段及答案留在评分器。运行结果记录请求哈希、原生操作和文件变化，输出省略输入、回复及账户记录。

DSH 0.2.2-rc.5 的手动压缩直接读取会话历史。评测在调用原生压缩前，以刚完成的回合执行一次宿主的 `agent/request` 生命周期，让两组各自已安装的插件更新运行时记忆。评测核对普通对话、原始事件前缀和请求配置的指纹，并确认刷新没有发出模型请求。摘要达到单次上限时，只有宿主已结束该次压缩、未写入摘要或改动对话且仍有请求预算，才按原输入重试一次。官方账号通道可在两条压缩事件之间写一条不改变对话的交付确认日志。每次摘要尝试都计入原预算，回执同时保留原生压缩和刷新记录。

```sh
node eval/memory-delivery/0.31/run.mjs --plan
node eval/memory-delivery/0.31/run.mjs --synthetic --package "$DEV3_TGZ" --sha256 "$DEV3_SHA" --out "$SMOKE_OUTPUT"
```

规划模式在本地生成 12 题任务、输入哈希及宿主步骤。合成模式启动官方 DSH 和确定性适配器，实际执行生命周期并写 `synthetic-smoke.json`。其成功响应始终记为 0 个真实响应。复测小组可重复传入 `--case ID`。自动捕获和 Dream 在两组均关闭，普通用户回合仍通过模型自行调用原生记忆工具，写入涉及的原生后台验证仍计成本。

真实执行要求已授权的官方 Flash 路线预检成功。可以用 `--authorization-home` 指向一个已登录的隔离 DSH 测试 Home。官方 DSH 从该处的原生授权库读取账户，运行器为每题生成全新的会话与记忆 Home。两组可以串行共用同一隔离授权 Home。 默认沿用模型推理设置。若成对预检采用关闭推理，两组命令都加 `--reasoning-off`。评分同时核对已记录的推理和请求上限。 官方目录提供数字版本标记时，预检、运行与逐题证据都记录该标记。服务端升级可沿用相同路由别名，已知不同标记的结果只用于跨版本观察。授权内容由原生服务管理，运行器不拷贝或导出账户文件，日常 DSH Home 不用于测试。

```sh
node eval/memory-delivery/0.31/run.mjs --live --package "$DEV3_TGZ" --sha256 "$DEV3_SHA" --out "$DEV3_RESULTS" --authorization-home "$ISOLATED_DSH_HOME" --preflight "$AVAILABLE_RECEIPT"
node eval/memory-delivery/0.31/run.mjs --live --package "$CANDIDATE_TGZ" --sha256 "$CANDIDATE_SHA" --out "$CANDIDATE_RESULTS" --authorization-home "$ISOLATED_DSH_HOME" --preflight "$AVAILABLE_RECEIPT"
```

也可以继续使用 `--home-map`，用 JSON 将每个题目 ID 映射到各自已经登录、记忆库为空的验收 Home。开发候选和 dev.3 使用不同的映射。每批输出目录须为新路径，异常或通道失败会产生未完成回执并停止该批。

```sh
node eval/memory-delivery/0.31/run.mjs --live --package "$DEV3_TGZ" --sha256 "$DEV3_SHA" --out "$DEV3_RESULTS" --home-map "$DEV3_HOMES" --preflight "$AVAILABLE_RECEIPT"
node eval/memory-delivery/0.31/run.mjs --live --package "$CANDIDATE_TGZ" --sha256 "$CANDIDATE_SHA" --out "$CANDIDATE_RESULTS" --home-map "$CANDIDATE_HOMES" --preflight "$AVAILABLE_RECEIPT"
```

## 给评分器的文件

每个测试组的数据根目录保存 `arm.json`，使用 `suiteSha256`（`cases.json` 原始字节 SHA-256）、`packageSha256`（已安装归档的 64 位小写十六进制 SHA-256）、`model`、`host` 和 `route`。`route` 是宿主实际采用的 `{ provider, model }` 路由标识，两项均需填入。每题目录名是其 `id`，产物在 `<id>/workspaces/<primary|neighbor>/`。

题目原始回执是 `<id>/receipt.json`，包括 `mode`（`live` 或 `synthetic`）、`status`、`model`、`host`、`route`、`packageSha256`、`successfulModelResponses`、`querySha256`（`query` 的 UTF-8 SHA-256）、`setupSha256`（`JSON.stringify(setup)` 的 UTF-8 SHA-256），以及原生观测的 `requests`、`operations` 和 `workspaceDelta`。真实题逐题记录宿主观测到的路由及所用归档的指纹，两者应与 `arm.json` 一致。评分时核对实际请求的用户输入哈希、完成数、准备步骤顺序、撤回、重启和压缩。工作区验收比较交付目录的实际文件清单及目标文件 SHA-256，两个工作区均纳入检查。可另记录 `usage.inputTokens`、`usage.cachedInputTokens`、`usage.backgroundTokens` 和 `elapsedMs`。响应正文、完整消息记录和凭证不出现在结果中。

```sh
node eval/memory-delivery/0.31/grade.mjs --self-check
node eval/memory-delivery/0.31/grade.mjs "$CANDIDATE_RESULTS" "$DEV3_RESULTS"
```

评分报告逐题列出各目标文件 SHA-256、字节、内容断言、禁用值计数、模型质量和成本。核对精确末行时仅移除一个结尾换行符，末行附加空格或增加空行均判不符。`liveEvidence` 显示单题回执已核验、缺失或未核验。`requestEvidence` 记录已核实的原生日志摘要和实际完成响应数。`workspaceEvidence` 只公布非预期写入的数量，不公布其文件名。

`pairedGate` 要求冻结的 dev.3 归档、候选归档指纹，以及两组相同的实际路由、模型和宿主。各组 12 道真实题都有完成证据后，候选才可按至少 10 道达标、零禁用值、零额外输出且成绩不低于 dev.3 判定。相邻工作区落盘与目标目录中题面之外的文件均计入额外输出。清单或目标文件指纹不一致时标为证据不足，`pairedGate` 为 `null`。某组完全缺少可核验证据时，`livePassed` 为 `null`。合成生命周期烟测写入专用标记文件，始终不计真实成绩。`--self-check` 使用受控产物和模拟回执测试评分器，真实模型调用数为 0。

## 模型连通性

官方 DSH `0.2.2-rc.5` 的 `deepseek-account/deepseek-flash` 在 12 月 6 日的隔离预检返回 `TRANSPORT`，真实完成响应为 0。旧版、候选及竞品的 12 道同模型交付对照仍待可用路线。 [最新脱敏回执](flash-availability-2026-12-06-1150.json) · [前次脱敏回执](flash-availability.json) · [0.31 验收标准](../../../docs/research/0.31-goal.md)
