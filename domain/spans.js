export function spans(total, margin, blocks) {
    const left = Math.min(total, margin), right = Math.max(0, total - margin);
    if (right <= left)
        return [];
    const clipped = blocks.map(([a, b]) => [Math.max(a, left), Math.min(b, right)]).filter(([a, b]) => a < b).sort((a, b) => a[0] - b[0]);
    const open = [];
    let position = left;
    for (const [a, b] of clipped) {
        if (a > position)
            open.push([position, a]);
        position = Math.max(position, b);
    }
    if (position < right)
        open.push([position, right]);
    return open;
}
