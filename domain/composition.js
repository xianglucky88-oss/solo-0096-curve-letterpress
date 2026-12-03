import { glyph } from './alphabet.js';
export function compose(chars, size, tracking, available) {
    const placements = [];
    let current = 0, position = available[0]?.[0];
    for (let index = 0; index < chars.length; index++) {
        const char = chars[index], model = glyph(char), width = model.width * size;
        while (current < available.length && position + width > available[current][1] + 1e-9) {
            current++;
            position = available[current]?.[0];
        }
        if (current === available.length)
            return { placements, overflow: chars.slice(index), skipAt: index };
        placements.push({ char, index, start: position, end: position + width, span: current, model });
        position += width + tracking;
    }
    return { placements, overflow: [], skipAt: null };
}
