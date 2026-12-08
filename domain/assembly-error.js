export class AssemblyError extends Error {
    constructor(message, { code = 'ASSEMBLY_ERROR', issues = [] } = {}) {
        super(message);
        this.name = 'AssemblyError';
        this.code = code;
        this.issues = issues;
    }
}

export function assertNoNetworkIssues(network) {
    const blocking = network.issues.filter(issue => issue.code === 'OVERLAP' || issue.code === 'EDGE_LIMIT' || issue.blocking !== false);
    if (blocking.length)
        throw new AssemblyError(blocking.map(issue => issue.message).join('\n'), { code: 'NETWORK_REJECTED', issues: blocking });
}
