import { haversine, seededRandom, MODE_META, normalizeModes } from './geo.js';

const INSTRUCTIONS = {
  driving: [
    `从「{from}」出发，驶入主干道`,
    `沿主路直行，途经{v}m`,
    `右转进入景区方向道路，注意限速`,
    `到达「{to}」附近停车场`,
  ],
  walking: [
    `从「{from}」起步，沿人行道前行`,
    `穿过街区，沿路直行{v}m`,
    `在路口继续直行，留意路牌`,
    `到达「{to}」`,
  ],
  bicycling: [
    `从「{from}」出发，推车上非机动车道`,
    `沿景观道骑行{v}m`,
    `继续沿滨湖路骑行，找机会拍两张`,
    `到达「{to}」，找地方锁车`,
  ],
};

const tr = (tpl, vars) =>
  tpl
    .replace('{from}', vars.from)
    .replace('{to}', vars.to)
    .replace('{v}', String(Math.round(vars.v / 10) * 10));

function pickLineName(seed) {
  const n = Math.floor(seededRandom(seed, 3) * 9) + 1;
  const type = seededRandom(seed, 7) > 0.45 ? '地铁' : '公交';
  return type === '地铁' ? `地铁 ${n} 号线` : `公交 ${n + 11} 路`;
}

/** 在起终点之间插值出一条「像路」的折线：中点带纵向偏移，避免笔直 */
function interpolatePoints(from, to, seedIndex) {
  const dist = haversine(from, to);
  const count = Math.max(6, Math.min(48, Math.round(dist / 120)));
  const dLng = to.lng - from.lng;
  const dLat = to.lat - from.lat;
  const len = Math.hypot(dLng, dLat) || 1;
  const nx = -dLat / len;
  const ny = dLng / len;
  const amp = Math.min(0.0022, (len || 0.001) * 0.06);
  const pts = [];
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const bend =
      Math.sin(t * Math.PI) * (0.6 + seededRandom(seedIndex, 3) * 0.8) +
      Math.sin(t * Math.PI * 3) * 0.25;
    const jitter = (seededRandom(seedIndex, i, 11) - 0.5) * 0.18;
    const k = (bend + jitter) * amp;
    pts.push({
      lng: +(from.lng + dLng * t + nx * k).toFixed(6),
      lat: +(from.lat + dLat * t + ny * k).toFixed(6),
    });
  }
  return pts;
}

/** 生成单段路线的步骤（距离 / 耗时 / 指引） */
function buildLeg(mode, from, to, seed) {
  const meta = MODE_META[mode] || MODE_META.walking;
  const distance = Math.max(120, haversine(from, to) * meta.detour);
  const polyline = interpolatePoints(from, to, seed + 1);
  const steps = [];

  if (mode === 'transit') {
    const walkIn = Math.max(120, Math.min(650, distance * 0.07));
    const ride = Math.max(300, distance - walkIn - 400);
    const line = pickLineName(seed);
    steps.push({
      kind: 'walk',
      instruction: `步行至「${from.name}」附近站点`,
      distance: Math.round(walkIn),
      duration: Math.round((walkIn / 1000 / 4.6) * 3600),
    });
    steps.push({
      kind: 'transit',
      instruction: `乘坐 ${line}，往「${to.name}」方向`,
      lineName: line,
      distance: Math.round(ride),
      duration: Math.round((ride / 1000 / 18) * 3600) + 240,
    });
    steps.push({
      kind: 'walk',
      instruction: `下车后步行至「${to.name}」`,
      distance: 400,
      duration: Math.round((0.4 / 4.6) * 3600),
    });
  } else {
    const templates = INSTRUCTIONS[mode] || INSTRUCTIONS.walking;
    const stepCount = distance > 2500 ? 4 : distance > 900 ? 3 : 2;
    for (let s = 0; s < stepCount; s += 1) {
      const isFirst = s === 0;
      const isLast = s === stepCount - 1;
      const tpl = templates[isLast ? 3 : isFirst ? 0 : s % 2 === 1 ? 1 : 2];
      const segDist = (distance / stepCount) * (0.85 + seededRandom(seed, s) * 0.3);
      steps.push({
        kind: mode === 'driving' ? 'drive' : mode === 'bicycling' ? 'ride' : 'walk',
        instruction: tr(tpl, { from: from.name, to: to.name, v: segDist }),
        distance: Math.round(segDist),
        duration: Math.round((segDist / 1000 / meta.speed) * 3600),
      });
    }
  }

  const duration = steps.reduce((a, s) => a + s.duration, 0);
  return { distance: Math.round(distance), duration, polyline, steps };
}

/**
 * 生成模拟路线（演示模式，无高德 Key 时使用）。
 * 支持每段不同的交通方式：modes 长度 = 地点数 - 1。
 */
export function buildMockRoute({ mode = 'walking', modes, stops = [] }) {
  const points = stops.filter((s) => Number.isFinite(s.lng) && Number.isFinite(s.lat));
  if (points.length < 2) throw new Error('至少需要两个地点');

  const legModes = normalizeModes(modes, points.length - 1, mode);

  const legs = [];
  const polyline = [];
  const steps = [];
  let totalDistance = 0;
  let totalDuration = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const m = legModes[i];
    const meta = MODE_META[m] || MODE_META.walking;
    const built = buildLeg(m, points[i], points[i + 1], i + 1);

    const legSteps = built.steps.map((s, k) => ({
      ...s,
      index: k + 1,
      mode: m,
      legIndex: i + 1,
    }));

    legs.push({
      index: i + 1,
      mode: m,
      modeLabel: meta.label,
      color: meta.color,
      from: points[i],
      to: points[i + 1],
      distance: built.distance,
      duration: built.duration,
      polyline: built.polyline,
      steps: legSteps,
    });

    totalDistance += built.distance;
    totalDuration += built.duration;

    const startAt = polyline.length ? 1 : 0;
    for (let p = startAt; p < built.polyline.length; p += 1) polyline.push(built.polyline[p]);
    for (const s of legSteps) steps.push({ ...s, index: steps.length + 1 });
  }

  const mixed = new Set(legModes).size > 1;
  const firstMeta = MODE_META[legModes[0]] || MODE_META.walking;

  return {
    source: 'mock',
    mode: mixed ? 'mixed' : legModes[0],
    mixed,
    modeLabel: mixed ? '混合交通' : firstMeta.label,
    color: mixed ? '#4b4b53' : firstMeta.color,
    distance: totalDistance,
    duration: totalDuration,
    polyline,
    legs,
    steps,
    origin: points[0],
    destination: points[points.length - 1],
  };
}
