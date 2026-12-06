import { finite, requireThat } from './guard.js';

const number = value => typeof value === 'number' && Number.isFinite(value);

function pick(source, keys) {
    for (const key of keys)
        if (source?.[key] !== undefined && source[key] !== null)
            return source[key];
    return undefined;
}

function readPoint(value, label) {
    if (Array.isArray(value) && value.length >= 2)
        return [value[0], value[1]];
    if (value && typeof value === 'object' && number(value.x) && number(value.y))
        return [value.x, value.y];
    throw new Error(`${label}须为 [x, y] 图纸坐标。`);
}

export function normalizeLock(input, index, charsLength, globalTolerance) {
    let source = input;
    let order = index;
    let pointValue;
    let toleranceValue;

    if (Array.isArray(input)) {
        if (input.length < 3)
            throw new Error(`第 ${index + 1} 个锁点须为 [字序号, x, y] 或 [字序号, [x, y], 误差]。`);
        order = input[0];
        if (Array.isArray(input[1])) {
            pointValue = input[1];
            toleranceValue = input[2];
        }
        else {
            pointValue = [input[1], input[2]];
            toleranceValue = input[3];
        }
    }
    else {
        order = pick(input, ['index', 'charIndex', 'characterIndex', 'order', 'sequence', 'char', '原序号', '字序号']);
        pointValue = pick(input, ['point', 'coordinate', 'xy', 'position', '坐标', '图纸坐标']) ?? [input.x, input.y];
        toleranceValue = pick(input, ['tolerance', 'error', 'maxError', 'positionTolerance', '定位误差', '误差']);
    }

    requireThat(Number.isInteger(order), `第 ${index + 1} 个锁点的原字序号须为整数。`);
    requireThat(order >= 0 && order < charsLength, `锁点字序号 ${order + 1} 超出原文 1–${charsLength} 的范围。`);
    const [x, y] = readPoint(pointValue, `第 ${index + 1} 个锁点`);
    finite(x, -20000, 20000, '锁点横坐标');
    finite(y, -20000, 20000, '锁点纵坐标');
    const tolerance = toleranceValue === undefined ? globalTolerance : finite(toleranceValue, 0, 1000, '锁点定位误差');
    return { index: order, x, y, tolerance, id: source?.id ?? `LOCK-${order + 1}`, label: source?.label ?? `第 ${order + 1} 字旧孔` };
}

export function normalizePin(input, index, charsLength) {
    let a;
    let b;
    let minValue;
    let maxValue;
    let id = `DP-${String(index + 1).padStart(2, '0')}`;
    let label = `双销字模 ${index + 1}`;

    if (Array.isArray(input)) {
        if (input.length < 3)
            throw new Error(`第 ${index + 1} 组双销字模须给出两个字序号和中心距范围。`);
        [a, b] = input;
        if (Array.isArray(input[2])) {
            [minValue, maxValue] = input[2];
        }
        else if (input.length >= 4) {
            minValue = input[2];
            maxValue = input[3];
        }
        else {
            minValue = maxValue = input[2];
        }
    }
    else {
        a = pick(input, ['a', 'from', 'first', 'left', 'charA', 'indexA', 'firstIndex', '第一字序号', '首字序号', '字序号一']);
        b = pick(input, ['b', 'to', 'second', 'right', 'charB', 'indexB', 'secondIndex', '第二字序号', '末字序号', '字序号二']);
        const range = pick(input, ['range', 'distanceRange', 'centerRange', 'centerDistanceRange', '中心距范围', '销距范围']);
        if (Array.isArray(range))
            [minValue, maxValue] = range;
        else {
            minValue = pick(input, ['min', 'minDistance', 'minimum', 'centerMin', 'minCenterDistance', '最小中心距', '中心距下限', '下限']);
            maxValue = pick(input, ['max', 'maxDistance', 'maximum', 'centerMax', 'maxCenterDistance', '最大中心距', '中心距上限', '上限']);
            const distance = pick(input, ['distance', 'centerDistance', 'spacing', 'pinDistance', '中心距', '销距']);
            if (minValue === undefined)
                minValue = distance;
            if (maxValue === undefined)
                maxValue = distance;
        }
        id = pick(input, ['id', 'code', 'templateId', 'name']) ?? id;
        label = pick(input, ['label', 'name', 'title']) ?? label;
    }

    requireThat(Number.isInteger(a) && Number.isInteger(b), `第 ${index + 1} 组双销字模的两个字序号须为整数。`);
    requireThat(a >= 0 && a < charsLength && b >= 0 && b < charsLength, `第 ${index + 1} 组双销字模的字序号超出原文范围。`);
    requireThat(a !== b, `第 ${index + 1} 组双销字模须对应两个不同字。`);
    const min = finite(minValue, 0, 100000, '双销中心距下限');
    const max = finite(maxValue, 0, 100000, '双销中心距上限');
    requireThat(min <= max + 1e-9, `第 ${index + 1} 组双销字模的中心距下限不能大于上限。`);
    return { id: String(id), label: String(label), a, b, min, max };
}

export function readLockWorkOrder(raw, charsLength) {
    const rawWorkOrder = raw.workOrder && typeof raw.workOrder === 'object' && !Array.isArray(raw.workOrder) ? raw.workOrder : {};
    const workOrder = {
        locks: rawWorkOrder.locks ?? rawWorkOrder.lockPoints ?? rawWorkOrder['锁点'] ?? rawWorkOrder['旧孔'],
        pins: rawWorkOrder.pins ?? rawWorkOrder.dualPins ?? rawWorkOrder.pinTemplates ?? rawWorkOrder['双销字模'] ?? rawWorkOrder['双销'],
        lockTolerance: rawWorkOrder.lockTolerance ?? rawWorkOrder.tolerance ?? rawWorkOrder['定位误差'] ?? rawWorkOrder['误差'],
    };
    const locksSource = pick(raw, ['locks', 'lockPoints', 'holes', 'anchors', 'lockedPoints', '锁点', '旧孔'])
        ?? workOrder.locks;
    const pinsSource = pick(raw, ['pins', 'dualPins', 'doublePins', 'pinTemplates', 'dualPinTemplates', 'doublePinTemplates', 'pinWorkOrders', '双销字模', '双销'])
        ?? workOrder.pins;
    const globalTolerance = finite(
        pick(raw, ['lockTolerance', 'positionTolerance', 'tolerance', 'maxPositionError', '定位误差', '误差'])
        ?? workOrder.lockTolerance
        ?? 0, 0, 1000, '定位误差'
    );

    const locks = Array.isArray(locksSource)
        ? locksSource.map((item, i) => normalizeLock(item, i, charsLength, globalTolerance))
        : [];
    const pins = Array.isArray(pinsSource)
        ? pinsSource.map((item, i) => normalizePin(item, i, charsLength))
        : [];

    const lockIndices = new Set(locks.map(lock => lock.index));
    requireThat(lockIndices.size === locks.length, '同一个原字序号不能重复登记锁点。');
    return { locks, pins, lockTolerance: globalTolerance, lockMode: locks.length > 0 || pins.length > 0 };
}
