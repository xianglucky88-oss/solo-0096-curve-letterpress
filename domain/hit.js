function squared(point, a, b) {
    const u = [b[0] - a[0], b[1] - a[1]], d = u[0] ** 2 + u[1] ** 2;
    const t = d ? Math.max(0, Math.min(1, ((point[0] - a[0]) * u[0] + (point[1] - a[1]) * u[1]) / d)) : 0;
    return (point[0] - a[0] - u[0] * t) ** 2 + (point[1] - a[1] - u[1] * t) ** 2;
}
export function hit(point, letters, limit = 12) {
    let result = null, distance = limit ** 2;
    for (const item of letters)
        for (const line of item.lines)
            for (let i = 1; i < line.length; i++) {
                const value = squared(point, line[i - 1], line[i]);
                if (value < distance) {
                    result = item;
                    distance = value;
                }
            }
    return result ? { index: result.index, char: result.char, distance: Math.sqrt(distance) } : null;
}
