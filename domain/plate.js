import { xml } from './svg.js';

const n = value => Math.round(value * 1e4) / 1e4;
const pts = points => points.map(p => p.map(n).join(',')).join(' ');

// 同板面 SVG：保留字位笔道，板面、孔禁区、格位、凸点同图呈现；
// 内嵌 tactile-claims 声明（笔宽、半径、净空、整册），供下载后复核。
export function plate(result) {
    const { order } = result, box = order.plate;
    const claims = {
        status: result.statusLabel,
        penWidth: order.penWidth,
        dotRadius: order.dotRadius,
        clearances: result.clearances,
        codebook: result.book ? Object.fromEntries(Object.entries(result.book).map(([ch, v]) => [ch, v.dots])) : null,
    };
    let body = `<metadata id="tactile-claims">${xml(JSON.stringify(claims))}</metadata>`;
    body += `<rect id="plate" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" fill="#ffffff" stroke="#292b51" stroke-width="1"/>`;
    for (const h of order.holes)
        body += `<circle class="hole" id="${xml(h.id)}" cx="${n(h.at[0])}" cy="${n(h.at[1])}" r="${n(h.r)}" fill="none" stroke="#a24037" stroke-width="0.8" stroke-dasharray="4 2.5"/>`;
    for (const c of result.cells)
        body += `<polygon class="cell" data-index="${c.index}" points="${pts([c.at[1], c.at[4], c.at[6], c.at[3]])}" fill="none" stroke="#b9b4c4" stroke-width="0.5" stroke-dasharray="2 2"/>`;
    for (const s of result.strokes)
        body += `<polyline class="stroke" points="${pts(s.points)}" fill="none" stroke="#292b51" stroke-width="${n(order.penWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    for (const p of result.placed)
        body += `<circle class="dot" data-index="${p.index}" data-char="${xml(p.char)}" data-dot="${p.dot}" cx="${n(p.at[0])}" cy="${n(p.at[1])}" r="${n(order.dotRadius)}" fill="#0b5cad"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(box.x)} ${n(box.y)} ${n(box.width)} ${n(box.height)}" role="img" aria-label="触读副牌">${body}</svg>`;
}
