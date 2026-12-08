# 循弧排字台

以原创单线字形、字距和三次贝塞尔中心线作为输入，把实际字形沿弧长布置到可用区间，检查禁排与溢出，输出独立矢量 SVG。

## 运行

使用 Node.js 20 或以上版本及现代浏览器。项目使用原生 JavaScript ES Modules，构建和静态服务只调用 Node.js 自带模块。可在 Linux 上离线运行。

```sh
npm run build
npm run check
npm start
```

打开 `http://127.0.0.1:4173`。端口可用 `PORT=4180 npm start` 调整。首页会自动载入完整示例，素材 JSON 可直接编辑，或者从本地导入。

载入素材，按顺序查看曲线、可用区间、字距与溢出。在单字定位里选择一个已排的字形确认其轮廓。导出清稿可直接用兼容 SVG 的软件查看。

- 输入为 `version: 1` 的 JSON，包含相接的三次贝塞尔段、弧长禁排区、字高、字距、两端护边、法向偏移。字库包括大写拉丁字母、空格、斜杠、连字符和点。
- 输出包括弧长诊样、字形轮廓、未排文本与无辅助线的独立 SVG。
- `domain/` 负责领域运算和领域结果，`ui/` 负责页面交互及展示，`tools/` 用于构建、本地静态服务和生产工作流检查。

`npm run check` 使用仓库自带素材运行全部工作流。独立测试套件留待后续维护。单项检查命令和输入边界见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。

## 双向双行循弧刻字（新增）

在单行排字台之外，`docs/twoline.md` 记录了题面「循弧排字加双向双行刻字」的完整实现：两行各给开放连续曲线、阅读方向、原字高字距、护边禁排与图纸方向候选中心（每行限 12 字符、24 站位）；正读弧长递增、反读弧长递减且字形/基线偏移随阅读切向与法线，禁排仍用图纸弧长；圆头笔迹用给定正直径，两行按同图纸笔画外缘验净空（可等于下限）；空格按原宽占位且无刀痕；两行合选、按第一行再第二行各自阅读次序逐位择早，无解扣清稿。

```sh
npm run check:twoline     # 12 组规则与产物自检
npm run twoline           # 生成 out/twoline/ 校样（proof.svg/proof.md）与机器稿（machine.svg/machine.json/machine-job-union.svg）
npm run build && npm start   # 浏览器打开 http://127.0.0.1:4173/twoline.html
```

示例素材为 `data/twoline-instance.json`（`npm run twoline:fixture` 可重建）：L1 正读 `ARC TYPE SET` 触达 12 字符/24 站位上限并跳过禁排段，L2 反读 `CUT LINE` 因净空规则把末字 E 从最早站位 S15 改择 S14。机器稿交付每字笔迹并成的闭合外轮廓与内孔，重叠处只保留一条并集边界、不重复切。
