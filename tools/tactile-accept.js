import assert from 'node:assert/strict';
import { arrange } from '../domain/pipeline.js';
import { confusable, decode, review } from '../domain/tactile.js';
import { plate } from '../domain/plate.js';

const unescape = value => value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// 独立几何复核：只读 SVG 文本，重算笔宽、半径与各项净空，并与内嵌声明比对。
export function audit(svg) {
    const claims = JSON.parse(unescape(svg.match(/<metadata id="tactile-claims">(.*?)<\/metadata>/s)[1]));
    const [px, py, pw, ph] = svg.match(/<rect id="plate" x="(-?[\d.]+)" y="(-?[\d.]+)" width="(-?[\d.]+)" height="(-?[\d.]+)"/).slice(1).map(Number);
    const holes = [...svg.matchAll(/<circle class="hole"[^>]*?cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="(-?[\d.]+)"/g)].map(m => m.slice(1).map(Number));
    const dots = [...svg.matchAll(/<circle class="dot"[^>]*?cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="(-?[\d.]+)"/g)].map(m => m.slice(1).map(Number));
    const strokes = [...svg.matchAll(/<polyline class="stroke" points="([^"]+)"[^>]*?stroke-width="(-?[\d.]+)"/g)].map(m => [m[1].trim().split(' ').map(p => p.split(',').map(Number)), Number(m[2])]);
    const seg = (p, a, b) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
        return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    };
    const r = claims.dotRadius, half = claims.penWidth / 2;
    const mins = { plate: Infinity, stroke: Infinity, hole: Infinity, dot: Infinity };
    for (const [x, y, dr] of dots) {
        assert.equal(dr, r, '凸点半径与声明不符');
        mins.plate = Math.min(mins.plate, Math.min(x - px, px + pw - x, y - py, py + ph - y) - r);
        for (const [points, w] of strokes) {
            assert.equal(w, claims.penWidth, '圆头笔宽与声明不符');
            for (let k = 0; k + 1 < points.length; k++)
                mins.stroke = Math.min(mins.stroke, seg([x, y], points[k], points[k + 1]) - (half + r));
        }
        for (const [hx, hy, hr] of holes)
            mins.hole = Math.min(mins.hole, Math.hypot(x - hx, y - hy) - (hr + r));
        for (const [qx, qy] of dots)
            if (qx !== x || qy !== y)
                mins.dot = Math.min(mins.dot, Math.hypot(x - qx, y - qy) - 2 * r);
    }
    for (const [key, got0] of Object.entries(mins)) {
        const got = got0 === Infinity ? null : got0, want = claims.clearances[key];
        if (want === null)
            assert.equal(got, null, `净空 ${key} 声明为空却测得 ${got}`);
        else
            assert.ok(Math.abs(got - want) < 2e-3, `净空 ${key}：图测 ${got} 与声明 ${want} 不符`);
        if (got !== null)
            assert.ok(got > 0, `净空 ${key} 非正`);
    }
    return claims;
}

// ABA 验收工单：A 有图样 {1,2}、{4,5}，B 先只给 {1,3}。
const base = {
    version: 1, text: 'ABA',
    curve: [[[40, 130], [150, 50], [270, 50], [380, 130]]],
    fontSize: 29, tracking: 3, margin: 12, blocks: [], offset: 0,
    tactile: {
        plate: { x: 0, y: -50, width: 440, height: 240 },
        penWidth: 2.4,
        dotRadius: 1.6,
        cell: { top: 2.2, row: 0.5, col: 0.5 },
        holes: [],
        patterns: { A: [[1, 2], [4, 5]], B: [[1, 3]] },
        review: [],
    },
};

export function accept() {
    // 掉零或一点的混读判定：{1,2}~{1,3} 共读 {1}；{1,2}~{3,6}、{4,5}~{1,3} 不混。
    assert.ok(confusable([1, 2], [1, 3]) && !confusable([1, 2], [3, 6]) && !confusable([4, 5], [1, 3]));

    // 场景一：都能装 → {1} 会把第一种 A 和 B 混在一起，须选第二种 A。
    const t1 = arrange(base).tactile;
    assert.equal(t1.status, 'signed');
    assert.deepEqual(t1.book.A, { candidate: 2, dots: [4, 5] });
    assert.deepEqual(t1.book.B, { candidate: 1, dots: [1, 3] });
    assert.equal(t1.placed.length, 6);
    const svg1 = plate(t1);
    assert.equal((svg1.match(/class="dot"/g) || []).length, 6);
    audit(svg1);

    // 一枚孔只挡住第二个 A 的第 5 点。
    const hole = { id: 'h1', at: t1.cells.find(c => c.index === 2).at[5], r: 1.2 };

    // 场景二：保留 B 的首选时整册应停签 —— 装下却读不准（A 候选2 被孔挡，候选1 与 B 共读 {1}）。
    const t2 = arrange({ ...base, tactile: { ...base.tactile, holes: [hole] } }).tactile;
    assert.equal(t2.status, 'unreadable');
    assert.equal(t2.statusLabel, '停签：装下却读不准');
    assert.ok(t2.returned.some(f => f.char === 'A' && f.candidate === 2 && f.index === 2 && f.dot === 5 && f.obstacle === '孔h1'));
    assert.ok(t2.confusions.some(c => c.chars.join('') === 'AB' && c.shared.join(',') === '1'));
    assert.ok(!plate(t2).includes('class="dot"'), '无解须保留原稿（不出凸点）');

    // 场景三：B 增 {3,6} 且这两点都能装 → 两个 A 都用首选。
    const t3 = arrange({ ...base, tactile: { ...base.tactile, holes: [hole], patterns: { A: [[1, 2], [4, 5]], B: [[1, 3], [3, 6]] } } }).tactile;
    assert.equal(t3.status, 'signed');
    assert.deepEqual(t3.book.A, { candidate: 1, dots: [1, 2] });
    assert.deepEqual(t3.book.B, { candidate: 2, dots: [3, 6] });
    assert.equal(t3.placed.filter(p => p.char === 'A').length, 4);
    assert.ok(t3.placed.filter(p => p.char === 'A').every(p => p.dot === 1 || p.dot === 2));
    audit(plate(t3));

    // 场景四：安装复核 —— 在任一 A 的格位测到 {6} 应能指出读成 B。
    for (const index of [0, 2]) {
        const rows = review(t3, [{ index, dots: [6] }]);
        assert.equal(rows[0].expect, 'A');
        assert.equal(rows[0].read, 'B');
        assert.equal(rows[0].status, '错字');
    }
    assert.equal(decode(t3.book, [6]), 'B');
    assert.equal(decode(t3.book, [1]), 'A');
    assert.equal(decode(t3.book, [1, 2]), 'A');
    assert.equal(decode(t3.book, [3, 6]), 'B');
    assert.equal(decode(t3.book, [2, 6]), null);
    assert.equal(decode(t3.book, []), null);

    // 场景五：孔挡光 B 的唯一图样 → 停签·装不下，与读不准区分。
    const cellB = t1.cells.find(c => c.index === 1);
    const plugs = [1, 3].map(d => ({ id: `h${d}`, at: cellB.at[d], r: 1.2 }));
    const t5 = arrange({ ...base, tactile: { ...base.tactile, holes: plugs } }).tactile;
    assert.equal(t5.status, 'no_fit');
    assert.equal(t5.statusLabel, '停签：装不下');
    assert.ok(t5.returned.some(f => f.char === 'B' && f.candidate === 1));

    console.log('tactile-accept | 场景一 A②B① | 场景二 停签·装下却读不准 | 场景三 A①B② | 场景四 {6}→读成 B（错字） | 场景五 停签·装不下');
}
