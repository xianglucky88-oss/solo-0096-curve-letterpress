// 光沿单根导光条独立传播；线性模型表示每单位光程固定递减。
export function brightnessAt(sourceBrightness, distance, workOrder) {
    const loss = Number.isFinite(workOrder.lossPerUnit) ? workOrder.lossPerUnit : 0;
    if (workOrder.lossModel === 'exponential')
        return Number(sourceBrightness) * Math.exp(-loss * Math.max(0, distance));
    return Number(sourceBrightness) - loss * Math.max(0, distance);
}

function requirementEntry(entry) {
    return entry && Number.isFinite(Number(entry.minBrightness ?? entry.min ?? entry.requirement));
}

export function normalizeRequirements(workOrder) {
    const exactIndex = new Map();
    const byOrdinal = new Map();
    const byChar = new Map();
    const entries = Array.isArray(workOrder.requirements) ? workOrder.requirements : [];
    for (const entry of entries) {
        if (!requirementEntry(entry))
            throw new Error('亮度下限条目须包含非负数字 minBrightness。');
        const value = Number(entry.minBrightness ?? entry.min ?? entry.requirement);
        if (value < 0)
            throw new Error('亮度下限不能为负数。');
        if (entry.charIndex != null)
            exactIndex.set(Number(entry.charIndex), value);
        if (entry.ordinal != null)
            byOrdinal.set(Number(entry.ordinal), value);
        if (entry.char != null)
            byChar.set(String(entry.char), value);
    }
    if (workOrder.minBrightnessByChar && typeof workOrder.minBrightnessByChar === 'object') {
        for (const [char, value] of Object.entries(workOrder.minBrightnessByChar))
            byChar.set(char, Number(value));
    }
    return { exactIndex, byOrdinal, byChar, default: Number.isFinite(workOrder.defaultMinBrightness) ? Number(workOrder.defaultMinBrightness) : 0 };
}

export function requirementForRef(ref, requirements) {
    if (ref?.charIndex != null && requirements.exactIndex.has(Number(ref.charIndex)))
        return requirements.exactIndex.get(Number(ref.charIndex));
    if (ref?.ordinal != null && requirements.byOrdinal.has(Number(ref.ordinal)))
        return requirements.byOrdinal.get(Number(ref.ordinal));
    if (ref?.char != null && requirements.byChar.has(String(ref.char)))
        return requirements.byChar.get(String(ref.char));
    return requirements.default;
}

export function requirementForEdge(edge, requirements) {
    const values = (edge.refs?.length ? edge.refs : [{}]).map(ref => requirementForRef(ref, requirements));
    return Math.max(...values);
}
