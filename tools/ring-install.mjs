import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glyph } from '../domain/alphabet.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const outDir = join(root, 'ring-output');
const altDir = join(outDir, 'alternate-split-0-20');

// Fixed acceptance order from the work ticket.
const C = 40;                 // circumference in arc-length units
const H = 10;                 // glyph height
const R = C / (2 * Math.PI);  // circle radius
const TAU = Math.PI * 2;
const GAP_MIN = 2;
const GAP_MAX = 13;
const INK_HALF = 0.01;
const CLAMP_SIDE = 0.02;
const I = glyph('I');
const ADVANCE = H * I.width;  // 4: model x in [0, .4], scaled by font height

const f = (n) => {
  const s = Number(n).toFixed(6);
  return s === '-0.000000' ? '0.000000' : s;
};
const arcAngle = (s) => (TAU * s) / C;
// Work-order coordinate frame: O=(0,0), original joint s=0 at +X,
// positive arc angle is the ticket's counter-clockwise arc coordinate.
function ringPoint(s, rho = R) {
  const a = arcAngle(s);
  return [rho * Math.cos(a), rho * Math.sin(a)];
}
const fmtPoint = (p) => `${f(p[0])} ${f(p[1])}`;
const rot180 = (p) => [-p[0], -p[1]];

// Map one library point.  Library y=-1 is the cap side; with zero baseline
// offset the cap side is the signed outward normal n = -H*y.  The tangential
// model coordinate is real centerline arc length t = s0 + H*x.
function bentPoint(start, [x, y]) {
  const t = start + H * x;
  const normal = -H * y;
  const rho = R + normal;
  return { p: ringPoint(t, rho), t, normal, rho };
}

function glyphPaths(start, idPrefix, { transformed = false, transformPoint = (p) => p } = {}) {
  return I.lines.map((line, li) => {
    const id = `${idPrefix}-I-line-${li + 1}`;
    const data = `data-char="I" data-index="1" data-start="${start}" data-line="${li + 1}"`;
    if (line[0][1] === line[1][1]) {
      const y = line[0][1];
      const rho = R - H * y;
      const t0 = start + H * line[0][0];
      const t1 = start + H * line[1][0];
      const p0 = transformPoint(ringPoint(t0, rho));
      const p1 = transformPoint(ringPoint(t1, rho));
      const delta = Math.abs(arcAngle(t1 - t0));
      const large = delta > Math.PI + 1e-12 ? 1 : 0;
      const d = `M ${fmtPoint(p0)} A ${f(rho)} ${f(rho)} 0 ${large} 1 ${fmtPoint(p1)}`;
      return `    <path id="${id}" ${data} data-bent="horizontal-cap-to-arc" d="${d}"/>`;
    }
    const a = bentPoint(start, line[0]);
    const b = bentPoint(start, line[1]);
    const p0 = transformPoint(a.p);
    const p1 = transformPoint(b.p);
    const d = `M ${fmtPoint(p0)} L ${fmtPoint(p1)}`;
    return `    <path id="${id}" ${data} data-bent="vertical-radial-stroke" d="${d}"/>`;
  }).join('\n');
}

function arbitraryArcPath(s0, s1, rho = R, sweep = 1) {
  const p0 = ringPoint(s0, rho);
  const p1 = ringPoint(s1, rho);
  const delta = Math.abs(arcAngle(s1 - s0));
  const large = delta > Math.PI + 1e-12 ? 1 : 0;
  return `M ${fmtPoint(p0)} A ${f(rho)} ${f(rho)} 0 ${large} ${sweep} ${fmtPoint(p1)}`;
}

function sectorPath(a, b, inner = R, outer = R + H) {
  const iA = ringPoint(a, inner);
  const iB = ringPoint(b, inner);
  const oB = ringPoint(b, outer);
  const oA = ringPoint(a, outer);
  return [
    `M ${fmtPoint(iA)}`,
    `A ${f(inner)} ${f(inner)} 0 0 1 ${fmtPoint(iB)}`,
    `L ${fmtPoint(oB)}`,
    `A ${f(outer)} ${f(outer)} 0 0 0 ${fmtPoint(oA)}`,
    'Z',
  ].join(' ');
}

function boundaryMarkup(domain, { transformPoint = (p) => p, prefix = 'b' } = {}) {
  return domain.map((s, i) => {
    const sn = ((s % C) + C) % C;
    const inner = transformPoint(ringPoint(s, R));
    const outer = transformPoint(ringPoint(s, R + H));
    const d = `M ${fmtPoint(inner)} L ${fmtPoint(outer)}`;
    const junction = transformPoint(ringPoint(s, R));
    return `  <g id="${prefix}-boundary-${i + 1}-arc-${sn}" data-role="common-boundary" data-boundary-arc="${f(sn)}">
    <path data-role="ink-band" data-half-width="${INK_HALF}" d="${d}" fill="none" stroke="#d62728" stroke-opacity="0.20" stroke-width="${f(2 * INK_HALF)}" stroke-linecap="butt"/>
    <path data-role="boundary-center" d="${d}" fill="none" stroke="#8b0000" stroke-width="0.012" stroke-dasharray="0.22 0.16"/>
    <circle data-role="ring-junction" data-arc="${f(sn)}" cx="${f(junction[0])}" cy="${f(junction[1])}" r="0.17" fill="#ffffff" stroke="#1f4e79" stroke-width="0.055"/>
    <text x="${f(junction[0] + 0.28)}" y="${f(junction[1] - 0.28)}" font-size="0.62" fill="#1f4e79">J@${Number.isInteger(sn) ? sn : f(sn)}</text>
  </g>`;
  }).join('\n');
}

function datumMarkup({ transformPoint = (p) => p, label = 'O · installation origin', orientation = '+X / s=0' } = {}) {
  const o = transformPoint([0, 0]);
  const xArrow = transformPoint([2.5, 0]);
  return `  <g id="installation-datum" data-role="installation-origin" data-origin="${f(o[0])},${f(o[1])}" data-orientation-deg="0">
    <circle cx="${f(o[0])}" cy="${f(o[1])}" r="0.30" fill="none" stroke="#222222" stroke-width="0.05"/>
    <path d="M ${f(o[0] - 0.75)} ${f(o[1])} H ${f(o[0] + 0.75)} M ${f(o[0])} ${f(o[1] - 0.75)} V ${f(o[1] + 0.75)}" stroke="#222222" stroke-width="0.04"/>
    <path d="M ${fmtPoint(o)} L ${fmtPoint(xArrow)}" stroke="#222222" stroke-width="0.045" marker-end="url(#arrowhead)"/>
    <text x="${f(o[0] + 0.38)}" y="${f(o[1] - 0.42)}" font-size="0.78" fill="#222222">O</text>
    <text x="${f(xArrow[0] + 0.12)}" y="${f(xArrow[1] + 0.22)}" font-size="0.55" fill="#222222">${orientation}</text>
    <title>${label}</title>
  </g>`;
}

function svgDocument({ title, description, metadata, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="200mm" viewBox="-20 -20 40 40" role="img" aria-label="${description}" font-family="Arial, 'Noto Sans CJK SC', sans-serif">
  <title>${title}</title>
  <desc>${description}</desc>
  <metadata>${escapeXml(JSON.stringify(metadata, null, 2))}</metadata>
  <defs>
    <marker id="arrowhead" markerUnits="userSpaceOnUse" markerWidth="1.1" markerHeight="1.1" refX="0.95" refY="0.5" orient="auto">
      <path d="M 0 0 L 1.05 0.5 L 0 1 Z" fill="#222222"/>
    </marker>
  </defs>
  <rect x="-20" y="-20" width="40" height="40" fill="#ffffff"/>
${body}
</svg>
`;
}

function escapeXml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function plateSvg({
  fileTitle, description, metadata, domain, starts, plateLabel, note = '',
  transformPoint = (p) => p, transformedCoordinates = false, clamp = null,
}) {
  const outlineD = sectorPath(domain[0], domain[1]);
  const transformedOutline = transformPoint !== ((p) => p);
  const outlinePoints = [
    ringPoint(domain[0], R), ringPoint(domain[1], R),
    ringPoint(domain[1], R + H), ringPoint(domain[0], R + H),
  ].map(transformPoint);
  // The sector path is generated in canonical coordinates; when a plate is
  // emitted in rotated device coordinates, transform its path coordinates by
  // rebuilding the same sector through transformPoint.
  let outline = outlineD;
  if (transformedCoordinates) {
    const a = domain[0], b = domain[1];
    const iA = transformPoint(ringPoint(a, R));
    const iB = transformPoint(ringPoint(b, R));
    const oB = transformPoint(ringPoint(b, R + H));
    const oA = transformPoint(ringPoint(a, R + H));
    outline = [
      `M ${fmtPoint(iA)}`,
      `A ${f(R)} ${f(R)} 0 0 1 ${fmtPoint(iB)}`,
      `L ${fmtPoint(oB)}`,
      `A ${f(R + H)} ${f(R + H)} 0 0 0 ${fmtPoint(oA)}`,
      'Z',
    ].join(' ');
  }
  const bands = boundaryMarkup(domain, { transformPoint });
  const datum = datumMarkup({ transformPoint, orientation: transformedCoordinates ? 'device frame: Rot180(+X)' : '+X / s=0' });
  const pens = starts.map((s, i) => `  <g id="pen-character-${i + 1}" data-role="bent-pen" data-char="I" data-unwrapped-start="${s}">\n${glyphPaths(s, `pen-${i + 1}`, { transformPoint })}\n  </g>`).join('\n');
  let clampMarkup = '';
  if (clamp) {
    const c = clamp.center;
    const x = c[0] - CLAMP_SIDE / 2;
    const y = c[1] - CLAMP_SIDE / 2;
    clampMarkup = `  <g id="installation-clamp-window" data-role="clamp-window" data-center="${f(c[0])},${f(c[1])}" data-side="${CLAMP_SIDE}">
    <rect x="${f(x)}" y="${f(y)}" width="${f(CLAMP_SIDE)}" height="${f(CLAMP_SIDE)}" fill="#7b1fa2" fill-opacity="0.10" stroke="#7b1fa2" stroke-width="0.018"/>
    <path d="M ${f(c[0] - 0.05)} ${f(c[1])} H ${f(c[0] + 0.05)} M ${f(c[0])} ${f(c[1] - 0.05)} V ${f(c[1] + 0.05)}" stroke="#7b1fa2" stroke-width="0.012"/>
  </g>`;
  }
  const body = `  <g id="plate-contour" data-role="plate-contour" data-domain-arc="${domain[0]}..${domain[1]}" data-note="typographic envelope from baseline radius R to cap radius R+H; no extra board margin was specified">
    <path d="${outline}" fill="#f6f1e7" fill-opacity="0.82" stroke="#756a58" stroke-width="0.075" stroke-linejoin="round"/>
  </g>
${bands}
${datum}
  <g id="pen-strokes" fill="none" stroke="#111111" stroke-width="0.16" stroke-linecap="round" stroke-linejoin="round">
${pens}
  </g>
${clampMarkup}
  <g id="plate-label" font-family="Arial, 'Noto Sans CJK SC', sans-serif">
    <text x="-19.2" y="-18.55" font-size="1.05" font-weight="700" fill="#222222">${plateLabel}</text>
    <text x="-19.2" y="-17.35" font-size="0.68" fill="#555555">${note}</text>
  </g>`;
  return svgDocument({ title: fileTitle, description, metadata, body });
}

function proofSvg(starts) {
  const rail = `<circle id="centerline-rail" data-role="centerline" cx="0" cy="0" r="${f(R)}" fill="none" stroke="#9aa0a6" stroke-width="0.075" stroke-dasharray="0.42 0.30"/>`;
  const block = `<path id="forbidden-interval-2-to-15" data-role="forbidden-arc" d="${arbitraryArcPath(2, 15, R, 1)}" fill="none" stroke="#e08a1e" stroke-width="0.34" stroke-opacity="0.48" stroke-linecap="butt"/>`;
  const cuts = [12, 32].map((s) => {
    const a = ringPoint(s, R), b = ringPoint(s, R + H);
    return `<path data-role="split-boundary" d="M ${fmtPoint(a)} L ${fmtPoint(b)}" stroke="#8b0000" stroke-width="0.025" fill="none"/>`;
  }).join('\n');
  const pens = starts.map((s, i) => `  <g id="proof-char-${i + 1}" data-start="${s}">\n${glyphPaths(s, `proof-${i + 1}`)}\n  </g>`).join('\n');
  const markers = starts.map((s, i) => {
    const p = ringPoint(((s % C) + C) % C, R);
    return `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="0.13" fill="#1f4e79"/>
    <text x="${f(p[0] + 0.22)}" y="${f(p[1] - 0.22)}" font-size="0.58" fill="#1f4e79">${i + 1}:${s}</text>`;
  }).join('\n');
  const body = `  <g id="ring-proof-guides">
  ${rail}
  ${block}
  ${cuts}
  </g>
  <g id="ring-proof-pens" fill="none" stroke="#111111" stroke-width="0.16" stroke-linecap="round" stroke-linejoin="round">
${pens}
  </g>
  <g id="start-markers">
${markers}
  </g>
  <text x="-19.2" y="-18.55" font-size="1.05" font-weight="700">环形校样：C=40，CCW，原接点 +X；展开起排 ${starts.join(', ')}</text>`;
  return svgDocument({
    title: '环形校样 · IIIII · 四字展开稿',
    description: '四个实际弯曲 I 笔道的环形校样，与两片装机 SVG 逆变换后一一重合。',
    metadata: { kind: 'ring-proof', circumference: C, radius: R, starts },
    body,
  });
}

function distancePointSegment(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const wx = p[0] - a[0], wy = p[1] - a[1];
  const len2 = vx * vx + vy * vy;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  const q = [a[0] + t * vx, a[1] + t * vy];
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

function sampleGlyph(start, samplesPerSegment = 80) {
  const points = [];
  for (const line of I.lines) {
    for (let i = 0; i <= samplesPerSegment; i++) {
      const u = i / samplesPerSegment;
      const m = [line[0][0] + (line[1][0] - line[0][0]) * u, line[0][1] + (line[1][1] - line[0][1]) * u];
      points.push(bentPoint(start, m).p);
    }
  }
  return points;
}

function checkMain(starts) {
  const allPoints = starts.flatMap((s) => sampleGlyph(s));
  const boundarySegments = [12, 32].map((s) => [ringPoint(s, R), ringPoint(s, R + H)]);
  let minDistance = Infinity;
  let nearest = null;
  for (const p of allPoints) {
    for (let bi = 0; bi < boundarySegments.length; bi++) {
      const d = distancePointSegment(p, ...boundarySegments[bi]);
      if (d < minDistance) { minDistance = d; nearest = { point: p, boundaryArc: [12, 32][bi] }; }
    }
  }
  const gaps = starts.slice(1).map((s, i) => s - (starts[i] + ADVANCE));
  const closureGap = starts[0] + C - (starts.at(-1) + ADVANCE);
  return {
    layout: {
      selectedPrefixLength: starts.length,
      unwrappedStarts: starts,
      moduloStarts: starts.map((s) => ((s % C) + C) % C),
      interCharacterGaps: gaps,
      tailToHeadGap: closureGap,
      firstCandidate34Rejected: {
        firstStart: 34,
        earliestBlockJumpStart: 55,
        gapAcrossBlock: 55 - (34 + ADVANCE),
        maxAllowedGap: GAP_MAX,
        valid: false,
      },
    },
    collision: {
      inkHalfWidth: INK_HALF,
      minimumPenToCommonBoundarySegment: minDistance,
      nearest,
      passesInkBand: minDistance > INK_HALF + 1e-9,
      clampWindow: null,
    },
  };
}

function checkAlternateClamp() {
  const source27 = ringPoint(27, R);
  const center = rot180(source27);
  const g4Points = sampleGlyph(27); // G4 modulo start 27; same geometry as unwrapped 67
  const transformed = g4Points.map(rot180);
  const half = CLAMP_SIDE / 2;
  const hits = transformed.filter((p) => Math.abs(p[0] - center[0]) <= half + 1e-12 && Math.abs(p[1] - center[1]) <= half + 1e-12);
  const g1CrossesZero = [38, 42].some((s) => Math.abs(((s % C) + C) % C) < 1e-12) || (38 + ADVANCE > C);
  return {
    splitBounds: [0, 20],
    inkHalfWidth: INK_HALF,
    halfTurn: { centerSourceArc: 27, sourceBaselinePoint: source27, deviceClampCenter: center, side: CLAMP_SIDE },
    originalFourDraft: {
      starts: [38, 55, 61, 67],
      g1IntervalModulo: [[38, 40], [0, 2]],
      crossesBoundaryArc0: true,
      clampContactsTransformedG4Baseline: hits.length > 0,
      clampHitSampleCount: hits.length,
      submittableForSplit0_20: false,
    },
  };
}

async function write(path, body) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, 'utf8');
}

const mainCheck = checkMain([38, 55, 61, 67]);
const altCheck = checkAlternateClamp();

const mainMetadata1 = {
  deliverable: 'ring guide two-plate installation SVG - plate 1',
  order: { circumference: C, direction: 'CCW', originArc: 0, originCartesian: [R, 0] },
  text: { content: 'IIIII', retainedPrefix: 'IIII', glyph: 'I', fontSize: H, glyphAdvanceArc: ADVANCE, baselineNormalOffset: 0 },
  spacing: { minGap: GAP_MIN, maxGap: GAP_MAX, tailHeadMax: null, tailHeadMin: GAP_MIN },
  forbidden: { openArcInterval: [2, 15], endpointsMayTouch: true },
  selection: mainCheck.layout,
  plate: { id: 'P1', workOrderOrder: 1, containsArc: '32 -> 12 through 0', unwrappedDomain: [32, 52], characters: [{ index: 1, start: 38, interval: [38, 42] }] },
  installation: { origin: [0, 0], originRole: 'circle center / installation datum', orientationDegrees: 0, transform: 'identity', rotationCenter: [0, 0], deviceCoordinates: 'same as drawing' },
  commonBoundaries: [{ arc: 32, point: ringPoint(32, R) }, { arc: 12, point: ringPoint(12, R) }],
  ringJunctions: [ringPoint(32, R), ringPoint(12, R)],
  inkBandHalfWidth: INK_HALF,
  collision: mainCheck.collision,
  clampWindow: null,
  reassembly: 'Overlay P1 and P2 in the same viewBox/coordinate frame; no transform is needed for the main order.',
};
const mainMetadata2 = {
  ...mainMetadata1,
  deliverable: 'ring guide two-plate installation SVG - plate 2',
  plate: { id: 'P2', workOrderOrder: 2, containsArc: [12, 32], unwrappedDomain: [52, 72], characters: [
    { index: 2, start: 55, interval: [55, 59] },
    { index: 3, start: 61, interval: [61, 65] },
    { index: 4, start: 67, interval: [67, 71] },
  ] },
  installation: { origin: [0, 0], originRole: 'circle center / rotation center', orientationDegrees: 0, transform: 'identity', rotationCenter: [0, 0], deviceCoordinates: 'initial installation coordinates same as drawing' },
  commonBoundaries: [{ arc: 12, point: ringPoint(12, R) }, { arc: 32, point: ringPoint(32, R) }],
};

const plate1 = plateSvg({
  fileTitle: '环形导览牌装机稿 · 第一片（弧 32→12，跨原接点）',
  description: '第一片装机坐标 SVG：含第 1 个弯曲 I，弧域 32 经 0 至 12；装机原点为圆心，朝向 0 度，坐标同图纸。',
  metadata: mainMetadata1,
  domain: [32, 52],
  starts: [38],
  plateLabel: 'P1 · 第一片 · arc 32 → 12 (crosses s=0)',
  note: 'install origin O=(0,0); orientation 0°; identity device frame',
});
const plate2 = plateSvg({
  fileTitle: '环形导览牌装机稿 · 第二片（弧 12→32）',
  description: '第二片装机坐标 SVG：含第 2–4 个弯曲 I，弧域 12 至 32；初始装机坐标同图纸，以圆心为旋转中心。',
  metadata: mainMetadata2,
  domain: [52, 72],
  starts: [55, 61, 67],
  plateLabel: 'P2 · 第二片 · arc 12 → 32',
  note: 'install origin O=(0,0); orientation 0°; initial coordinates same as drawing',
});
const proof = proofSvg([38, 55, 61, 67]);

await write(join(outDir, 'plate-1-install.svg'), plate1);
await write(join(outDir, 'plate-2-install.svg'), plate2);
// Convenience copies at the workspace root for the two requested deliverables.
await write(join(root, 'plate-1-install.svg'), plate1);
await write(join(root, 'plate-2-install.svg'), plate2);
await write(join(outDir, 'ring-proof.svg'), proof);
await write(join(outDir, 'ring-manifest.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  primaryDeliverables: [
    '/workspace/ring-output/plate-1-install.svg',
    '/workspace/ring-output/plate-2-install.svg',
  ],
  radius: R,
  mainCheck,
  alternateOrder: altCheck,
  files: {
    plate1: 'plate-1-install.svg',
    plate2: 'plate-2-install.svg',
    proof: 'ring-proof.svg',
    alternateControl: [
      'alternate-split-0-20/plate-1-arc-20-40-identity-control.svg',
      'alternate-split-0-20/plate-2-arc-0-20-half-turn-clamp-control.svg',
    ],
  },
}, null, 2));

// Explicit alternate order: split only at arcs 0 and 20.  By the same ticket
// convention P2 is the [0,20] half and is emitted in a half-turned device
// frame.  The clamp center is Rot180(P(27)).  This is retained as the exact
// negative/transform control required by the final ticket paragraph.
const altCenter = altCheck.halfTurn.deviceClampCenter;
const altMetadataP2 = {
  kind: 'alternate-order-half-turn-plate-2-with-clamp',
  splitBounds: [0, 20],
  plate: { id: 'ALT-P2', containsArc: [0, 20], canonicalDomain: [0, 20] },
  installation: { origin: [0, 0], orientationDegrees: 180, transform: 'rotate(180 about O)', coordinatesAlreadyTransformed: true },
  clampWindow: altCheck.halfTurn,
  originalFourDraftStatus: altCheck.originalFourDraft,
  note: 'Exact half-turn/clamp control. The original four-character draft is rejected for split 0/20 because I1 crosses arc 0 and the specified clamp coincides with the rotated arc-27 baseline point of I4 in the full draft.',
};
const altP2 = plateSvg({
  fileTitle: '另一单 · 第二片半转装机稿（弧 0→20，带夹持窗）',
  description: '弧长 0、20 分板的第二片，设备坐标绕圆心半转；只在本半转版加入边长 0.02 的夹持窗，中心为弧长 27 基线点半转所得 P(7)。',
  metadata: altMetadataP2,
  domain: [0, 20],
  starts: [15], // I2 is the complete glyph inside canonical arc [0,20]
  plateLabel: 'ALT P2 · arc 0 → 20 · device Rot180 + clamp',
  note: 'all plate/pen coordinates are already rotated; clamp center = Rot180(P27)=P7',
  transformPoint: rot180,
  transformedCoordinates: true,
  clamp: { center: altCenter },
});
await write(join(altDir, 'plate-2-arc-0-20-half-turn-clamp-control.svg'), altP2);

const altMetadataP1 = {
  kind: 'alternate-order-plate-1-identity-original-four-control',
  splitBounds: [0, 20],
  plate: { id: 'ALT-P1', containsArc: [20, 40], canonicalDomain: [20, 40] },
  installation: { origin: [0, 0], orientationDegrees: 0, transform: 'identity', coordinatesSameAsDrawing: true },
  characters: [
    { index: 1, canonicalStart: 38, note: 'interval [38,42] crosses boundary arc 0/40' },
    { index: 3, canonicalStart: 21, equivalentUnwrappedStart: 61 },
    { index: 4, canonicalStart: 27, equivalentUnwrappedStart: 67 },
  ],
  originalFourDraftStatus: altCheck.originalFourDraft,
  note: 'Companion identity plate for the split-0/20 negative control. The complete original four-character draft remains non-submittable because I1 crosses the arc-0 boundary.',
};
const altP1 = plateSvg({
  fileTitle: '另一单 · 第一片装机稿（弧 20→40，原四字对照）',
  description: '弧长 0、20 分板的第一片，坐标同图纸；包含原四字稿中位于弧 20–40 半环的 I1/I3/I4，用于说明原四字稿跨过弧 0 边界而不可交。',
  metadata: altMetadataP1,
  domain: [20, 40],
  starts: [38, 21, 27],
  plateLabel: 'ALT P1 · arc 20 → 40 · identity (original-four control)',
  note: 'I1 interval crosses s=0/40; this control is rejected for split 0/20',
});
await write(join(altDir, 'plate-1-arc-20-40-identity-control.svg'), altP1);
await write(join(altDir, 'report.json'), JSON.stringify(altCheck, null, 2));

console.log('Generated ring installation SVGs.');
console.log('R =', R);
console.log('main ink min distance =', mainCheck.collision.minimumPenToCommonBoundarySegment);
console.log('main passes ink =', mainCheck.collision.passesInkBand);
console.log('alternate clamp center =', altCenter, 'hits =', altCheck.originalFourDraft.clampHitSampleCount);
