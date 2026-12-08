#!/usr/bin/env node
// 双向双行循弧刻字工作流：
//   node tools/twoline.js [素材.json] [输出目录]
// 缺省读取 data/twoline-instance.json，写入 out/twoline/。
// 产出：solution.json（完整求解结果）、proof.md（校样站位表）、proof.svg（足笔宽字形校样）、
//       machine.json + machine.svg（每字并成的闭合外轮廓/内孔下刀区）、
//       machine-job-union.svg（整稿并集，重叠不重复切）；无解时只写报告并扣发清稿。

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeInstance, solveSpec } from '../domain/twoline.js';
import { buildProofSvg, buildProofMarkdown, buildMachineDraft } from '../domain/twoline-output.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const inputPath = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'data/twoline-instance.json');
const outDir = process.argv[3] ? resolve(process.argv[3]) : resolve(root, 'out/twoline');

const raw = JSON.parse(await readFile(inputPath, 'utf8'));
const spec = normalizeInstance(raw);
const solution = solveSpec(spec);
await mkdir(outDir, { recursive: true });

await writeFile(resolve(outDir, 'solution.json'), JSON.stringify(solution, null, 2) + '\n', 'utf8');
await writeFile(resolve(outDir, 'proof.md'), buildProofMarkdown(spec, solution), 'utf8');
await writeFile(resolve(outDir, 'proof.svg'), buildProofSvg(spec, solution), 'utf8');

if (solution.status === 'placed') {
    const machine = buildMachineDraft(spec, solution);
    await writeFile(resolve(outDir, 'machine.json'), JSON.stringify(machine.machineJson, null, 2) + '\n', 'utf8');
    await writeFile(resolve(outDir, 'machine.svg'), machine.machineSvg, 'utf8');
    await writeFile(resolve(outDir, 'machine-job-union.svg'), machine.jobUnionSvg, 'utf8');
    const nChars = machine.machineJson.characters.length;
    const nRegions = machine.machineJson.jobRegions.length;
    console.log(`已排全：L1 ${solution.placedCount.line1} 位 / L2 ${solution.placedCount.line2} 位；有刀痕字 ${nChars}；整稿并集下刀区 ${nRegions} 个。`);
    console.log(`最小两行外缘净空 ${solution.clearanceReport.minEdgeGap}（下限 ${solution.clearanceRequired}，余量 ${solution.clearanceReport.margin}）。`);
} else {
    await writeFile(resolve(outDir, 'no-clean-draft.md'), `# 无解扣清稿\n\n${solution.failure.message}\n\n详见 solution.json。\n`, 'utf8');
    console.log(`无解：${solution.failure.message}`);
}
console.log(`输入 ${inputPath}`);
console.log(`产物目录 ${outDir}`);
