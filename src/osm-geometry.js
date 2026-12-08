import { distanceMeters } from './analysis.js';
import { osmSource } from './osm-api.js';
import { inScope } from './site-scope.js';
import { featureDistance, greenClass, roadClass, trafficClass, validGeometry } from './spatial.js';
import { isBuildingPart, recordedBuilding } from './height-data.js';

function facilityCategory(tags) {
  const { amenity, leisure, public_transport, railway, highway, office, shop, tourism } = tags;
  if (/^(school|college|university|kindergarten|library)$/.test(amenity)) return '教育';
  if (/^(hospital|clinic|doctors|pharmacy|dentist)$/.test(amenity) || tags.healthcare) return '醫療';
  if (trafficClass(tags)) return '交通';
  if (amenity === 'place_of_worship') return '宗教';
  if (/^(park|garden|nature_reserve)$/.test(leisure)) return '綠地';
  if (/^(theatre|cinema|arts_centre)$/.test(amenity) || /^(museum|gallery|artwork)$/.test(tourism)) return '文化';
  if (/^(police|fire_station|townhall|post_office|community_centre)$/.test(amenity)) return '公共設施';
  if (shop || office || /^(restaurant|cafe|fast_food|marketplace|bank)$/.test(amenity)) return '商業';
  return '待分類';
}

export function convertOsm(data, convert, fetchedAt) {
  const unique = [...new Map(data.elements.filter((e) => e && e.type && e.id != null)
    .map((e) => [`${e.type}/${e.id}`, e])).values()];
  const source = { ...data, elements: unique };
  const converted = convert(source, { flatProperties: false });
  const byId = new Map(unique.map((e) => [`${e.type}/${e.id}`, e]));
  const features = converted.features.flatMap((feature) => {
    const original = byId.get(feature.id);
    const tags = original?.tags ?? feature.properties?.tags ?? {};
    const kind = feature.geometry?.type;
    const building = tags.building && tags.building !== 'no';
    if (building && isBuildingPart(tags)) return [];
    const isArea = kind === 'Polygon' || kind === 'MultiPolygon';
    const isLine = kind === 'LineString' || kind === 'MultiLineString';
    const green = greenClass(tags);
    const road = isLine && tags.highway && tags.area !== 'yes';
    if (feature.properties?.tainted || !original?.tags || !validGeometry(feature.geometry) ||
        !((isArea && building) || isLine || kind === 'Point' || green)) return [];
    const type = isArea && building ? 'building' : road ? 'road' : green ? 'green' : isLine ? 'line' : 'facility';
    const record = recordedBuilding({tags});
    return [{
      ...feature,
      properties: {
        osm_type: original.type, osm_id: original.id, name: tags['name:zh-Hant'] ?? tags.name ?? null,
        tags, category: type === 'road' ? roadClass(tags.highway) : type === 'green' ? green : type === 'facility' ? facilityCategory(tags) : '未知機能', kind: type,
        height: record.raw, levels: tags['building:levels'] ?? null,
        min_height: tags.min_height ?? null, roof: Object.fromEntries(Object.entries(tags).filter(([key]) => key.startsWith('roof:'))),
        height_source: record.key, road_type: tags.highway ?? null,
        ...(type === 'road' ? { width: tags.width ?? null, lanes: tags.lanes ?? null,
          oneway: tags.oneway ?? null, maxspeed: tags.maxspeed ?? null } : {}),
        classification_basis: type === 'road' ? `OSM highway=${tags.highway}` : type === 'green' ? 'OSM leisure、landuse、natural、place、highway 或 waterway 標籤' : type === 'facility' ? 'OSM 點位標籤' : null,
        source: osmSource, license: 'https://opendatacommons.org/licenses/odbl/1-0/',
        fetched_at: fetchedAt, simulated: false, estimated: false,
        completeness: tags.name ? '有名稱' : '名稱未知'
      }
    }];
  });
  const buildings = features.filter((feature) => feature.properties.kind === 'building');
  const facilities = features.filter((feature) => feature.geometry.type === 'Point').map((feature) =>
    feature.properties.kind === 'facility' ? feature : { ...feature, properties: { ...feature.properties, kind:'facility', category:facilityCategory(feature.properties.tags) } });
  return { buildings, facilities, features, partial: Boolean(data.remark) || converted.features.some((f) => f.properties?.tainted),
    fetchedAt, osmTimestamp: data.osm3s?.timestamp_osm_base ?? null };
}

function touchesRing(ring, center, radius) {
  // 局部等距近似只用於縮小快取的建築顯示範圍。
  const unit = Math.PI * 6371000 / 180;
  const factor = unit * Math.cos(center.lat * Math.PI / 180);
  const projected = ring.map(([lon, lat]) => [(((lon - center.lng + 540) % 360) - 180) * factor, (lat - center.lat) * unit]);
  let inside = false;
  let touches = false;
  for (let i = 1; i < projected.length; i++) {
    const [x, y] = projected[i - 1], [u, v] = projected[i];
    if ((y > 0) !== (v > 0) && x - y * (u - x) / (v - y) > 0) inside = !inside;
    const dx = u - x, dy = v - y;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length)) : 0;
    if (Math.hypot(x + t * dx, y + t * dy) <= radius) touches = true;
  }
  return { inside, touches };
}

export function visibleOsm(result, query) {
  if(query.scope) {
    const filter=(values)=>values.filter(f=>inScope(f,query.scope));
    return {
      points:query.facilities?filter(result.facilities):[],
      outlines:query.buildings?filter(result.buildings):[],
      roads:query.roads?filter((result.features??[]).filter(f=>f.properties.kind==='road')):[],
      green:query.green?filter((result.features??[]).filter(f=>f.properties.kind==='green')):[]
    };
  }
  const { buildings, facilities, radius } = query;
  const points = facilities ? result.facilities.filter(({ geometry }) =>
    distanceMeters(query, { latitude: geometry.coordinates[1], longitude: geometry.coordinates[0] }) <= radius) : [];
  const outlines = buildings ? result.buildings.filter(({ geometry }) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polygons.some((polygon) => {
      const [outer, ...holes] = polygon.map((ring) => touchesRing(ring, query, radius));
      return outer.touches || (outer.inside && (!holes.some((hole) => hole.inside) || holes.some((hole) => hole.touches)));
    });
  }) : [];
  const spatial = (kind) => (result.features ?? []).filter((f) => f.properties.kind === kind && featureDistance(f.geometry, query) <= radius);
  return { points, outlines, roads: query.roads ? spatial('road') : [], green: query.green ? spatial('green') : [] };
}

