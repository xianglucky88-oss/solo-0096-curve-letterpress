import { requireThat, finite, integer, sequence } from './guard.js';
import { transform } from './vector.js';

const EPS = 1e-9;
// 两列三行点阵：点号沿原阵方向，左列自上而下 1/2/3，右列 4/5/6。
const SIDES = { 1: [-1, 0], 2: [-1, 1], 3: [-1, 2], 4: [1, 0], 5: [1, 1], 6: [1, 2] };
const round4 = value => Math.round(value * 1e4) / 1e4;

// ---------- 触读工单 ----------

export function tactileOrder(raw, chars) {
    requireThat(raw && typeof raw === 'object', '触读工单须为对象。');
    const plateRaw = raw.plate ?? {};
    const plate = {
        x: finite(plateRaw.x ?? 0, -2000, 2000, '板面左边'),
        y: finite(plateRaw.y ?? 0, -2000, 2000, '板面上边'),
        width: finite(plateRaw.width, 1, 4000, '板面宽'),
        height: finite(plateRaw.height, 1, 4000, '板面高'),
    };
    const penWidth = finite(raw.penWidth, 0.1, 20, '圆头笔宽');
    const dotRadius = finite(raw.dotRadius, 0.2, 20, '凸点半径');
    const cellRaw = raw.cell ?? {};
    const cell = {
        top: finite(cellRaw.top, -6, 6, '点阵首行距'),
        row: finite(cellRaw.row, 0.1, 3, '点阵行距'),
        col: finite(cellRaw.col, 0.1, 3, '点阵列距'),
    };
    const holes = sequence(raw.holes ?? [], 0, 20, '孔禁区').map((h, i) => ({
        id: h.id ?? `h${i + 1}`,
        at: sequence(h.at, 2, 2, '孔心').map(v => finite(v, -4000, 4000, '孔心')),
        r: finite(h.r, 0.1, 100, '孔半径'),
    }));
    const patterns = {};
    for (const ch of [...new Set(chars.filter(c => c !== ' '))]) {
        const list = sequence(raw.patterns?.[ch], 1, 4, `字 '${ch}' 的图样`);
        patterns[ch] = list.map((p, k) => {
            const dots = sequence(p, 2, 6, `字 '${ch}' 图样${k + 1}`);
            requireThat(dots.every(d => Number.isInteger(d) && d >= 1 && d <= 6) && new Set(dots).size === dots.length, `字 '${ch}' 图样${k + 1} 须为 1–6 的不重复点号，且至少两点。`);
            return [...dots];
        });
    }
    const review = sequence(raw.review ?? [], 0, 60, '实测点号').map(m => {
        const index = integer(m.index, 0, chars.length - 1, '实测字位');
        const dots = sequence(m.dots, 0, 6, '实测点号').map(d => integer(d, 1, 6, '实测点号'));
        requireThat(new Set(dots).size === dots.length, '实测点号不得重复。');
        return { index, dots };
    });
    return { plate, penWidth, dotRadius, cell, holes, patterns, review };
}

// ---------- 点阵几何（各阵随字切向法向摆放） ----------

export function dotLocal(cell, dot) {
    const [side, row] = SIDES[dot];
    return [side * cell.col / 2, -(cell.top - row * cell.row)];
}
export function dotAt(letter, cell, dot, size) {
    return transform(dotLocal(cell, dot), letter.anchor, letter.angle, size);
}
function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// ---------- 装配：装得下且读得准才签整册 ----------

export function equip(spec, letters) {
    const order = spec.tactile, size = spec.size;
    const strokes = letters.flatMap(l => l.lines.map((points, k) => ({ label: `笔道·字位${l.index + 1}-${k + 1}`, points })));
    const cells = letters.filter(l => l.char !== ' ').map(l => ({
        index: l.index, char: l.char,
        at: Object.fromEntries(Object.keys(SIDES).map(d => [d, dotAt(l, order.cell, Number(d), size)])),
    }));
    const chars = [...new Set(cells.map(c => c.char))];
    const fit = {}, returned = [];
    for (const ch of chars) {
        fit[ch] = [];
        order.patterns[ch].forEach((pattern, ci) => {
            const fails = cells.filter(c => c.char === ch).flatMap(cell => fitPattern(order, strokes, cell, pattern));
            if (fails.length)
                returned.push(...fails.map(f => ({ char: ch, candidate: ci + 1, ...f })));
            else
                fit[ch].push(ci);
        });
    }
    const base = { order, cells, strokes, returned };
    if (chars.some(ch => !fit[ch].length))
        return { ...base, status: 'no_fit', statusLabel: '停签：装不下', book: null, placed: [], clearances: null, confusions: [] };
    const assign = solve(order, cells, chars, fit, true);
    if (!assign) {
        const readable = !!solve(order, cells, chars, fit, false);
        return {
            ...base,
            status: readable ? 'unreadable' : 'no_fit',
            statusLabel: readable ? '停签：装下却读不准' : '停签：装不下',
            book: null, placed: [], clearances: null,
            confusions: readable ? confusions(order, chars, fit) : [],
        };
    }
    const book = Object.fromEntries([...assign].map(([ch, ci]) => [ch, { candidate: ci + 1, dots: order.patterns[ch][ci] }]));
    const placed = cells.flatMap(c => book[c.char].dots.map(dot => ({ index: c.index, char: c.char, dot, at: c.at[dot] })));
    return { ...base, status: 'signed', statusLabel: '签发', book, placed, clearances: measure(order, strokes, placed.map(p => p.at)), confusions: [] };
}

// 单格位单图样的装入检查：整圆在板内，不碰笔道、孔禁区与同格凸点。
function fitPattern(order, strokes, cell, pattern) {
    const { plate, penWidth, dotRadius, holes } = order;
    const fails = [], pts = pattern.map(dot => ({ dot, at: cell.at[dot] }));
    for (const { dot, at } of pts) {
        const edge = Math.min(at[0] - plate.x, plate.x + plate.width - at[0], at[1] - plate.y, plate.y + plate.height - at[1]) - dotRadius;
        if (edge < -EPS)
            fails.push({ index: cell.index, dot, obstacle: '板边', clearance: round4(edge) });
        for (const s of strokes) {
            for (let k = 0; k + 1 < s.points.length; k++) {
                const cl = segDist(at, s.points[k], s.points[k + 1]) - (penWidth / 2 + dotRadius);
                if (cl <= EPS) {
                    fails.push({ index: cell.index, dot, obstacle: s.label, clearance: round4(cl) });
                    break;
                }
            }
        }
        for (const h of holes) {
            const cl = Math.hypot(at[0] - h.at[0], at[1] - h.at[1]) - (h.r + dotRadius);
            if (cl <= EPS)
                fails.push({ index: cell.index, dot, obstacle: `孔${h.id}`, clearance: round4(cl) });
        }
    }
    for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
            const cl = Math.hypot(pts[i].at[0] - pts[j].at[0], pts[i].at[1] - pts[j].at[1]) - 2 * dotRadius;
            if (cl <= EPS)
                fails.push({ index: cell.index, dot: pts[i].dot, obstacle: `点${pts[j].dot}相碰`, clearance: round4(cl) });
        }
    return fails;
}

// 按字符首次出现次序比候选号，字典序最小即最优整册；同字各处共用一码。
function solve(order, cells, chars, fit, useConfusion) {
    const diameter = 2 * order.dotRadius;
    const selfClear = pts => {
        for (let i = 0; i < pts.length; i++)
            for (let j = i + 1; j < pts.length; j++)
                if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) - diameter <= EPS)
                    return false;
        return true;
    };
    const placed = [], assign = new Map();
    const rec = k => {
        if (k === chars.length)
            return true;
        const ch = chars[k];
        for (const ci of fit[ch]) {
            const pattern = order.patterns[ch][ci];
            const pts = cells.filter(c => c.char === ch).flatMap(c => pattern.map(d => c.at[d]));
            if (!selfClear(pts) || placed.some(p => pts.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) - diameter <= EPS)))
                continue;
            if (useConfusion && [...assign].some(([och, oci]) => confusable(order.patterns[och][oci], pattern)))
                continue;
            assign.set(ch, ci);
            placed.push(...pts);
            if (rec(k + 1))
                return true;
            assign.delete(ch);
            placed.length -= pts.length;
        }
        return false;
    };
    return rec(0) ? assign : null;
}

// 掉零或一点的归约集合有交集即混读：|p∩q| ≥ max(|p|,|q|) − 1。
export function confusable(p, q) {
    return p.filter(d => q.includes(d)).length >= Math.max(p.length, q.length) - 1;
}
function reductions(p) {
    return [p, ...p.map(d => p.filter(x => x !== d))].map(s => [...s].sort((a, b) => a - b).join(','));
}
function confusions(order, chars, fit) {
    const out = [];
    for (let i = 0; i < chars.length; i++)
        for (let j = i + 1; j < chars.length; j++)
            for (const ci of fit[chars[i]])
                for (const cj of fit[chars[j]]) {
                    const p = order.patterns[chars[i]][ci], q = order.patterns[chars[j]][cj];
                    if (!confusable(p, q))
                        continue;
                    const shared = reductions(p).find(r => reductions(q).includes(r));
                    out.push({ chars: [chars[i], chars[j]], candidates: [ci + 1, cj + 1], patterns: [p, q], shared: shared ? shared.split(',').map(Number) : [] });
                }
    return out;
}

// 净空：板边、笔道、孔禁区、凸点间距的最小余量。
function measure(order, strokes, pts) {
    const { plate, penWidth, dotRadius, holes } = order, half = penWidth / 2;
    const best = { plate: Infinity, stroke: Infinity, hole: Infinity, dot: Infinity };
    for (const at of pts) {
        best.plate = Math.min(best.plate, Math.min(at[0] - plate.x, plate.x + plate.width - at[0], at[1] - plate.y, plate.y + plate.height - at[1]) - dotRadius);
        for (const s of strokes)
            for (let k = 0; k + 1 < s.points.length; k++)
                best.stroke = Math.min(best.stroke, segDist(at, s.points[k], s.points[k + 1]) - (half + dotRadius));
        for (const h of holes)
            best.hole = Math.min(best.hole, Math.hypot(at[0] - h.at[0], at[1] - h.at[1]) - (h.r + dotRadius));
        for (const q of pts)
            if (q !== at)
                best.dot = Math.min(best.dot, Math.hypot(at[0] - q[0], at[1] - q[1]) - 2 * dotRadius);
    }
    return Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v === Infinity ? null : round4(v)]));
}

// ---------- 安装复核：实测点号只按已签整册读，不凭原稿猜 ----------

export function decode(book, dots) {
    const measured = new Set(dots);
    const hits = Object.entries(book ?? {}).filter(([, v]) => v.dots.length - measured.size <= 1 && [...measured].every(d => v.dots.includes(d)));
    return hits.length === 1 ? hits[0][0] : null;
}
export function review(tactile, measurements) {
    const cells = new Map(tactile.cells.map(c => [c.index, c]));
    return measurements.map(({ index, dots }) => {
        const cell = cells.get(index), sorted = [...dots].sort((a, b) => a - b);
        if (!cell)
            return { index, expect: null, dots: sorted, read: null, status: '无格位' };
        const read = tactile.status === 'signed' ? decode(tactile.book, dots) : null;
        return { index, expect: cell.char, dots: sorted, read, status: read === null ? '不可读' : read === cell.char ? '正确' : '错字' };
    });
}
