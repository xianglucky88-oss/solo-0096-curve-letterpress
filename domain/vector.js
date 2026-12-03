export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const magnitude = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function transform(point, anchor, angle, scale) { return [anchor[0] + scale * (point[0] * Math.cos(angle) - point[1] * Math.sin(angle)), anchor[1] + scale * (point[0] * Math.sin(angle) + point[1] * Math.cos(angle))]; }
