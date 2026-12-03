import { locate } from './arclength.js';
import { transform } from './vector.js';
export function outline(placement, path, size, offset) {
    const { point, angle } = locate(path, (placement.start + placement.end) / 2);
    const anchor = [point[0] - Math.sin(angle) * offset, point[1] + Math.cos(angle) * offset];
    const lines = placement.model.lines.map(line => line.map(([x, y]) => transform([x - placement.model.width / 2, y], anchor, angle, size)));
    return { ...placement, point, anchor, angle, lines };
}
