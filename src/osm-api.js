import { distanceMeters } from './analysis.js';
import { scopeKey } from './site-scope.js';

export const maxQueryRadius = 1000;
export const osmSource = '© OpenStreetMap contributors · ODbL';
export const overpassEndpoint = 'https://overpass-api.de/api/interpreter';
export const alternateOverpass = 'https://overpass.private.coffee/api/interpreter';
export const asiaOverpass = 'https://ovp.dresel.systems/api-as/interpreter';
export const providerLabel = {
  primary: 'overpass-api.de', alternate: 'Private.coffee', asia: 'Dresel 亞洲'
};
export const nominatimEndpoint = 'https://nominatim.openstreetmap.org/search';
const facilityTags = 'amenity|shop|office|tourism|leisure|public_transport|railway';

export function buildQuery(q) {
  const { buildings, facilities, roads, green }=q;
  const {lat,lng,radius}=q.scope ? {lat:q.queryLat,lng:q.queryLng,radius:q.queryRadius} : q;
  if (!Number.isFinite(lat) || Math.abs(lat) > 85 || !Number.isFinite(lng) ||
      Math.abs(lng) > 180 || !(radius >= 1 && radius <= maxQueryRadius) || (!buildings && !facilities && !roads && !green)) {
    throw new Error('請選擇資料類型與 1–1,000 公尺的有效查詢範圍。');
  }
  const area = `(around:${radius},${lat},${lng})`;
  const selectors = [];
  if (buildings) selectors.push(`way["building"]["building"!="no"]${area};`, `rel["type"="multipolygon"]["building"]["building"!="no"]${area};`);
  if (facilities) selectors.push(`node[~"^(${facilityTags})$"~"."]${area};`, `node["highway"="bus_stop"]${area};`);
  if (roads) selectors.push(`way["highway"]["area"!="yes"]${area};`);
  if (green) selectors.push(
    `nwr["leisure"~"^(park|garden|nature_reserve|common|pitch|playground|sports_centre|recreation_ground)$"]${area};`,
    `nwr["landuse"~"^(grass|meadow|grassland|forest|reservoir|basin|recreation_ground)$"]${area};`,
    `nwr["natural"~"^(wood|scrub|heath|grassland|water|wetland)$"]${area};`,
    `nwr["place"="square"]${area};`, `wr["highway"="pedestrian"]["area"="yes"]${area};`,
    `wr["waterway"~"^(river|stream|canal|riverbank|drain|ditch)$"]${area};`);
  return `[out:json][timeout:20];(${selectors.join('')});out geom;`;
}

async function readJson(url, options = {}, timeoutMs = 15000) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await fetch(url, { ...options, signal, referrerPolicy: 'origin' });
    if (response.status === 429) throw new Error('請求過於頻繁，請稍後再試。');
    if ([408, 504].includes(response.status)) throw new Error('服務查詢逾時，請稍後再試或縮小範圍。');
    if (!response.ok) throw new Error(`服務目前無法回應（HTTP ${response.status}）。`);
    const content = await response.text();
    if (/<title>\s*OSM3S Response\s*<\/title>/i.test(content) && /runtime error/i.test(content)) {
      throw new Error('Overpass 服務端執行出錯，未取得地理資料。請稍後再試，或手動選擇另一個端點。');
    }
    try {
      return JSON.parse(content);
    } catch {
      throw new Error('服務回傳的內容不是有效 JSON。');
    }
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new Error('查詢逾時，請稍後再試或縮小範圍。');
    if (error instanceof TypeError) throw new Error('無法連線，可能是網路中斷、服務暫停或跨來源限制。');
    throw error;
  }
}

export async function fetchOsm(query, signal) {
  const params = new URLSearchParams({ data: buildQuery(query) });
  const endpoint = query.provider === 'asia' ? asiaOverpass : alternateOverpass;
  const data = ['alternate', 'asia'].includes(query.provider)
    ? await readJson(endpoint, { method: 'POST', body: params, signal }, 28000)
    : await readJson(`${overpassEndpoint}?${params}`, { signal }, 28000);
  if (!Array.isArray(data?.elements)) throw new Error('Overpass 回傳缺少 elements 資料。');
  if (data.remark && !data.elements.length) throw new Error('Overpass 無法完成查詢，請稍後再試或縮小範圍。');
  return data;
}

const searchCache = new Map();
let lastSearch = 0;

export async function searchPlaces(input) {
  const term = input.trim().replace(/\s+/g, ' ');
  if (!term) return [];
  const key = term.toLowerCase();
  if (searchCache.has(key)) return searchCache.get(key);
  const url = new URL(nominatimEndpoint);
  url.search = new URLSearchParams({ q: term, format: 'jsonv2', limit: '5', 'accept-language': 'zh-TW,zh,en' });
  const run = async () => {
    if (searchCache.has(key)) return searchCache.get(key);
    const cacheKey = 'sitelens-nominatim-v1';
    let saved = { last: 0, entries: [] };
    try {
      saved = JSON.parse(localStorage.getItem(cacheKey)) ?? saved;
    } catch { /* in-memory cache still works */ }
    const cached = saved.entries.find((entry) => entry.key === key && Date.now() - entry.time < 86400000);
    if (cached) return cached.results;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1100 - (Date.now() - Math.max(lastSearch, saved.last)))));
    lastSearch = Date.now();
    const save = () => {
      try { localStorage.setItem(cacheKey, JSON.stringify(saved)); } catch { /* storage unavailable */ }
    };
    saved.last = lastSearch;
    save();
    const payload = await readJson(url);
    const results = normalizePlaces(payload);
    searchCache.set(key, results);
    saved.entries = [{ key, time: Date.now(), results }, ...saved.entries.filter((entry) => entry.key !== key)].slice(0, 20);
    save();
    return results;
  };
  return globalThis.navigator?.locks ? navigator.locks.request('sitelens-nominatim', run) : run();
}

export function normalizePlaces(payload) {
  if (!Array.isArray(payload)) throw new Error('地址搜尋回傳格式錯誤。');
  return payload.flatMap((item) => {
    if (!item?.display_name || item.lat == null || item.lon == null || item.lat === '' || item.lon === '') return [];
    const lat = Number(item.lat), lng = Number(item.lon);
    return Math.abs(lat) <= 85 && Math.abs(lng) <= 180
      ? [{ lat, lng, name: item.name || item.display_name, address: item.display_name }] : [];
  });
}

export function coversQuery(previous, next) {
  if (['buildings','facilities','roads','green'].some((kind) => next[kind] && !previous[kind])) return false;
  if (previous.scope || next.scope) return scopeKey(previous)===scopeKey(next);
  return distanceMeters(previous, { latitude: next.lat, longitude: next.lng }) + next.radius <= previous.radius;
}

