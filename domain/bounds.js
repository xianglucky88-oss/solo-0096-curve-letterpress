export function frame(points, padding = 14) {
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (const [x, y] of points) {
        xmin = Math.min(xmin, x);
        xmax = Math.max(xmax, x);
        ymin = Math.min(ymin, y);
        ymax = Math.max(ymax, y);
    }
    return [xmin - padding, ymin - padding, Math.max(1, xmax - xmin + 2 * padding), Math.max(1, ymax - ymin + 2 * padding)];
}
