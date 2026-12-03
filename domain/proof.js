import { polyline, circle, text, xml } from './svg.js';
import { locate } from './arclength.js';
import { frame } from './bounds.js';
export function proof(r, { guides = true, selected = null } = {}) {
    const all = r.letters.flatMap(x => x.lines.flat()), points = guides || !all.length ? [...r.path.points, ...all] : all;
    const box = frame(points, guides ? 26 : 8);
    let body = '';
    if (guides) {
        body += polyline(r.path.points, '#96929f', 1.1);
        for (const [a, b] of r.available) {
            const middle = r.path.edges.filter(e => e.end > a && e.end < b).map(e => e.b);
            body += polyline([locate(r.path, a).point, ...middle, locate(r.path, b).point], '#8fa599', 2);
        }
    }
    for (const letter of r.letters) {
        const active = letter.index === selected, tint = active ? '#a24037' : '#292b51';
        body += letter.lines.map(line => polyline(line, tint, active ? 3 : 2)).join('');
        if (active) {
            body += circle(...letter.anchor, 3, '#a24037') + text(letter.anchor[0] + 5, letter.anchor[1] + 19, letter.index + 1, '#a24037');
        }
    }
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" role="img" aria-label="${xml(guides ? '弧线排字诊样' : '矢量字形清稿')}">${body}</svg>` };
}
