// 生成随仓库附带的双向双行示例素材 data/twoline-instance.json。
// 候选中心按图纸方向在曲线上的指定弧长位置量取（经 arclength/locate 求坐标），
// 保证候选点确实落在开放连续曲线上。
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arclength, locate } from '../domain/arclength.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const l1Curve = [
    [[40, 170], [120, 55], [250, 40], [370, 80]],
    [[370, 80], [470, 120], [560, 100], [660, 150]],
];
// L2 曲线在中部向右上拱起，与 L1 右段靠近，形成需要两行净空合选的局部。
const l2Curve = [
    [[50, 268], [130, 150], [260, 132], [372, 150]],
    [[372, 150], [470, 160], [580, 196], [650, 246]],
];

const l1Path = arclength(l1Curve);
const l2Path = arclength(l2Curve);
console.log('L1 total', l1Path.total.toFixed(2), 'edges', l1Path.edges.length);
console.log('L2 total', l2Path.total.toFixed(2), 'edges', l2Path.edges.length);

// 站位弧长（图纸方向 s，升序量取）。刻意包含落在禁排区、护边区与密集间隙中的诱饵站位。
// L2 反读时阅读早序为 s 降序；前 8 个舒适槽位约每 32 弧长一个，末端 S23 被护边拒绝。
const l1StationS = [14, 34, 62, 92, 122, 152, 182, 212, 242, 272, 302, 330, 348, 366, 392, 424, 456, 488, 520, 552, 584, 612, 636, 650];
const l2StationS = [16, 40, 70, 100, 130, 160, 190, 220, 248, 268, 288, 312, 344, 372, 396, 428, 460, 492, 524, 556, 588, 622, 640];

const stationsOf = (path, ss) => ss.map(s => {
    const p = locate(path, Math.max(0, Math.min(path.total, s))).point;
    return [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
});

const instance = {
    version: 2,
    kind: 'arc-two-line-engraving',
    diameter: 6,
    clearance: 6,
    note: '双向双行循弧刻字示例：L1 正读 12 字符（含两空格，达字符上限），L2 反读 8 字符；候选中心按图纸方向量取。C=6 时 L2 末字 E 的最早站位 S15 因与 L1 笔画外缘净空不足被跳过，改择 S14。',
    lines: [
        {
            id: 'L1',
            curve: l1Curve,
            direction: 'forward',
            text: 'ARC TYPE SET',
            fontSize: 26,
            tracking: 4,
            margin: 20,
            offset: 22,
            blocks: [[330, 372]],
            stations: stationsOf(l1Path, l1StationS),
        },
        {
            id: 'L2',
            curve: l2Curve,
            direction: 'reverse',
            text: 'CUT LINE',
            fontSize: 26,
            tracking: 4,
            margin: 20,
            offset: 28,
            blocks: [[248, 290]],
            stations: stationsOf(l2Path, l2StationS),
        },
    ],
};

await mkdir(resolve(root, 'data'), { recursive: true });
const out = resolve(root, 'data/twoline-instance.json');
await writeFile(out, JSON.stringify(instance, null, 2) + '\n', 'utf8');
console.log('wrote', out, 'L1 stations', instance.lines[0].stations.length, 'L2 stations', instance.lines[1].stations.length);
console.log('L1 stations:', JSON.stringify(instance.lines[0].stations));
console.log('L2 stations:', JSON.stringify(instance.lines[1].stations));
