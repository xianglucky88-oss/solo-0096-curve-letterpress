# 双向双行循弧刻字（twoline）

在原单行「循弧排字台」领域引擎之上，新增**两行合选 + 双向阅读 + 圆头笔迹净空 + 闭合轮廓机器稿**工作流。
任务口径与 `tools/check-twoline.js` 的断言一一对应；随仓库附带的完整示例为 `data/twoline-instance.json`，
产物写入 `out/twoline/`。

## 运行

```sh
npm run twoline:fixture     # 由 tools/make-twoline-fixture.js 重新生成示例素材（候选中心沿曲线弧长量取）
npm run twoline             # node tools/twoline.js data/twoline-instance.json out/twoline
node tools/twoline.js <素材.json> [输出目录]
npm run check:twoline       # 12 组领域自检（含 CLI 端到端、净空相等边界、无解扣稿、轮廓预言机比对）
npm run build && npm start  # 浏览器打开 http://127.0.0.1:4173/twoline.html
```

原始 10 个单行工作流检查 `npm run check` 保持不变且全部通过。

## 素材契约（version 2）

```jsonc
{
  "version": 2,
  "diameter": 6,            // 给定圆头笔迹正直径 D（图纸单位，必须 > 0）
  "clearance": 6,           // 两行笔画外缘净空下限 C（>=0，允许恰好等于）
  "lines": [ /* 恰好两行 */ ]
}
```

每行：

| 字段 | 含义 | 边界 |
| --- | --- | --- |
| `curve` | 1–12 段首尾相接的三次贝塞尔（开放连续曲线），图纸坐标 | 控制点 ±10000 |
| `direction` | `forward`（弧长按存储方向递增阅读）或 `reverse`（弧长递减反读）；接受中文/别名 | 必填 |
| `text` | 按**本行读向**排列的原文；字库同原项目（大写拉丁、空格、`/`、`-`、`.`） | 1–12 字符（含空格） |
| `fontSize` | 原字高 H（字形单位 em=H） | 4–160 |
| `tracking` | 原字距 K（相邻原宽占位盒之间的间隙） | 0–30 |
| `margin` | 曲线两端护边（图纸弧长，两端相同） | 0–400 |
| `blocks` | 护边禁排区间 `[[a,b],...]`，**始终用图纸方向弧长 s**，与阅读方向无关 | 0–40 个 |
| `offset` | 基线偏移，沿**阅读法线** `n_r=(-sinφ,cosφ)`（正向 φ=θ；反读 φ=θ+π） | -100–100，缺省 0 |
| `diameter` | 可选本行笔径覆盖（净空按两侧半径之和） | 0.001–200 |
| `stations` | 按图纸方向量出的候选中心 `[x,y]`（或 `{x,y}`）；算法投影到展平曲线取弧位 s 与切向 θ | 1–24 个 |

硬限制即题面的「限十二字符、二十四站位」：每行字符 ≤ 12、候选站位 ≤ 24。

## 求解规则（与题面逐条对应）

1. **弧长坐标**：复用 `domain/arclength.js` 展平贝塞尔；每个候选中心做最近点投影，得到图纸弧长 `s`、图纸切向 `θ`、投影残差。
2. **可用区间**：`domain/spans.js` 用 `margin` 与合并后的 `blocks` 在图纸弧长 s 上切出可用段。
3. **原字宽占位完整可排**：字符 i 的原宽 `w_i = glyph.width·H`，以候选中心为盒心，占位 `[s−w_i/2, s+w_i/2]` 必须完整落入某一可用段（容差 1e-7），不得跨入禁排/护边。
4. **满足字距**：阅读坐标 `q = s`（正读）或 `q = total−s`（反读）。相邻阅读位要求
   `q_{i+1} − q_i ≥ (w_i + w_{i+1})/2 + K`；该条件同时强制阅读次序与站位互异。
5. **反读帧**：字形旋转角 `φ = θ + π`，基线锚点 `A = Q + offset·n_r`；字形 x 中心对齐站位，局部 y 随阅读切向/法线变换。禁排与护边仍只认图纸 s。
6. **空格**：`glyph(' ')` 宽 0.42H 但无线条；只参与占位与字距，不产生笔迹、净空与刀痕。
7. **实际圆头笔迹**：每条字形中心线线段以半径 `r = D/2` 做圆头扫掠（`domain/cutunion.js` 的胶囊与精确线段距）。
8. **两行外缘净空**：对两行所有有刀痕字符的中心线线段求最短距 `d_c`，外缘净空 `gap = d_c − r₁ − r₂`，要求 `gap ≥ C − 1e-7`（相等合法）。判定在同一图纸坐标系中进行。
9. **两行合选、逐位择早**：先完整放置第一行（按其阅读次序，每位在满足占位/字距的站位中取 `q` 最小者），
   再放置第二行（同样逐位择早，并对第一行全部已选字符做跨线净空约束）。
   任一位无可行站位即 `status:"no-solution"`，`solution.json` 记录每个被试站位的不可行原因，
   CLI 只写报告与 `no-clean-draft.md`，**扣发校样成稿与机器稿**。
   该确定性策略即题面规定的规范解；`tools/check-twoline.js` 把示例的标准答案（含两处跳选）钉为断言。

### 示例的关键选择（`data/twoline-instance.json`，D=6，C=6）

- L1 正读 `ARC TYPE SET`（12 位、24 站位）：S1–S11 依次落位；第 11 位 E 的最早候选 S12/S13/S14 因原宽盒跨入禁排 `[330,372]` 被拒，跳择 **S15**，随后 T 落 S16。
- L2 反读 `CUT LINE`（8 位、23 站位）：阅读早序为 s 降序；末端 S23 因字宽盒越过右端护边被拒，C 择 S22；依次 S21…S16。
  末位 E 的阅读最早候选 **S15（s=396）** 与 L1 的 E@S15/T@S16 圆头外缘净空仅 5.46 < C=6，被净空规则拒绝，
  改择 **S14（s=372）**，最终全局最小净空 8.128（L1 E@S15 ↔ L2 E@S14）。

## 产物（`out/twoline/`）

| 文件 | 内容 |
| --- | --- |
| `solution.json` | 归一化素材回显外的完整结果：状态、两行每字符实际站位/中心/s/q/切向/字宽盒/字距余量/变换角、每个候选的可行判定与原因、全部跨线字符对净空、失败明细。 |
| `proof.md` | **校样表**：每行候选中心表 + 按阅读次序的实际站位表（实际站位、足笔宽、字距余量、刀痕）+ 两行净空核验表；无解时附逐站位原因与扣稿说明。 |
| `proof.svg` | **校样图**：两条曲线、可用弧段/禁排弧段、全部候选与已选站位编号、按**实际笔径 D** 绘制的圆头字形（SVG `stroke-width=D`、`stroke-linecap=round`）、空格虚线占位、最紧净空标注。 |
| `machine.json` | **机器稿数据**：每字 `regions:[{outer, holes[]}]` 闭合轮廓（图纸坐标，已取整）及整稿 `jobRegions`。 |
| `machine.svg` | **机器稿（按字并成）**：每个有刀痕字符一个 `<g>`，其笔迹并集以一条 `fill-rule="evenodd"` 的闭合 path 给出外环与内孔；重叠笔迹只保留并集边界。 |
| `machine-job-union.svg` | **整稿并集**：两行全部笔迹在场中取 min 后重新提轮廓，任何跨字/跨行重叠只切一次。 |
| `no-clean-draft.md` | 仅无解时生成。 |

### 轮廓提取方法

`domain/rastercontour.js` 在图纸坐标上对 `min(线段点距 − r)` 有符号场做 marching squares（阈值 0、边内线性插值、
鞍点按内角配对），缝合为闭合环，Douglas–Peucker 轻度化简，再按嵌套深度区分外环/内孔。
重叠笔迹经场 min 天然并集，不会产生重复边界或重复切削。`domain/cutunion.js` 另提供精确线段距、
圆头胶囊多边形与基于平面排列的并集轮廓（用于距离核算与预言机比对）。
自检对每个已排字符抽取 1200 个随机点，用精确胶囊距离预言机核对产物环的 evenodd 覆盖（边界带外零矛盾），
并断言 A/R/P 在给定笔径下确有内孔。

## 模块

- `domain/cutunion.js`：向量/胶囊/线段最近距/相交/点在多边形/排列并集轮廓。
- `domain/rastercontour.js`：有符号场 marching-squares 闭合外环+内孔提取与化简。
- `domain/twoline.js`：素材校验归一化、候选投影、阅读帧变换、占位/字距/净空约束、两行逐位择早求解。
- `domain/twoline-output.js`：校样 SVG/Markdown、机器稿 SVG/JSON 构建。
- `tools/twoline.js`：CLI 与产物写入；`tools/make-twoline-fixture.js`：示例生成；`tools/check-twoline.js`：自检。
- `twoline.html` + `ui/twoline-app.js`：浏览器工作台（构建后由 `npm start` 在 `/twoline.html` 提供）。
