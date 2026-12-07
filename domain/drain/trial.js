import { pointEq, channelBlocked } from './geometry.js';

// 整槽不碰余条才通；端点或折角接触也堵。
export function evaluateChannels(model, strips) {
    const { channels } = model.trial;
    return channels.map(channel => ({ ...channel, blocked: channelBlocked(channel.points, strips) }));
}

// 每个注水点分别沿所有通畅下游定向槽漫流。
export function flood(model, evaluated) {
    const open = evaluated.filter(c => !c.blocked);
    const outgoing = new Map();
    for (const channel of open) {
        const key = channel.from.join(',');
        if (!outgoing.has(key)) outgoing.set(key, []);
        outgoing.get(key).push(channel);
    }
    return model.trial.inject.map(start => {
        const wetNodes = [start];
        const wetChannels = [];
        const queue = [start];
        const seenNode = new Set([start.join(',')]);
        const seenChannel = new Set();
        while (queue.length) {
            const node = queue.shift();
            for (const channel of outgoing.get(node.join(',')) ?? []) {
                if (seenChannel.has(channel.id)) continue;
                seenChannel.add(channel.id);
                wetChannels.push(channel);
                const key = channel.to.join(',');
                wetNodes.push(channel.to);
                if (!seenNode.has(key)) { seenNode.add(key); queue.push(channel.to); }
            }
        }
        const reachesExit = wetNodes.some(n => model.trial.exits.some(e => pointEq(e, n)));
        const touchesForbidden = wetNodes.some(n => model.trial.forbid.some(f => pointEq(f, n)));
        return { start, wetNodes, wetChannels, reachesExit, touchesForbidden, ok: reachesExit && !touchesForbidden };
    });
}

// 无出路 / 开通漏向禁区 / 切出无固定点余条 三类无解（前两者可同时发生）。
export function classify(model, evaluated, floods, fixings) {
    const reasons = [];
    if (fixings.some(r => !r.hasFix))
        reasons.push({ code: 'unfixed', label: '切出无固定点余条', detail: `有 ${fixings.filter(r => !r.hasFix).length} 个连通部分没有固定点。` });
    const noWayOut = floods.filter(f => !f.reachesExit);
    const leaking = floods.filter(f => f.touchesForbidden);
    if (noWayOut.length)
        reasons.push({ code: 'no-exit', label: '无出路', detail: `${noWayOut.length} 个注水点到不了任何出板口。` });
    if (leaking.length)
        reasons.push({ code: 'leak', label: '开通漏向禁区', detail: `${leaking.length} 个注水点的通畅水路触及禁水槽位。` });
    return reasons;
}

export function runTrial(model, strips, fixings) {
    const evaluated = evaluateChannels(model, strips);
    const floods = flood(model, evaluated);
    const reasons = classify(model, evaluated, floods, fixings);
    return { evaluated, floods, reasons, ok: !reasons.length };
}
