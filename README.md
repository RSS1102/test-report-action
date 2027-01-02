# Test Report Action

[v0.1.2](https://github.com/RSS1102/test-report-action/releases/tag/v0.1.2) · [查看真实 PR 报告](https://github.com/RSS1102/test-report-action/pull/2#issuecomment-8291359237) · [采集示例](examples/collect.mjs)

把测试结果、覆盖率、性能和压测汇总到一条 PR 评论中。后续提交自动更新同一条评论，也可以只生成 GitHub Actions 工作流摘要。

| 报告 | 默认展示 | 折叠明细 |
| --- | --- | --- |
| Coverage | 行、分支、函数、语句覆盖率及变化百分点 | 各组件的行覆盖率和 SVG 进度条 |
| Performance | 最多 5 个场景，优先展示失败和确认回退 | 所有场景的中位数及变化率 |
| Stress tests | 最多 5 个场景，Change 列显示变化率或异常 | 各档负载的全部指标 |

Action 使用 Node.js 24，无需安装依赖。项目负责运行测试、准备基线并上传结果。可按需选用任一报告。上方示例测量的是 Action 生成报告的耗时。

## 快速接入

在测试任务下载结果后调用。以下示例假设工作区已有 Istanbul 的 `json-summary` 产物。只生成摘要及 `steps.report.outputs.body` 时无需写权限。

```yaml
- uses: RSS1102/test-report-action@v0.1.2
  id: report
  with:
    coverage: coverage/current/coverage-summary.json
    baseline: coverage/base/coverage-summary.json
    groups: |
      {
        "packages/ui/src/components": "UI Components",
        "packages/core/src/plugins": "Plugins"
      }
```

示例固定使用 `v0.1.2`。如需跟随 0.x 系列更新，可使用 `RSS1102/test-report-action@v0`。0.x 系列的输入和展示可能调整。有写权限的工作流建议固定到已审核的完整提交 SHA。

远程调用时默认从 Action 的仓库和引用生成图片地址。私有仓库可用 `assets: off` 保留文字表格。若使用子目录发布，显式指定包含 `progress.svg` 的公开 HTTPS 目录。

## TVision 接入示例

沿用 [Tencent/tvision #124](https://github.com/Tencent/tvision/pull/124) 的两个采集任务和下载步骤，若采用此处的自动评论，移除原有单独发布评论的步骤，避免重复发表。

```yaml
- name: Render test report
  uses: RSS1102/test-report-action@v0.1.2
  id: report
  with:
    coverage: coverage/current/coverage-summary.json
    baseline: coverage/base/coverage-summary.json
    tests: coverage/current/tests.json
    groups: |
      {
        "packages/tvision-charts/src/widget": "📈 Chart Components",
        "packages/tvision-charts/src/component": "🧩 Shared Components"
      }
    download: ${{ needs.unit-tests.outputs.url }}
    comment: 'true'
    token: ${{ github.token }}
    marker: TVISION_PR_QUALITY
```

发布评论时使用单独的报告任务，仅下载数据，调用固定版本的 Action，避免在有写权限的任务中执行 PR 分支代码。该任务需要 `pull-requests: write`。建议使用按 PR 编号分组的 `concurrency` 避免并发首次发布。只对同仓库的 `pull_request` 事件写评论，跳过 Dependabot、已关闭 PR 和过期提交。不同报告使用不同的 `marker`。默认值为 `test-report`。超长报告优先保留摘要和报告链接。

## 自定义报告说明

可在 Action 步骤的 `with` 中为各区块单独配置一行说明。说明以引用形式显示在标题下方，支持中文和其他语言。省略、留空或缺少对应报告时不显示说明。这些输入从 v0.1.2 开始提供。

说明按纯文本处理，换行、控制字符和双向文本控制符会替换为空格。去除首尾空白后，每段最多保留 500 个 Unicode 码点，再转义 Markdown 特殊字符。直接调用 `renderReport` 时，数字和布尔值会转为字符串，数组、对象及空值会被忽略。

```yaml
with:
  coverage-description: 展示单元测试覆盖率及各组件的覆盖情况，变化值以百分点（pp）表示。
  performance-description: 展示常规业务场景下的渲染性能，耗时越低越好。
  stress-description: 展示大数据量及复杂场景下的性能表现。
```

## 多包、浏览器和压测

将各任务的 JSON 下载到同一工作区。调用一次 Action，按套件汇总测试结果，覆盖率、性能与压测共享一条评论。配置示例中的文件路径对应调用方下载后的目录。

```yaml
- uses: RSS1102/test-report-action@v0.1.2
  with:
    suites: |
      [
        {"name":"Core","tests":"core/tests.json","coverage":"core/coverage-final.json","groups":{"packages/cherry-markdown/src":"Core modules"}},
        {"name":"Milkdown","tests":"milkdown/tests.json","coverage":"milkdown/coverage-final.json"},
        {"name":"Client","tests":"client/tests.json"},
        {"name":"MiniProgram","tests":"mini/tests.json"},
        {"name":"Browser","tests":"playwright.json"}
      ]
    performance: benchmarks/performance.json
    stress: benchmarks/stress.json
    metrics: '{"parseMs":{"unit":"ms","direction":"lower"},"fps":{"unit":"fps","direction":"higher"}}'
    comment: 'true'
    token: ${{ github.token }}
```

每个套件可提供 `name`、`tests`、`coverage`、`baseline`、`groups`、`status`。引用的套件测试或覆盖率文件缺失时，保留其他结果并提示缺失。可传入任务的 `failure`、`skipped` 或 `cancelled` 状态。Playwright 的 flaky 计入最终通过数，同时单独提示。未配置的模块自动隐藏。顶层配置的必需输入文件不存在或 JSON 无效时会报错。

## 数据约定

- `tests`、`coverage`、`suites`、`performance`、`stress` 至少提供一项。覆盖率接受 Istanbul 的 `coverage-summary.json` 和 `coverage-final.json`，不依赖特定测试框架。`tests` 可选，接受 Vitest、Playwright JSON 或 `{"passed": 12, "files": 3, "failed": 0}`。
- `baseline` 缺失时只展示当前值。`base` 默认使用 PR 目标分支名。覆盖率差值以百分点表示。
- `groups` 是 JSON 对象，每个目录下按一级子目录及直属文件汇总行覆盖率，使用命中总行数除以可执行总行数，兼容 Windows 和 POSIX 路径。未配置时只展示全局指标。建议使用能唯一定位的目录路径。进度条使用单张 SVG，90% 及以上为绿色，70% 至不足 90% 为黄色，其余为红色。
- `performance` 接受 [样例 JSON](examples/performance.json)，包含 `current` 与可选的 `baseline`。每份结果都应提供 `profile` 和 `scenarios`，场景数据使用 `median`，失败时使用 `error`。两边非空的环境配置完全相同时才计算差值。调用方需要记录浏览器、CPU、样本数、数据集等影响可比性的条件。可直接将 TVision #30 的两份运行结果包装为该结构。
- `metrics` 是 [JSON 对象](examples/metrics.json)，默认展示首次绘制、绘制、交互耗时。每个指标指定单位及改善方向，`lower` 表示越低越好，`higher` 表示越高越好。变化率以显示值为准，基线为零或不可比时显示 —。阈值判断使用未舍入的中位数。

`stress` 和 `performance` 使用相同的数据格式。性能采集器可通过场景的 `regressions` 字符串数组传入已确认回退的指标名。报告仅展示结果，测试失败和回退的合并门禁由采集任务负责。

## 摘要与明细

覆盖率最多展示四项，变化单位为百分点。组件行覆盖率及完整基准数据默认折叠。可在 Action 的 `with` 中设置以下选项。

```yaml
performance-limit: 5
stress-limit: 5
show-unchanged: false
threshold-percent: 15
threshold-absolute: 5
```

两个行数上限均为正整数。性能与压测共用以下规则，每个场景优先显示一个指标，默认只列出失败、确认回退、复测不一致和明显改善，按此顺序排列。全部稳定时只显示 `No significant changes`，展开明细仍可查看所有变化率。

| Change | 判定 |
| --- | --- |
| ❌ Timeout / OOM / Failed | 场景返回 `error` |
| 🔴 Regression | 变差幅度同时超过两个阈值，且采集器已复测并在 `regressions` 中确认该指标 |
| 🟡 Unstable | 采集器在 `current.scenarios[id].unstable` 中列出的指标，两轮结论不一致 |
| 🟢 Improved | 改善幅度同时超过两个阈值 |
| ⚪ Stable | 其余可比结果，含未确认的变慢。设置 `show-unchanged: true` 可加入摘要 |
| — | 缺少可比基线或基线为零 |

例如 `{"median":{"drawMs":223.1},"unstable":["drawMs"]}` 表示首轮测得 223.1 ms，复测未得到相同结论。建议两边的 `median` 都保留首轮值，变化率按这对值计算。缺省 `unstable` 时沿用原有行为。缺少可比基线时不标黄，同一指标若同时满足回退条件则优先标红。

默认相对阈值为 15%，绝对阈值为 5 个指标单位（耗时为 5 ms）。恰好等于阈值不算超过。两个输入均可设为非负数。未指定时，优先采用采集器结果顶层的 `threshold.ratio`（如 0.15）与 `threshold.milliseconds`，再使用默认值。非毫秒指标应按自身单位设置绝对阈值。Action 不执行复测，采集器需提供确认结果。覆盖率仍按百分点比较。

异常超出上限时提示剩余行数。评论过长会省略折叠明细，完整结果可在工作流摘要中查看。超大报告也会精简步骤输出和工作流摘要，建议始终上传原始数据并传入 `download`。

## 离线运行

```sh
node --test
INPUT_PERFORMANCE=examples/performance.json INPUT_METRICS="$(cat examples/metrics.json)" node index.mjs
```

示例性能数据为模拟值。未设置 GitHub 环境变量时，脚本将 Markdown 输出到终端。
