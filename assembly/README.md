# 导光条装配示例产物

- `t-work-order.json`：许可工单（光源、收条端、许可接头与成对过边、损失、长度、字亮度下限）。
- `t-network.json`：原示例第 5 字 T 经折点/端点/真实交点分边后的 3 条实物边。
- `original-sample-audit.json`：完整原示例的溢字、121 条分边和 60 边上界退回审计。
- `t-trace.json`：最优 2 根条、有向边、逐边溯字和亮度剖面。
- `t-assembly.svg`：全部导光条装配图；`t-strip-01.svg`、`t-strip-02.svg` 可拆看单根。
- `t-actual.json` / `t-verification.json`：按推荐有向边登记的实际安装与复核。
- `t-signed.json`：复核合格后的实际版签单。
- `t-dim-verification.json` / `t-dim-failing.svg`：把竖笔光源降亮到 45 后的复测，红色虚线为不达标子段。
- `t-revoked-signoff.json`：签后复测不合格，签单自动撤销。

复跑：`node tools/assembly.js check`。
