import { proof } from './proof.js';
import { hit } from './hit.js';
import { number, svgFile } from './format.js';
import { readAssemblyView } from './assembly-view.js';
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
    ['assembly', '导光条装配', (r, o) => readAssemblyView(r, o)],
].map(([id, label, read]) => ({ id, label, read: (r, o = {}) => ({ art: proof(r), metrics: [['字高', r.spec.size]], ...read(r, o) }) }));
