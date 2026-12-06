import { proof } from './proof.js';
import { hit } from './hit.js';
import { relockProof } from './relock-proof.js';
import { number, svgFile } from './format.js';
const relockStatusLabels = {
    solved: '有可行解',
    'hole-unmatched': '孔位不能吸附',
    'pin-conflict': '能排字但双销不合',
    'layout-overflow': '可用弧长不足',
    'lock-conflict': '锁点与排版约束冲突',
};
function approvalFiles(state) {
    return (state?.approvals ?? []).map(record => svgFile(record.fileName, record.svg, `下载获批清稿 · ${record.fileName}`));
}
export const views = [
    ['curve', '曲线路径', r => ({ metrics: [['贝塞尔曲线段', r.spec.curves.length], ['折线边数', r.path.edges.length]], columns: ['段', '首控制点', '末控制点'], rows: r.spec.curves.map((p, i) => [i + 1, p[0].join(','), p[3].join(',')]) })],
    ['length', '弧长坐标', r => ({ metrics: [['展开长度', number(r.path.total)]], columns: ['折线边', '距起点', '终止弧长'], rows: r.path.edges.slice(0, 100).map((e, i) => [i + 1, number(e.start), number(e.end)]) })],
    ['glyphs', '字形轮廓', r => ({ columns: ['字形', '线条数', '基线角度'], rows: r.letters.map(p => [p.char, p.lines.length, number(p.angle * 180 / Math.PI)]) })],
    ['layout', '字距布局', r => ({ metrics: [['排入字符', r.letters.length], ['额外字距', r.spec.tracking]], columns: ['字符', '起点', '末端', '区间'], rows: r.letters.map(p => [p.char, number(p.start), number(p.end), p.span + 1]) })],
    ['blocks', '禁排区间', r => ({ columns: ['可用段', '起始弧长', '终止弧长'], rows: r.available.map(([a, b], i) => [i + 1, number(a), number(b)]) })],
    ['margin', '护边与基线', r => ({ metrics: [['每端护边', r.spec.margin], ['有效段', r.available.length], ['法线偏移', r.spec.offset]] })],
    ['overflow', '溢出报告', r => ({ metrics: [['首个未排字符位', r.layout.skipAt === null ? '无' : r.layout.skipAt + 1], ['未排字符数', r.layout.overflow.length]], description: r.layout.overflow.join('') || '所有字符均已排入。' })],
    ['hit', '单字定位', (r, o) => {
            const selected = r.letters.find(p => p.index === o.index && p.lines.length) ?? r.letters.find(p => p.lines.length);
            const located = selected ? hit(selected.lines[0][0], r.letters) : null;
            return { art: proof(r, { selected: selected?.index }), metrics: [['所选字符', selected?.char], ['该坐标触及字符位', located ? located.index + 1 : '无']] };
        }],
    ['proof', '布局诊样', r => ({ metrics: [['弧段', r.available.length], ['显示轮廓', r.letters.filter(l => l.lines.length).length]], description: '绿色为可排弧段，灰色包含护边与禁止占用的区间。' })],
    ['relock', '改线锁孔', (r, o = {}, state = {}) => {
            const relock = r.relock;
            if (!relock)
                return {
                    art: proof(r),
                    metrics: [['模式', '普通排版']],
                    description: '当前素材未登记锁点或双销字模，按普通顺序排版处理；下方仍可下载本浏览器已保存的改线锁孔获批清稿。',
                    columns: ['字符', '中点弧长', '起点', '末端'],
                    rows: r.letters.map(p => [p.char, number((p.start + p.end) / 2), number(p.start), number(p.end)]),
                    files: approvalFiles(state),
                };
            const selected = r.letters.find(p => p.index === o.index)?.index ?? null;
            const rows = [];
            for (const lock of relock.locks) {
                const used = relock.centers?.[lock.index] ?? relock.lockOnlyCenters?.[lock.index] ?? null;
                const unsnapped = relock.unsnapped.some(item => item.index === lock.index);
                rows.push([
                    `锁点 ${lock.id}`,
                    `第 ${lock.index + 1} 字 ${r.spec.chars[lock.index]}`,
                    `图纸 (${number(lock.x)}, ${number(lock.y)})，误差 ${number(lock.tolerance)}`,
                    `候选弧长 ${lock.candidates.length ? lock.candidates.map(candidate => number(candidate.s, 1)).join(' / ') : '无'}；采用 ${used == null ? '—' : number(used, 1)}`,
                    unsnapped ? '孔位不能吸附' : relock.solved && relock.centers?.[lock.index] != null ? '已对准旧孔' : '孔位已吸附，约束未全解',
                ]);
            }
            for (const pin of relock.pins) {
                rows.push([
                    `双销 ${pin.id}`,
                    `第 ${pin.a + 1} 字 / 第 ${pin.b + 1} 字`,
                    `沿新线中心距 ${number(pin.min, 1)}–${number(pin.max, 1)}`,
                    `实测 ${pin.actual == null ? '—' : number(pin.actual, 1)}；候选弧距 ${pin.candidateDistances.map(value => number(value, 1)).join(' / ') || '—'}`,
                    pin.satisfied ? '双销范围符合' : '双销不合',
                ]);
            }
            return {
                art: relockProof(r, relock, { selected }),
                metrics: [
                    ['诊断', relockStatusLabels[relock.status] ?? relock.status],
                    ['登记锁点', relock.locks.length],
                    ['双销字模', relock.pins.length],
                    ['首字中点弧长', relock.centers?.[0] == null ? '—' : number(relock.centers[0], 1)],
                    ['中间字中点弧长', relock.centers?.[1] == null ? '—' : number(relock.centers[1], 1)],
                    ['末字中点弧长', relock.centers?.at(-1) == null ? '—' : number(relock.centers.at(-1), 1)],
                    ['全部中点弧长', relock.centers?.map(value => number(value, 1)).join(' / ') || '—'],
                    ['选解规则', '文字顺序最早'],
                ],
                columns: ['工单记录', '原字序号', '图纸坐标 / 中心距范围', '沿新线弧长 / 实测', '判定'],
                rows,
                files: approvalFiles(state),
                description: relock.diagnosis + ' 可行方案按文字顺序选择中点弧长字典序最早的一套，并用实际切向和原法向偏移重画。',
            };
        }],
    ['svg', 'SVG 清稿', (r, o = {}, state = {}) => {
            if (r.relock?.mode) {
                const approvals = state.approvals ?? [];
                const latest = approvals[0];
                return {
                    art: latest ? { svg: latest.svg } : proof(r, { guides: false }),
                    files: approvalFiles(state),
                    description: latest
                        ? '清稿只使用最近一次确认获批的内置字形与轨迹；候选输入修改后，旧诊样不再自动获得确认资格。'
                        : '改线锁孔尚无获批清稿。请在“改线锁孔”查看可行诊样并点击确认；无解或确认前不提供当前候选清稿下载。',
                };
            }
            const art = proof(r, { guides: false });
            return { art, files: r.letters.some(l => l.lines.length) ? [svgFile('curve-letterpress', art.svg)] : [], description: '清稿仅包含成功排布的可见字形线条。' };
        }],
].map(([id, label, read]) => ({ id, label, read: (r, o = {}, state) => ({ art: proof(r), metrics: [['字高', r.spec.size]], ...read(r, o, state) }) }));
