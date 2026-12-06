import { proof } from './proof.js';
import { hit } from './hit.js';
import { number, svgFile } from './format.js';
import { plate } from './plate.js';
import { review as installReview } from './tactile.js';
function tactileView(r) {
    const t = r.tactile;
    if (!t)
        return { description: '素材未附触读工单，仅显示排字诊样。' };
    const art = { svg: plate(t) };
    if (t.status !== 'signed') {
        const rows = [
            ...t.returned.map(f => ['退回', `字 '${f.char}' 候选${f.candidate} · 字位${f.index + 1} · 点${f.dot} 碰 ${f.obstacle}（净空 ${f.clearance}）`]),
            ...t.confusions.map(c => ['混读', `字 '${c.chars[0]}' 候选${c.candidates[0]} {${c.patterns[0].join(',')}} 与 字 '${c.chars[1]}' 候选${c.candidates[1]} {${c.patterns[1].join(',')}} 共读 {${c.shared.join(',')}}`]),
        ];
        return { art, files: [svgFile('tactile-draft', art.svg, '下载原稿 SVG')], metrics: [['状态', t.statusLabel]], columns: ['类别', '说明'], rows, description: `${t.statusLabel}，已保留原稿；溢字先退回，混读明细列后。` };
    }
    const chars = [...new Set(t.cells.map(c => c.char))], c = t.clearances;
    return {
        art,
        files: [svgFile('tactile-plate', art.svg, '下载副牌 SVG')],
        metrics: [['状态', t.statusLabel], ['整册', chars.map(ch => `${ch}→候选${t.book[ch].candidate}`).join('　')], ['凸点', t.placed.length], ['净空·板边', c.plate], ['净空·笔道', c.stroke], ['净空·孔禁区', c.hole ?? '无孔'], ['净空·凸点', c.dot]],
        columns: ['字符', '候选号', '点号', '格位数'],
        rows: chars.map(ch => [ch, t.book[ch].candidate, `{${t.book[ch].dots.join(',')}}`, t.cells.filter(x => x.char === ch).length]),
        description: '同板面 SVG 保留字位笔道，内嵌笔宽、半径与净空声明，可下载复核。',
    };
}
function reviewView(r) {
    const t = r.tactile;
    if (!t)
        return { description: '素材未附触读工单。' };
    const art = { svg: plate(t) };
    if (t.status !== 'signed')
        return { art, metrics: [['状态', t.statusLabel]], description: '整册未签，复核中止。' };
    if (!t.order.review.length)
        return { art, metrics: [['状态', t.statusLabel]], description: '工单未附实测点号。' };
    const rows = installReview(t, t.order.review);
    return {
        art,
        metrics: [['实测', rows.length], ['错字', rows.filter(x => x.status === '错字').length], ['不可读', rows.filter(x => x.status === '不可读').length]],
        columns: ['字位', '原字', '实测点号', '读作', '结论'],
        rows: rows.map(x => [x.index + 1, x.expect ?? '—', `{${x.dots.join(',')}}`, x.read ?? '—', x.status]),
        description: '实测点号只按已签整册识读，不凭原稿猜。',
    };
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
    ['svg', 'SVG 清稿', r => { const art = proof(r, { guides: false }); return { art, files: r.letters.some(l => l.lines.length) ? [svgFile('curve-letterpress', art.svg)] : [], description: '清稿仅包含成功排布的可见字形线条。' }; }],
    ['tactile', '触读副牌', tactileView],
    ['review', '安装复核', reviewView],
].map(([id, label, read]) => ({ id, label, read: (r, o = {}) => ({ art: proof(r), metrics: [['字高', r.spec.size]], ...read(r, o) }) }));
