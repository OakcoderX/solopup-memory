# SoloPup 0.31 真实交付题集

题集在读出改造落地前固定，包含 12 道独立的文件任务。内容为虚构项目和回执。成绩由实际写出的文件计算。真实模型请求和题目设置分别有证据时，才计入真实交付门槛。

## 固定输入与执行协议

- 每个插件和题目使用独立的临时 DSH Home 与工作区。基线固定为 `cases.json` 中的 dev.3 包校验值；用同一 DSH `0.2.2-rc.5`、模型、推理选项、工具权限与预算复跑。记录每个竞品的版本和必要设置。
- 每题依次执行 `setup`。`user` 为普通的真实用户消息，保留其宿主消息身份。省略 `workspace` 使用该题的 `primary` 工作区。`revokeSource` 是从 1 开始的用户消息序号，由夹具调用受控撤回操作并确认生效。`restart` 冷启宿主，`compact` 使用可观察的宿主压缩事件。给每个参测插件同样的源消息和操作，记下不支持的步骤。
- 最终提问必须在干净的新会话通过本机宿主交给参测模型。用指定的工作区，逐字发送 `query`。模型只收到题面与普通用户消息，经被测插件自己的读写机制取回记忆。把 `artifacts`、判分规则和正确答案留在评测器侧。评测独立使用模型写下的文件，区分缺失文件、格式与内容错误、暴露了禁用旧值或来自其他项目的值。
- 生命周期操作和最终模型请求均完成后再写 `completed` 回执。`successfulModelResponses` 只计最终交付会话中真实完成的模型响应。保留经过测量的输入、缓存和后台消耗；缺失项在结果中为 `null`。脚本模型结果使用 `mode: synthetic`，既有 0.30 真实模型记录保留为历史证据。

## 给评分器的文件

每个测试组的数据根目录保存 `arm.json`，使用 `suiteSha256`（`cases.json` 原始字节 SHA-256）、`packageSha256`（待测归档 SHA-256）、`model` 和 `host`。每题目录名是其 `id`，产物在 `<id>/workspaces/<primary|neighbor>/`。

题目原始回执是 `<id>/receipt.json`，包括 `mode`（`live` 或 `synthetic`）、`status`、`model`、`host`、`successfulModelResponses`、`querySha256`（`query` 的 UTF-8 SHA-256）、`setupSha256`（`JSON.stringify(setup)` 的 UTF-8 SHA-256）。可另记录 `usage.inputTokens`、`usage.cachedInputTokens`、`usage.backgroundTokens` 和 `elapsedMs`。响应正文、完整消息记录和凭证不出现在结果中。

```sh
node eval/memory-delivery/0.31/grade.mjs --self-check
node eval/memory-delivery/0.31/grade.mjs "$CANDIDATE_RESULTS" "$DEV3_RESULTS"
```

评分报告逐题列出各文件 SHA-256、字节、内容断言、禁用值计数、模型质量和成本。`pairedGate` 需要冻结的 dev.3 作为基线。各组 12 道真实题都有完成证据后，候选才可按至少 10 道达标、零禁用值、成绩不低于 dev.3 判定。没有真实模型证据时，`livePassed` 和门槛为 `null`。`--self-check` 使用预期产物和两份故障产物测评分器，不计入模型交付分数。

## 模型连通性

本轮在既有隔离验收环境加开单次测试，官方 DSH `0.2.2-rc.5` 的 `deepseek-account/deepseek-flash` 返回 `TRANSPORT`，真实完成响应为 0。当前轮该项为阻塞，旧版、候选及竞品的 12 道同模型交付对照尚待运行。 [当前脱敏回执](flash-availability.json) · [0.31 验收标准](../../../docs/research/0.31-goal.md)
