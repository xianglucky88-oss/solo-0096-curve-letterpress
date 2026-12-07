import { number, svgFile, jsonFile } from '../format.js';
import { candidateSvg, cuttingSvg, trialSvg } from './draw.js';

const gapRows = result => result.model.gaps.map(g => [
    `#${g.code}`,
    `${g.strip + 1}-${g.line + 1}`,
    g.from.join(','),
    g.to.join(','),
    number(g.length),
    g.cost,
    result.selected.includes(g.id) ? '选切' : '保留',
    result.model.forbiddenByFixing.includes(g.id) ? '固定点禁切' : '',
]);

export const drainViews = [
    ['drain-candidate', '缺口候选', (r) => ({
        art: candidateSvg(r),
        metrics: [['挡水条', r.model.strips.length], ['候选缺口', r.model.gaps.length], ['材料固定点', r.model.fixings.length]],
        columns: ['候选', '条-笔道', '原笔道起', '原笔道止', '开口长', '代价', '处置', '备注'],
        rows: gapRows(r),
        description: '排水加工只准在候选处切口；固定点所在开区间禁切。',
    })],
    ['drain-cut', '实切方案', (r) => ({
        art: cuttingSvg(r),
        metrics: [['求解状态', r.status === 'solved' ? '有解' : '无解'], ['实切缺口数', r.selected.length], ['总代价', r.totalCost ?? '—'], ['缺口上限', r.model.maxCuts]],
        columns: ['候选', '条-笔道', '起点', '终点', '代价'],
        rows: r.chosen.map(g => [`#${g.code}`, `${g.strip + 1}-${g.line + 1}`, g.from.join(','), g.to.join(','), g.cost]),
        files: r.status === 'solved' ? [svgFile('drain-cutting', cuttingSvg(r).svg, '下载实切稿 SVG'), jsonFile('drain-cutting', { selected: r.selected.map(id => r.model.gaps[id].code), totalCost: r.totalCost }, '下载实切 JSON')] : [],
        description: r.status === 'solved' ? '合规最小总代价方案；只移除对应笔道开区间，端点保留。' : `无解：${r.reasons.map(x => x.label).join('、') || '无合规方案'}。`,
    })],
    ['drain-trial', '试水核对', (r, o) => {
        const index = Math.max(0, Math.min((o.inject ?? 0), r.model.trial.inject.length - 1));
        const flood = r.trial?.floods[index];
        return {
            art: trialSvg(r, index),
            metrics: [
                ['注水点', flood ? flood.start.join(',') : '—'],
                ['到达出板口', flood?.reachesExit ? '是' : '否'],
                ['触及禁区', flood?.touchesForbidden ? '是' : '否'],
                ['该点合规', flood?.ok ? '通过' : '不通过'],
            ],
            columns: ['试水槽', '起点', '终点', '状态'],
            rows: (r.trial?.evaluated ?? []).map(c => [`#${c.id + 1}`, c.from.join(','), c.to.join(','), c.blocked ? '阻塞' : '通畅']),
            description: '整槽不碰余条才通，端点或折角接触也堵；每个注水点分别向所有通畅下游流。',
        };
    }],
    ['drain-component', '余条固定', (r) => ({
        metrics: [['连通部分', r.groups.length], ['含固定点', r.fixings.filter(f => f.hasFix).length], ['缺固定点', r.fixings.filter(f => !f.hasFix).length]],
        columns: ['连通部分', '余条片段', '固定点'],
        rows: r.fixings.map((f, i) => [i + 1, f.parts.length, f.hasFix ? '有' : '无（违规）']),
        description: '余条按实交接合，每个连通部分须有固定点，固定点不得切掉。',
    })],
].map(([id, label, read]) => ({ id, label, read: (r, o = {}) => ({ art: cuttingSvg(r), ...read(r, o) }) }));
