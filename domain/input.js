import { finite, sequence, revision, requireThat } from './guard.js';
import { glyph } from './alphabet.js';
import { tactileOrder } from './tactile.js';
export function input(raw) {
    revision(raw);
    requireThat(typeof raw.text === 'string' && raw.text.trim() && [...raw.text].length <= 180, '输入 1–180 个可排字符。');
    const chars = [...raw.text];
    requireThat(chars.every(glyph), '只接受字库内的大写字母、空格、斜杠、连字符和点。');
    const pairs = (p, min, max, label) => sequence(p, 2, 2, label).map(v => finite(v, min, max, label));
    const curves = sequence(raw.curve, 1, 12, '连续曲线').map(curve => sequence(curve, 4, 4, '控制点').map(p => pairs(p, -2000, 2000, '坐标')));
    requireThat(curves.every((c, i) => !i || c[0].every((v, j) => v === curves[i - 1][3][j])), '各曲线段须首尾相接。');
    const blocks = sequence(raw.blocks, 0, 30, '禁排区间').map(p => pairs(p, 0, 24000, '区间'));
    requireThat(blocks.every(([a, b]) => a < b), '禁排区间的结束须晚于起点。');
    return { chars, curves, blocks, size: finite(raw.fontSize, 4, 160, '字高'), tracking: finite(raw.tracking, 0, 30, '字距'), margin: finite(raw.margin, 0, 400, '护边'), offset: finite(raw.offset, -100, 100, '基线偏移'), tactile: raw.tactile == null ? null : tactileOrder(raw.tactile, chars) };
}
