# 四则运算出题工作台

小学二年级四则运算出题工具，包含可复现出题引擎、在线限时自测、试卷打印和批量生成。

## 快速开始

双击打开 `index.html` 即可（单文件、零依赖、可离线，不需要装任何东西、不需要起服务）。

也可以用浏览器打开：

```
file:///D:/DSH_TEST/four_fundamental_oprations/index.html
```

## 本阶段已实现

- **出题引擎**：口算填空、脱式混合运算、求未知数三种题型，全部按硬约束构造式生成
- **参数面板**：题型多选、每套题量（1–100）、加减法上限（20 / 50 / 100）、
  运算数个数（固定 2 / 固定 3 / 随机 2～3）、允许括号、同套不重复、随机种子
- **题目预览**：屏幕预览（2/3/4 列可切）、可选显示答案
- **指标面板**：题量、随机种子、题型分布、约束校验结果、生成耗时、去重丢弃数
- **可复现**：同参数 + 同种子 → 完全相同的一套题
- **在线自测**：先选择“在线自测”后再设置 1–180 分钟时长（默认 5 分钟）；答案仅在交卷后统一判分并显示正确答案，题目列数跟随预览设置并响应屏幕宽度，最近 10 次成绩（含时长）保存在当前浏览器
- **小对手竞速**：固定 10 题、限时 2 分钟；逐题作答，答错需重试，全部答对后比较用时。可挑战做题龟、做题龙、做题神，小对手速度按难度浮动，并随机错 0–2 题后订正
- **试卷打印**：选择 2 / 3 / 4 列、题目字号（12–24 pt）及是否附答案；答案单独分页。使用浏览器打印对话框，可打印或另存为 PDF
- **批量生成**：一次生成 1–20 套，沿用当前参数并从当前种子递增；支持逐套预览，下载 ZIP（每套为独立 HTML 试卷，含单独分页的答案，可离线打开和打印）
- **操作区布局**：打印、自测和批量操作集中在题目预览下方，弹窗在窄屏下也可滚动使用

## 出题硬约束

1. 结果与所有中间结果均非负；
2. 加减法结果不超过上限（默认 100）；
3. 乘除限表内：裸数字因数 ≤ 9，除法必须整除；两个裸数字相除时被除数不超过 81；
4. 括号内整体参与乘除时不受“表内”限制，但仍受上限限制（如 `12 + 3 × 5`、`(12 + 8) × 3`）；
5. 操作数均为 ≥ 1 的整数，除数 ≥ 2；
6. 同套内题目不重复，重复即丢弃重抽。

这些约束由**构造式出题**保证（先定结构再按可用区间取数），生成后再由 `validateQuestion` 二次校验，
校验不通过的题一律不进卷。

## 目录结构

```
index.html                ← 构建产物：单文件成品，双击即用（不要直接改）
src/engine.js             ← 出题引擎（纯逻辑，浏览器 + Node 双端可用）
src/race.js               ← 小对手竞速节奏与胜负判定
src/exports.js            ← A4 打印文档与无依赖 ZIP 生成
src/app.js                ← 界面层：参数面板、题目渲染、模块接线、事件总线
src/styles.css            ← 样式
src/index.template.html   ← HTML 骨架（含注入标记）
build.mjs                 ← 把 src/ 内联进 index.html
tools/verify-engine.cjs   ← 引擎约束验证（6467 项断言）
tools/verify-race.cjs     ← 小对手竞速节奏与胜负验证
tools/verify-export.cjs   ← 打印文档与 ZIP 导出验证
tools/check-page.cjs      ← 模板与脚本的接线自检
tools/dom-smoke.cjs       ← 真实浏览器渲染结果自检
```

## 开发命令

```bash
npm run verify     # 跑出题引擎与竞速规则验证
npm run build      # 重新构建 index.html
npm run check      # 验证 + 接线自检 + 构建（改完源码跑这个）
```

`npm run check` 会验证出题约束、竞速规则、打印 / ZIP 导出及页面接线，然后重新构建单文件页面。

改界面请改 `src/` 下的源码，然后 `npm run check` 重新生成 `index.html`。

浏览器渲染自检（需要本机 Edge / Chrome）：

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu `
  --virtual-time-budget=3000 --dump-dom "file:///D:/DSH_TEST/four_fundamental_oprations/index.html" `
  > tools/_dom.html
node tools/dom-smoke.cjs tools/_dom.html
```

## 页面接口（浏览器控制台可用）

```js
FQ.getSheet()        // 当前题目：{ seed, params, questions, stats, warnings }
FQ.getParams()       // 当前参数
FQ.setParams({ maxValue: 20, types: ['arith'] })   // 改参数并重新出题
FQ.regenerate()      // 按当前界面参数重新出题
FQ.on('sheet:generated', sheet => {})              // 重新出题时回调
FQ.registerModule('print', { run(sheet) { /* 自定义打印行为 */ } })
```

`questions[i]` 的字段：

| 字段 | 说明 |
| --- | --- |
| `index` | 题号（从 1 开始） |
| `type` | `arith` / `mixed` / `unknown` |
| `tokens` | 展示用 token 数组，空位记为 `□`，运算符为 ASCII `+ - * /`，括号为独立 token |
| `slot` | 空位位置：`result` / `left` / `right` |
| `result` | 整个算式的值 |
| `answer` | 应填的答案（`unknown` 时可能不等于 `result`） |
| `operandCount` | 运算数个数 |
| `key` | 去重键 |
| `display` | 题面文本，如 `(12 + 8) × 3 = □` |
| `solution` | 含答案的完整等式，如 `(12 + 8) × 3 = 60` |

> 默认打印实现使用题目展示文本生成 A4 试卷；批量实现从当前参数和种子生成连续种子题集，
> 并将独立 HTML 试卷写入 ZIP。也可通过 `FQ.registerModule` 替换任一模块行为。

## 验证情况

| 项目 | 结果 |
| --- | --- |
| 引擎约束验证 | 6467 项断言通过（10 组参数矩阵 × 60 题，含独立递归下降复算、token 层表内检查、种子可复现、异常参数归一化） |
| 小对手竞速规则验证 | 18 项断言通过，覆盖难度速度、随机错题与胜负判定 |
| 页面接线自检 | 133 项断言通过 |
| 浏览器交互检查 | 在线自测 20/20；竞速模式答错重试、玩家与小对手均完成 10/10 并显示胜负 |
