# 导光条装配子系统

在既有“循弧排字”结果上增加一层可核验的导光条装配规划。原字高、字距、弧线、护边和禁排区间仍由 `domain/input.js`、`domain/composition.js` 与 `domain/pipeline.js` 计算；溢字继续保留在 `layout.overflow`，不会被强行塞入尾端。

## 运行

```sh
npm run check                 # 原有 10 个工作流 + 导光条装配断言
npm run assembly:check        # 仅运行装配优化、复核、签单与几何边界测试
npm run assembly:demo         # 生成 assembly/ 下的示例 SVG、JSON、签单和撤签记录
node tools/assembly.js solve <工单.json> --out assembly-output/<name>
node tools/assembly.js verify <实装.json> --work-order <工单.json> --network <线网.json>
node tools/assembly.js sign <实装.json> --work-order <工单.json> --network <线网.json> --out signed.json
node tools/assembly.js retest <签单.json>
```

浏览器中打开应用后选择“导光条装配”页。默认展示随附工单：原示例第 5 个已排字符 `T` 的真实线网，3 条实物边、2 根导光条。页面中的“拆看导光条”下拉框可高亮单根；表格逐边列出有向边、字位、边长和边末亮度，下载区提供全条 SVG、每根单条 SVG 和逐边溯字 JSON。

## 线网生成

`domain/wire-network.js` 只处理有笔划的非空格字符：

1. 每个字形折线的相邻点形成原始线段；折点、端点天然成为分边位置。
2. 计算所有线段的真实相交；内部穿越和端点落在另一线段内部的 T 接都会补充分边点。
3. 节点按坐标规范化焊接；距离很近但不相交的线段不会连接。
4. 检测正长度共线重叠，退回并在 `issues[].positions` 中给出字序、字符和弧位。
5. 分边后实物边超过 60 条时返回 `EDGE_LIMIT`；工单不能把该上限提高到 60 以上。

## 工单格式

工单可放在原素材 JSON 的顶层 `assembly` 字段：

```json
{
  "version": 1,
  "text": "ARC TYPE / ARC TYPE / ARC TYPE",
  "curve": [["..."]],
  "fontSize": 29,
  "tracking": 3,
  "margin": 17,
  "blocks": [[156, 213], [351, 397]],
  "assembly": {
    "id": "WO-001",
    "lossPerUnit": 0.02,
    "lossModel": "linear",
    "maxStripLength": 120,
    "defaultMinBrightness": 60,
    "requirements": [
      { "charIndex": 0, "ordinal": 1, "char": "A", "minBrightness": 72 }
    ],
    "sources": [
      { "id": "S1", "node": "N001", "brightness": 120, "enabled": true }
    ],
    "receivers": [
      { "id": "R1", "node": "N010" }
    ],
    "joints": [
      { "node": "N007", "pairs": [["E003", "E004"]], "allowReverse": true }
    ],
    "allowedPairs": [
      { "node": "N007", "edges": ["E004", "E005"] }
    ],
    "allowedTransitions": [
      { "node": "N007", "from": "E005", "to": "E006" }
    ]
  }
}
```

字段含义：

- `sources`：独立光源端。`node` 必须是线网节点；`brightness` 为光源亮度；`enabled:false` 表示停用。
- `receivers`：许可收条端。每个收条端编号和节点在一张工单中唯一。
- `joints[].pairs`：许可接头处允许连续走过的成对实物边；`allowReverse` 默认允许两个方向。只有节点编号而没有 `pairs` 时，表示该接头允许任意 incident 边对（仅建议用于宽松示例）。
- `allowedPairs` / `allowedTransitions`：工单顶层的额外无向成对许可或明确有向走向。
- `lossPerUnit` + `lossModel`：`linear` 时 `B(d)=B0-loss*d`；`exponential` 时 `B(d)=B0*exp(-loss*d)`。
- `requirements`：可按零基 `charIndex`、一基 `ordinal` 或 `char` 指定本字亮度下限；未命中时使用 `defaultMinBrightness`。
- 若工单自带已经分好的 `network: { nodes, edges }`，求解器直接使用该实物线网；否则从弧排后的字形几何生成。

CLI 也接受两种独立文件：`{ "base": { ...原素材 }, "workOrder": { ... } }`，或 `{ "network": { ... }, "workOrder": { ... } }`。

## 优化规则

`domain/assembly-solve.js` 枚举满足以下条件的简单有向路径作为候选条：

- 从启用光源节点出发，到许可收条端结束；
- 每条实物边在一根条内至多出现一次；
- 经过接头时必须命中工单许可的成对边/有向走向；
- 不重复访问接头；
- 条长不超过 `maxStripLength`；
- 沿光程递减后，每条边下游端点仍满足所属字的亮度下限。

随后用位掩码集合覆盖，使全部实物边在所有选中条中恰好出现一次，并保证光源/收条端不被多根条共用。方案比较顺序严格为：

1. 导光条数量更少；
2. 所有条末端亮度的最小值更高；
3. 将各条的有向边序列（如 `E001+>E002+`）按字典序排序后比较。

边方向约定：边记录的 `a/b` 按节点编号规范化；`E001+` 表示 `a → b`，`E001-` 表示 `b → a`。

## 实装登记、复核与签单

实际安装可登记为：

```json
{
  "id": "ACT-001",
  "workOrderId": "WO-001",
  "sources": [
    { "id": "S1", "node": "N001", "brightness": 110, "enabled": true }
  ],
  "routes": [
    {
      "id": "STRIP-01",
      "sourceId": "S1",
      "receiverId": "R1",
      "directedEdges": ["E001+", "E002-"]
    }
  ]
}
```

`domain/assembly-verify.js` 按实接记录复核：

- 首端是否接在登记光源节点，相邻有向边是否连续；
- 每个接头的方向/成对过边是否被工单许可；
- 是否重访接头、条长是否超限；
- 每条实物边是否恰好铺设一次，是否有未知边或重复边；
- 光源是否停用、亮度是否合法、是否只接许可端；
- 每条边全程亮度是否达到所属字下限，并计算不达标几何子段。

复核合格后 `createSignoff()` 才生成 `status:"signed"` 的实际版签单。签后用 `retestSignoff()` 复测；任何不达标都会把签单改为 `status:"revoked"` 并记录原因。复核 SVG 中红色虚线为按实接亮度计算出的不达标子段，推荐装配 SVG 始终保留用于返修对照。

## 产物示例

`npm run assembly:demo` 会生成：

- `assembly/t-assembly.svg` 与 `assembly/t-strip-01.svg`、`t-strip-02.svg`：推荐图和单根拆分图；
- `assembly/t-trace.json`：有向边、字位回溯、亮度剖面和复核结果；
- `assembly/t-work-order.json`、`t-network.json`：示例工单与分边线网；
- `assembly/original-sample-audit.json`：完整原示例仍保留 `P,E` 溢字，其线网分边为 121 条，按 60 条上限正确退回；
- `assembly/t-actual.json`、`t-verification.json`、`t-signed.json`：实装登记、合格复核和签单；
- `assembly/t-dim-failing.svg`、`t-dim-verification.json`、`t-revoked-signoff.json`：降亮后的不达标子段、失败复核和撤签记录。
