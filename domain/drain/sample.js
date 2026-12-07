// 验收字：字高 20 的 O，水平正向轨道自 (0,22) 起，无留边和偏移。
// 底横笔 y=22，x 从 4 到 10.4；顶横笔 y=2，只在顶横笔中点固定。
const bottom = [[4, 22], [10.4, 22]];
const top = [[4, 2], [10.4, 2]];
const left = [[4, 2], [4, 22]];
const right = [[10.4, 2], [10.4, 22]];

const inject = [[7, 17]];
const forbid = [[9, 24]];

function base() {
    return {
        version: 1,
        strips: [{ label: 'O', points: [bottom, left, right, top] }],
        fixings: [[7.2, 2]],
        gaps: [
            { strip: 1, line: 1, from: [6.5, 22], to: [7.5, 22], cost: 2 },
            { strip: 1, line: 1, from: [8.75, 22], to: [9.25, 22], cost: 1 },
        ],
        maxCuts: 12,
        trial: {
            inject,
            exits: [[7, 24]],
            forbid,
            channels: [
                { points: [[7, 17], [9, 17]] },
                { points: [[9, 17], [9, 24]] },
                { points: [[7, 17], [7, 24]] },
            ],
        },
    };
}

export function drainSample(variant = 'standard') {
    const data = base();
    if (variant === 'endpoint') {
        // 较贵缺口左端移到 7：接触未取掉的端点，仍排不出去（无出路）。
        data.gaps[0] = { strip: 1, line: 1, from: [7, 22], to: [7.5, 22], cost: 2 };
    }
    if (variant === 'second-exit') {
        // (9,24) 改为另一个出板口；两处一起切仍留下无固定点的一段。
        data.trial.exits = [[7, 24], [9, 24]];
        data.trial.forbid = [];
    }
    return data;
}
