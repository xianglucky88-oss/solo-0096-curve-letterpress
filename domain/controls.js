export function controls(state) {
    if (state.view === 'assembly' && state.viewResult?.assemblyPlan) {
        const plan = state.viewResult.assemblyPlan;
        return [{
            label: '拆看导光条',
            value: String(state.options.stripId ?? ''),
            options: [['', '全部条'], ...plan.routes.map(route => [route.stripId, `${route.stripId} · ${route.directedEdges.join(' ')}`])],
            run: value => {
                state.options.stripId = value || null;
                return value ? `已高亮 ${value}，表格逐边列出字位。` : '已恢复全部导光条。';
            },
        }];
    }
    const visible = state.result.letters.filter(l => l.lines.length);
    if (!visible.length)
        return [];
    return [{ label: '定位字符', value: String(state.options.index ?? visible[0].index), options: visible.map(l => [String(l.index), `${l.index + 1} · ${l.char}`]), run: value => { state.options.index = Number(value); state.view = 'hit'; } }];
}
