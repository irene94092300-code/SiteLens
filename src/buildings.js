const earth = 6371000;
const rad = Math.PI / 180;
const deltaLon = (lon) => ((lon + 540) % 360) - 180;

const functions = new Map([
  ['住宅', ['residential', 'apartments', 'house', 'detached', 'terrace', 'dormitory', 'semidetached_house']],
  ['商業', ['commercial', 'retail', 'supermarket', 'hotel']],
  ['教育', ['school', 'university', 'college', 'kindergarten']],
  ['醫療', ['hospital', 'clinic']],
  ['宗教', ['church', 'chapel', 'mosque', 'temple', 'synagogue', 'religious']],
  ['產業與辦公', ['industrial', 'warehouse', 'office']],
  ['公共設施', ['civic', 'government', 'fire_station']],
  ['文化與娛樂', ['museum', 'theatre', 'sports_hall']]
]);

export function buildingUse(tags = {}) {
  const field = tags['building:use'] ? 'building:use' : 'building';
  const value = typeof tags[field] === 'string' ? tags[field] : '';
  const uses = value.split(';').map((part) => part.trim());
  const known = uses.map((use) => [...functions].find(([, values]) => values.includes(use))?.[0]);
  if (!known.length || known.some((category) => !category)) {
    return { category: '未知機能', basis: value ? `${field}=${value}，無法確認整棟機能` : '缺少可確認整棟機能的建築標籤' };
  }
  const distinct = [...new Set(known)];
  return { category: distinct.length > 1 ? `複合使用（${distinct.join('、')}）` : distinct[0], basis: `${field}=${value}` };
}

const polygons = (geometry) => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
const pairs = (ring) => ring.slice(1).map((point, index) => [ring[index], point]);

export function footprintArea(geometry) {
  function ringArea(ring) {
    const sum = pairs(ring).reduce((total, [[a, b], [c, d]]) =>
      total + deltaLon(c - a) * rad * (Math.sin(b * rad) + Math.sin(d * rad)), 0);
    return Math.abs(sum * earth ** 2 / 2);
  }
  return polygons(geometry).reduce((total, [outer, ...holes]) =>
    total + Math.max(0, ringArea(outer) - holes.reduce((sum, ring) => sum + ringArea(ring), 0)), 0);
}

export function buildingDistance(geometry, site) {
  function ringInfo(ring) {
    const factor = earth * rad;
    const projected = ring.map(([lon, lat]) => [
      deltaLon(lon - site.lng) * factor * Math.cos(site.lat * rad), (lat - site.lat) * factor
    ]);
    let inside = false;
    let distance = Infinity;
    for (const [[x, y], [u, v]] of pairs(projected)) {
      if ((y > 0) !== (v > 0) && x - y * (u - x) / (v - y) > 0) inside = !inside;
      const dx = u - x, dy = v - y;
      const length = dx * dx + dy * dy;
      const t = length ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length)) : 0;
      distance = Math.min(distance, Math.hypot(x + t * dx, y + t * dy));
    }
    return { inside, distance };
  }

  return polygons(geometry).reduce((nearest, polygon) => {
    const [outer, ...holes] = polygon.map(ringInfo);
    if (outer.inside && !holes.some(({ inside }) => inside)) return 0;
    return holes.reduce((distance, hole) => Math.min(distance, hole.distance), Math.min(nearest, outer.distance));
  }, Infinity);
}

function validPosition(point) {
  return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
}

function validRing(ring) {
  return Array.isArray(ring) && ring.length >= 4 && ring.every(validPosition) &&
    ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
}

function validPolygon(polygon) {
  return Array.isArray(polygon) && Boolean(polygon.length) && polygon.every(validRing);
}

export function readBuildingFile(data, mode, label) {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('請選擇 GeoJSON FeatureCollection。');
  const outlines = [];
  const points = [];
  let rejected = 0;
  for (const feature of data.features) {
    const g = feature?.geometry;
    const p = feature?.properties ?? {};
    if (mode === 'snapshot' && feature?.type === 'Feature' && g?.type === 'Point' && validPosition(g.coordinates)) {
      points.push(feature);
      continue;
    }
    const valid = g?.type === 'Polygon' ? validPolygon(g.coordinates) :
      g?.type === 'MultiPolygon' && Array.isArray(g.coordinates) && Boolean(g.coordinates.length) && g.coordinates.every(validPolygon);
    if (feature?.type !== 'Feature' || !valid || !footprintArea(g)) {
      rejected++;
      continue;
    }
    const tags = p.tags && typeof p.tags === 'object' && !Array.isArray(p.tags) ? p.tags : {};
    outlines.push({
      type: 'Feature', id: feature.id ?? p.id, geometry: g,
      properties: { ...p, tags, kind: 'building', source: p.source || label, data_mode: mode,
        name: p.name ?? tags.name, height: p.height ?? tags.height, levels: p.levels ?? tags['building:levels'] }
    });
  }
  if (!outlines.length) throw new Error('沒有有效的 Polygon 或 MultiPolygon 建築輪廓。');
  return { outlines, points, rejected };
}

export function buildingPopup(feature, site, effective) {
  const p = feature.properties;
  const use = buildingUse(p.tags);
  const number = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 1 });
  const root = document.createElement('div');
  root.className = 'building-info';
  const heading = document.createElement('strong');
  heading.textContent = p.name || '未命名建築';
  root.append(heading);
  const id = feature.id ?? (p.osm_type && p.osm_id != null ? `${p.osm_type}/${p.osm_id}` : '未知');
  for (const [key, value] of [
    ['識別碼', id], ['使用機能', effective?.category ?? use.category], ['原始機能', use.category], ['原始分類依據', use.basis],
    ['輪廓面積（平面占地）', `${number.format(footprintArea(feature.geometry))} m²`],
    ['樓層數', effective?.levels ?? p.levels ?? '未知'], ['原始樓層', p.levels ?? '未知'],
    ['高度（原始記錄）', p.height ?? '未知'],
    ['有效高度', effective?.height == null ? '未知' : `${effective.height} 公尺（${effective.heightMode}）`],
    ...(effective?.estimate == null ? [] : [['推估公式', `${effective.levels} 層 × ${effective.edit.floorHeight} 公尺／層`]]),
    ...(effective?.edit ? [['調查來源', effective.edit.source || '未註明'], ['調查備註', effective.edit.note || '—'],
      ['修改時間', new Date(effective.edit.at).toLocaleString('zh-TW')]] : []),
    ['距離', `${number.format(buildingDistance(feature.geometry, site))} 公尺（基地中心至輪廓，局部投影近似）`],
    ['資料來源', p.source || '未註明'], ['資料取得日期', p.fetched_at ? String(p.fetched_at).slice(0, 10) : '未知'],
    ['是否推估', p.estimated === true ? '來源標記為推估' : p.estimated === false ? '否，採來源記錄' : '來源未註明，SiteLens 未推估']
  ]) {
    const row = document.createElement('div');
    row.textContent = `${key}：${value}`;
    root.append(row);
  }
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '原始 OpenStreetMap 標籤';
  const tags = document.createElement('pre');
  tags.textContent = Object.keys(p.tags ?? {}).length ? JSON.stringify(p.tags, null, 2) : '未提供';
  details.append(summary, tags);
  root.append(details);
  return root;
}

