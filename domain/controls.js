export function controls(state) {
    const visible = state.result.letters.filter(l => l.lines.length);
    if (!visible.length)
        return [];
    return [{ label: '定位字符', value: String(state.options.index ?? visible[0].index), options: visible.map(l => [String(l.index), `${l.index + 1} · ${l.char}`]), run: value => { state.options.index = Number(value); state.view = 'hit'; } }];
}
