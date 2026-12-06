export const sample = () => ({ version: 1, text: 'ARC TYPE / ARC TYPE / ARC TYPE', curve: [[[35, 150], [110, 6], [210, 8], [293, 108]], [[293, 108], [390, 224], [509, 210], [628, 61]]], fontSize: 29, tracking: 4, margin: 17, blocks: [[156, 213], [351, 397]], offset: 0,
    tactile: {
        plate: { x: -80, y: -100, width: 800, height: 380 },
        penWidth: 2.4,
        dotRadius: 1.6,
        cell: { top: -0.35, row: 0.35, col: 0.4 },
        holes: [{ id: 'h1', at: [350, 240], r: 4 }],
        patterns: {
            A: [[1, 2], [1, 2, 3, 4]],
            R: [[3, 4]],
            C: [[5, 6]],
            T: [[1, 2, 3, 4]],
            Y: [[3, 4, 5, 6]],
            P: [[1, 2, 5, 6]],
            E: [[1, 3, 5]],
            '/': [[2, 4, 6]],
        },
        review: [
            { index: 0, dots: [1, 2] },
            { index: 4, dots: [1, 2, 3] },
            { index: 6, dots: [1, 2, 5] },
            { index: 9, dots: [2, 4, 6] },
        ],
    } });
