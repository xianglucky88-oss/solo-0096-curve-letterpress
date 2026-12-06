import { glyph } from './alphabet.js';
import { compose } from './composition.js';

const EPS = 1e-7;
const clampEps = (value, target = 1e-8) => Math.abs(value) <= target ? 0 : value;

export function characterWidth(char, size) {
    return glyph(char).width * size;
}

function mergeRanges(ranges) {
    const sorted = ranges.map(range => ({ low: Math.min(range.low, range.high), high: Math.max(range.low, range.high) })).sort((a, b) => a.low - b.low);
    const merged = [];
    for (const range of sorted) {
        const last = merged.at(-1);
        if (last && range.low <= last.high + 1e-7)
            last.high = Math.max(last.high, range.high);
        else
            merged.push({ ...range });
    }
    return merged.map(range => ({ low: clampEps(range.low), high: clampEps(range.high) }));
}

export function snapLock(lock, path) {
    const ranges = [];
    for (let edgeIndex = 0; edgeIndex < path.edges.length; edgeIndex++) {
        const edge = path.edges[edgeIndex];
        const [ax, ay] = edge.a;
        const [bx, by] = edge.b;
        const ux = bx - ax, uy = by - ay;
        const lengthSquared = ux * ux + uy * uy;
        if (!lengthSquared)
            continue;
        const wx = lock.x - ax, wy = lock.y - ay;
        const dot = wx * ux + wy * uy;
        const wSquared = wx * wx + wy * wy;
        const toleranceSquared = lock.tolerance * lock.tolerance;
        const discriminant = dot * dot - lengthSquared * (wSquared - toleranceSquared);
        if (discriminant < -1e-8)
            continue;
        const root = Math.sqrt(Math.max(0, discriminant));
        const rootLow = (dot - root) / lengthSquared;
        const rootHigh = (dot + root) / lengthSquared;
        const t0 = Math.max(0, rootLow);
        const t1 = Math.min(1, rootHigh);
        if (t0 > t1 + EPS)
            continue;
        ranges.push({
            low: edge.start + t0 * (edge.end - edge.start),
            high: edge.start + t1 * (edge.end - edge.start),
            edgeIndex,
        });
    }
    const mergedRanges = mergeRanges(ranges);
    const candidates = mergedRanges.map(range => {
        const s = (range.low + range.high) / 2;
        const located = locateOnEdge(path, s);
        return { s: range.low === range.high ? clampEps(range.low) : clampEps(s), low: range.low, high: range.high, point: located.point, distance: located.distance, edgeIndex: located.edgeIndex };
    });
    return candidates.sort((a, b) => a.s - b.s);
}

function locateOnEdge(path, travel) {
    const s = Math.max(0, Math.min(path.total, travel));
    const edge = path.edges.find(item => s >= item.start - EPS && s <= item.end + EPS) ?? path.edges.at(-1);
    const t = Math.max(0, Math.min(1, (s - edge.start) / (edge.end - edge.start)));
    return {
        point: [edge.a[0] + (edge.b[0] - edge.a[0]) * t, edge.a[1] + (edge.b[1] - edge.a[1]) * t],
        distance: 0,
        edgeIndex: path.edges.indexOf(edge),
    };
}

function intersectRanges(aLow, aHigh, bLow, bHigh) {
    const low = Math.max(aLow, bLow);
    const high = Math.min(aHigh, bHigh);
    return low <= high + EPS ? { low: clampEps(low), high: clampEps(high) } : null;
}

export function buildCenterDomains(spec, path, available, snappedLocks) {
    const locksByIndex = new Map(snappedLocks.map(lock => [lock.index, lock]));
    return spec.chars.map((char, index) => {
        const width = characterWidth(char, spec.size);
        const lock = locksByIndex.get(index);
        if (lock) {
            const ranges = lock.candidates.flatMap(candidate => candidate.high !== undefined ? [{ low: candidate.low ?? candidate.s, high: candidate.high ?? candidate.s, candidate }] : [{ low: candidate.s, high: candidate.s, candidate }]);
            const intervals = [];
            for (const range of ranges) {
                available.forEach(([a, b], span) => {
                    const centerRange = intersectRanges(range.low, range.high, a + width / 2, b - width / 2);
                    if (centerRange)
                        intervals.push({ ...centerRange, span, lockRange: range, candidate: range.candidate });
                });
            }
            return { width, intervals, locked: true, lock };
        }
        const intervals = [];
        available.forEach(([a, b], span) => {
            const low = a + width / 2;
            const high = b - width / 2;
            if (low <= high + EPS)
                intervals.push({ low: clampEps(low), high: clampEps(high), span });
        });
        return { width, intervals, locked: false, lock: null };
    });
}

function buildConstraints(spec, domains, pins) {
    const constraints = [];
    for (let i = 0; i < spec.chars.length - 1; i++) {
        const gap = (domains[i].width + domains[i + 1].width) / 2 + spec.tracking;
        constraints.push({ kind: 'min', u: i, v: i + 1, distance: gap, label: `相邻字 ${i + 1}–${i + 2} 最小字距` });
    }
    for (const pin of pins) {
        const u = Math.min(pin.a, pin.b);
        const v = Math.max(pin.a, pin.b);
        if (pin.min > 0)
            constraints.push({ kind: 'min', u, v, distance: pin.min, pin, label: `${pin.id} 中心距下限` });
        constraints.push({ kind: 'max', u, v, distance: pin.max, pin, label: `${pin.id} 中心距上限` });
    }
    return constraints;
}

function propagate(domains, constraints, fixed) {
    const n = domains.length;
    let low = domains.map(domain => domain.intervals.length ? Math.min(...domain.intervals.map(item => item.low)) : Infinity);
    let high = domains.map(domain => domain.intervals.length ? Math.max(...domain.intervals.map(item => item.high)) : -Infinity);
    for (let i = 0; i < n; i++) {
        if (fixed[i] !== null && fixed[i] !== undefined)
            low[i] = high[i] = fixed[i];
        if (!domains[i].intervals.length)
            return null;
    }

    for (let iteration = 0; iteration < 5000; iteration++) {
        let changed = false;
        const enforceFixed = () => {
            for (let i = 0; i < n; i++) {
                const value = fixed[i];
                if (value === null || value === undefined)
                    continue;
                if (low[i] > value + EPS || high[i] < value - EPS)
                    return false;
                if (Math.abs(low[i] - value) > EPS || Math.abs(high[i] - value) > EPS) {
                    low[i] = high[i] = value;
                    changed = true;
                }
            }
            return true;
        };
        if (!enforceFixed())
            return null;

        for (const constraint of constraints) {
            const { u, v, distance: d, kind } = constraint;
            if (kind === 'min') {
                // c_v - c_u >= d
                const nextLow = low[u] + d;
                if (nextLow > low[v] + EPS) { low[v] = nextLow; changed = true; }
                const nextHigh = high[v] - d;
                if (nextHigh < high[u] - EPS) { high[u] = nextHigh; changed = true; }
            }
            else {
                // c_v - c_u <= d
                const nextHigh = high[u] + d;
                if (nextHigh < high[v] - EPS) { high[v] = nextHigh; changed = true; }
                const nextLow = low[v] - d;
                if (nextLow > low[u] + EPS) { low[u] = nextLow; changed = true; }
            }
        }

        if (!enforceFixed())
            return null;
        for (let i = 0; i < n; i++) {
            if (low[i] > high[i] + EPS)
                return null;
        }
        if (!changed)
            break;
        if (iteration === 4999)
            return null;
    }
    return { low: low.map(value => clampEps(value, 1e-9)), high: high.map(value => clampEps(value, 1e-9)) };
}

function choicesFor(index, bounds, domains) {
    const domain = domains[index];
    const requiredLow = bounds.low[index];
    const allowedHigh = bounds.high[index];
    const choices = [];
    for (const interval of domain.intervals) {
        const value = Math.max(interval.low, requiredLow);
        if (value <= interval.high + EPS && value <= allowedHigh + EPS)
            choices.push(clampEps(Math.min(value, interval.high)));
    }
    choices.sort((a, b) => a - b);
    return choices.filter((value, i) => i === 0 || Math.abs(value - choices[i - 1]) > 1e-8);
}

function searchCenters(domains, constraints) {
    const n = domains.length;
    const fixed = Array(n).fill(null);

    function search(index) {
        if (index === n)
            return fixed.slice();
        const bounds = propagate(domains, constraints, fixed);
        if (!bounds)
            return null;
        for (const value of choicesFor(index, bounds, domains)) {
            fixed[index] = value;
            const nextBounds = propagate(domains, constraints, fixed);
            if (nextBounds) {
                const solution = search(index + 1);
                if (solution)
                    return solution;
            }
        }
        fixed[index] = null;
        return null;
    }

    return search(0);
}

export function placementsFromCenters(spec, domains, centers) {
    return spec.chars.map((char, index) => {
        const width = domains[index].width;
        const center = centers[index];
        const start = center - width / 2;
        const end = center + width / 2;
        const interval = domains[index].intervals.find(item => center >= item.low - EPS && center <= item.high + EPS);
        return { char, index, start: clampEps(start), end: clampEps(end), center: clampEps(center), span: interval?.span ?? 0, model: glyph(char) };
    });
}

function pinMeasurements(spec, centers, pins, snappedLocks) {
    const lockByIndex = new Map(snappedLocks.map(lock => [lock.index, lock]));
    return pins.map(pin => {
        const u = Math.min(pin.a, pin.b), v = Math.max(pin.a, pin.b);
        const actual = centers ? centers[v] - centers[u] : null;
        const leftLock = lockByIndex.get(u);
        const rightLock = lockByIndex.get(v);
        const candidateDistances = [];
        for (const a of leftLock?.candidates ?? [{ s: centers?.[u] }]) {
            for (const b of rightLock?.candidates ?? [{ s: centers?.[v] }]) {
                if (a?.s != null && b?.s != null)
                    candidateDistances.push(clampEps(Math.abs(b.s - a.s)));
            }
        }
        return {
            ...pin,
            actual: actual == null ? null : clampEps(actual),
            satisfied: actual == null ? false : actual >= pin.min - EPS && actual <= pin.max + EPS,
            candidateDistances: [...new Set(candidateDistances.map(value => value.toFixed(6)))].map(Number).sort((a, b) => a - b),
        };
    });
}

export function solveRelock(spec, path, available) {
    const snappedLocks = spec.locks.map(lock => ({ ...lock, candidates: snapLock(lock, path) }));
    const unsnapped = snappedLocks.filter(lock => lock.candidates.length === 0);
    const domains = buildCenterDomains(spec, path, available, snappedLocks);
    const constraints = buildConstraints(spec, domains, spec.pins);
    const centers = domains.every(domain => domain.intervals.length > 0) ? searchCenters(domains, constraints) : null;

    const ordinary = compose(spec.chars, spec.size, spec.tracking, available);
    const ordinaryFits = ordinary.overflow.length === 0;

    let lockOnlyCenters = null;
    let lockOnlyStatus = null;
    if (!centers) {
        const lockOnlyConstraints = buildConstraints(spec, domains, []);
        lockOnlyCenters = domains.every(domain => domain.intervals.length > 0) ? searchCenters(domains, lockOnlyConstraints) : null;
        lockOnlyStatus = lockOnlyCenters ? 'feasible' : 'infeasible';
    }

    let status;
    let diagnosis;
    if (centers) {
        status = 'solved';
        diagnosis = '锁点全部吸附，原文、字宽、最小字距、护边、禁排与双销范围均满足。';
    }
    else if (unsnapped.length) {
        status = 'hole-unmatched';
        diagnosis = '有旧孔在新中心线的容差内找不到可吸附弧长；请检查图纸坐标、坐标方向或定位误差。';
    }
    else if (lockOnlyCenters) {
        status = 'pin-conflict';
        diagnosis = '孔位可以吸附，按原字宽、最小字距、护边和禁排也能排字；但所有双销中心距范围无法同时满足。';
    }
    else if (!ordinaryFits) {
        status = 'layout-overflow';
        diagnosis = '旧孔均可吸附，但可用弧长不足以按原字宽和最小字距排完全部原文。';
    }
    else {
        status = 'lock-conflict';
        diagnosis = '旧孔虽能吸附，但锁点位置与字宽、最小字距、护边或禁排冲突；双销约束也未获得可行解。';
    }

    const activeCenters = centers ?? lockOnlyCenters ?? ordinary.placements.map(p => (p.start + p.end) / 2);
    const activePlacements = centers
        ? placementsFromCenters(spec, domains, centers)
        : lockOnlyCenters
            ? placementsFromCenters(spec, domains, lockOnlyCenters)
            : ordinary.placements;
    const pinChecks = pinMeasurements(spec, centers ?? lockOnlyCenters ?? null, spec.pins, snappedLocks);

    return {
        mode: 'relock',
        status,
        diagnosis,
        solved: Boolean(centers),
        centers: centers ?? null,
        placements: activePlacements,
        letters: [],
        locks: snappedLocks,
        pins: pinChecks,
        ordinary,
        ordinaryFits,
        lockOnlyCenters,
        lockOnlyStatus,
        unsnapped: unsnapped.map(lock => ({ index: lock.index, char: spec.chars[lock.index], x: lock.x, y: lock.y, tolerance: lock.tolerance })),
        selectionRule: '在全部可行方案中，按文字顺序选取各字中点弧长字典序最早的一套。',
    };
}
