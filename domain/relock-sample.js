export function foldedReturnCurve() {
    return [
        [[0, 0], [0, 0], [20, 0], [20, 0]],
        [[20, 0], [20, 0], [0, 0], [0, 0]],
        [[0, 0], [0, 0], [30, 0], [30, 0]],
    ];
}

export function relockAcceptanceInput() {
    return {
        version: 1,
        text: 'III',
        curve: foldedReturnCurve(),
        fontSize: 10,
        tracking: 2,
        margin: 0,
        offset: 0,
        blocks: [],
        lockTolerance: 0,
        locks: [
            { id: 'OLD-HOLE-6', index: 0, x: 6, y: 0, tolerance: 0 },
            { id: 'OLD-HOLE-24', index: 2, x: 24, y: 0, tolerance: 0 },
        ],
        pins: [
            { id: 'DP-18', label: '双销字模 III', a: 0, b: 2, min: 18, max: 18 },
        ],
    };
}

export function relockBlockedAcceptanceInput() {
    return {
        ...relockAcceptanceInput(),
        blocks: [[44, 48]],
    };
}
