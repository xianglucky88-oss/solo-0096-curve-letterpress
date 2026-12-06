import { finite, sequence, revision, requireThat } from './guard.js';
import { glyph } from './alphabet.js';
import { readLockWorkOrder } from './lock-spec.js';

const firstDefined = (...values) => values.find(value => value !== undefined && value !== null);

function normalizeSource(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return raw;
    return {
        ...raw,
        version: firstDefined(raw.version, raw['版本']),
        text: firstDefined(raw.text, raw['原文'], raw['文字'], raw['文本']),
        curve: firstDefined(raw.curve, raw.centerline, raw.centerLine, raw.centerCurve, raw.pathCurve, raw['中心线'], raw['中心曲线'], raw['曲线路径']),
        blocks: firstDefined(raw.blocks, raw['禁排'], raw['禁排区间'], raw['禁止区间'], raw['禁排区']),
        fontSize: firstDefined(raw.fontSize, raw.font_size, raw['字高'], raw['字号']),
        tracking: firstDefined(raw.tracking, raw.letterSpacing, raw['字距'], raw['最小字距']),
        margin: firstDefined(raw.margin, raw.edgeMargin, raw['护边'], raw['端护边']),
        offset: firstDefined(raw.offset, raw.normalOffset, raw.baselineOffset, raw['偏移'], raw['法向偏移'], raw['基线偏移']),
        locks: firstDefined(raw.locks, raw.lockPoints, raw.holes, raw.anchors, raw['锁点'], raw['旧孔'], raw['打孔锁点']),
        pins: firstDefined(raw.pins, raw.dualPins, raw.doublePins, raw.pinTemplates, raw.dualPinTemplates, raw['双销字模'], raw['双销'], raw['销模']),
        lockTolerance: firstDefined(raw.lockTolerance, raw.positionTolerance, raw.tolerance, raw['定位误差'], raw['误差']),
        workOrder: firstDefined(raw.workOrder, raw['工单'], raw['工单记录']),
    };
}

export function input(inputValue) {
    const raw = normalizeSource(inputValue);
    revision(raw);
    requireThat(typeof raw.text === 'string' && raw.text.trim() && [...raw.text].length <= 180, '输入 1–180 个可排字符。');
    const chars = [...raw.text];
    requireThat(chars.every(glyph), '只接受字库内的大写字母、空格、斜杠、连字符和点。');
    const pairs = (p, min, max, label) => sequence(p, 2, 2, label).map(v => finite(v, min, max, label));
    const curves = sequence(raw.curve, 1, 12, '连续曲线').map(curve => sequence(curve, 4, 4, '控制点').map(p => pairs(p, -2000, 2000, '坐标')));
    requireThat(curves.every((c, i) => !i || c[0].every((v, j) => v === curves[i - 1][3][j])), '各曲线段须首尾相接。');
    const blocks = sequence(raw.blocks, 0, 30, '禁排区间').map(p => pairs(p, 0, 24000, '区间'));
    requireThat(blocks.every(([a, b]) => a < b), '禁排区间的结束须晚于起点。');
    const workOrder = readLockWorkOrder(raw, chars.length);
    if (workOrder.lockMode) {
        requireThat(workOrder.locks.length > 0, '改中心线锁孔排字须登记按原序号和图纸坐标给出的锁点。');
        requireThat(workOrder.pins.length > 0, '工单记录须至少包含一组双销字模及其两字序号和沿新线中心距范围。');
    }
    return { chars, curves, blocks, size: finite(raw.fontSize, 4, 160, '字高'), tracking: finite(raw.tracking, 0, 30, '字距'), margin: finite(raw.margin, 0, 400, '护边'), offset: finite(raw.offset, -100, 100, '基线偏移'), ...workOrder };
}
