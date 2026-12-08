import { coversQuery, fetchOsm, maxQueryRadius, providerLabel, searchPlaces } from './osm-api.js';
import { convertOsm, visibleOsm } from './osm-geometry.js';
import { buildingUse, readBuildingFile } from './buildings.js';
import { trafficClass } from './spatial.js';
import { scopeKey } from './site-scope.js';
const kinds = { buildings:'建築', facilities:'設施', roads:'道路', green:'綠地及開放空間' };

export function connectGeodata({ map, current, selectPlace, selectRadius, toggleImported, onBuildings, onQuantData=()=>{}, onQuantFailure=()=>{} }) {
  const byId = (id) => document.getElementById(id);
  const message = byId('osm-status');
  const searchButton = byId('place-search-button');
  const searchStatus = byId('place-status');
  const matches = byId('place-results');
  const cache = [];
  let displayed;
  let pending;
  let localSequence = 0;

  function sourceNotice(outlines, origin) {
    byId('building-source').textContent = outlines.length
      ? `${origin} · ${outlines.length} 棟可查詢向量建築。點選填色輪廓查看資訊。`
      : '目前尚未載入可分析的建築向量資料，底圖上的建築無法直接查詢資訊。';
    const counts = new Map();
    for (const { properties } of outlines) {
      const { category } = buildingUse(properties.tags);
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    byId('building-use-counts').textContent = [...counts].map(([name, count]) => `${name} ${count} 棟`).join('、');
  }

  for (const [id, kind] of [['show-osm-buildings', 'buildings'], ['show-osm-points', 'points']]) {
    byId(id).addEventListener('change', (event) => map.showOsmLayer(kind, event.target.checked));
  }

  function query() {
    return {
      ...current(),
      buildings: byId('osm-buildings').checked,
      facilities: byId('osm-facilities').checked,
      roads: byId('osm-roads').checked,
      green: byId('osm-green').checked,
      provider: byId('osm-provider').value
    };
  }

  function setBusy(active) {
    byId('osm-start').disabled = active;
    byId('osm-cancel').disabled = !active;
  }

  function context(q) {
    return q.scope ? `${q.name} · 基地緩衝 ${q.radius} m · 候選圓 ${q.queryLat.toFixed(5)}, ${q.queryLng.toFixed(5)}／${q.queryRadius} m`
      : `${q.name}（${q.lat.toFixed(5)}, ${q.lng.toFixed(5)}），半徑 ${q.radius.toLocaleString('zh-TW')} 公尺`;
  }

  function setLayers(outlines, points, roads, green, coverage) {
    const traffic = points.flatMap((f) => {
      const category = trafficClass(f.properties.tags ?? {});
      return category ? [{ ...f, properties: { ...f.properties, kind:'traffic', category, classification_basis:'OSM 交通節點標籤' } }] : [];
    });
    const trafficIds = new Set(traffic.map(({ id }) => id));
    map.setOsmFeatures(outlines, points.filter(({ id }) => !trafficIds.has(id)));
    map.setSpatialData({ roads, green, traffic }, outlines, coverage);
    onBuildings(outlines);
    const promoted = new Map(traffic.map(f=>[f.id,f]));
    onQuantData({buildings:outlines,roads,green,points:points.map(f=>promoted.get(f.id)??f),coverage});
    toggleImported(byId('osm-display-mode').value !== 'replace');
    byId('osm-source-info').hidden = false;
  }

  function paint(parts, q, failures = {}) {
    const view = { outlines:[], points:[], roads:[], green:[] };
    const keys = { buildings:'outlines', facilities:'points', roads:'roads', green:'green' };
    const statusLines = Object.entries(kinds).map(([kind,label]) => {
      const entry = parts[kind], problem = failures[kind];
      if (!entry) return `${label} · ${problem ? `失敗：${problem}` : '尚未取得'}`;
      view[keys[kind]] = visibleOsm(entry.result, { ...q, buildings:false, facilities:false, roads:false, green:false, [kind]:true })[keys[kind]];
      const count = view[keys[kind]].length;
      const state = entry.result.partial ? '部分成功' : count ? '成功' : '成功，範圍內無物件';
      const candidateCount = kind==='buildings' ? entry.result.buildings.length : kind==='facilities' ? entry.result.facilities.length :
        entry.result.features.filter(f=>f.properties.kind===(kind==='roads'?'road':'green')).length;
      return `${label} · ${state}（${count} 筆；轉換後候選 ${candidateCount} 筆） · ${entry.cached ? '沿用快取 · ' : ''}${providerLabel[entry.query.provider]} · ${new Date(entry.result.fetchedAt).toLocaleString('zh-TW')} · 來源範圍 ${context(entry.query)}${problem ? ` · 重查失敗，沿用同範圍資料：${problem}` : ''}`;
    });
    if (Object.keys(parts).length) {
      const coverage = { query:q, failures, sources:Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,{query:v.query, fetched_at:v.result.fetchedAt, partial:v.result.partial}])) };
      displayed = { parts, query:q };
      setLayers(view.outlines, view.points, view.roads, view.green, coverage);
      sourceNotice(view.outlines, 'OSM 即時或暫存結果');
    } else if(Object.keys(failures).length) onQuantFailure(failures);
    const prior = !Object.keys(parts).length && displayed?.query ? `\n地圖仍顯示舊成果：${context(displayed.query)}。` : '';
    byId('osm-source-detail').textContent = `查詢 ${context(q)}\n${statusLines.join('\n')}\n交通節點由已取得設施點位分類。${prior}`;
    byId('osm-source-info').hidden = false;
    message.textContent = Object.keys(failures).length
      ? (Object.keys(parts).length ? '部分查詢失敗，已保留相同範圍的成功成果。' : '查詢失敗。若有舊圖層，仍為原查詢成果。')
      : Object.values(parts).some((p)=>p.result.partial) ? '分析完成，部分來源回應不完整。' : '分析完成。';
  }

  function find(query) {
    const now = Date.now();
    return cache.find((entry) => entry.query.provider === query.provider &&
      now - Date.parse(entry.result.fetchedAt) < 600000 && coversQuery(entry.query, query));
  }

  function cancel() {
    if (!pending) return;
    pending.abort();
    pending = undefined;
    setBusy(false);
  }

  function changed() {
    const wasPending = Boolean(pending);
    cancel();
    if (!displayed && !wasPending) return;
    message.textContent = `分析條件已變更，請按開始分析。相符合的資料會沿用快取。${displayed ? ' 地圖保留上一份向量，請參考來源與範圍說明。' : ''}`;
  }

  byId('place-search').addEventListener('submit', async (event) => {
    event.preventDefault();
    const term = byId('place-query').value.trim();
    if (!term || searchButton.disabled) return;
    searchButton.disabled = true;
    matches.replaceChildren();
    searchStatus.textContent = '正在搜尋地點…';
    try {
      const places = await searchPlaces(term);
      for (const place of places) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `${place.address}（${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}）`;
        button.addEventListener('click', () => {
          selectPlace(place);
          searchStatus.textContent = `已定位到 ${place.name}。`;
          matches.replaceChildren();
        });
        const item = document.createElement('li');
        item.append(button);
        matches.append(item);
      }
      searchStatus.textContent = places.length ? `有 ${places.length} 筆結果，請選擇基地。` : '查無結果。可更換關鍵字、輸入座標或在地圖選點。';
    } catch (error) {
      searchStatus.textContent = `搜尋失敗。${error.message}`;
    } finally {
      searchButton.disabled = false;
    }
  });

  byId('osm-cancel').addEventListener('click', () => {
    cancel();
    message.textContent = displayed ? '已取消查詢，保留上一份成果。' : '已取消查詢。';
  });
  for (const id of ['osm-buildings', 'osm-facilities', 'osm-roads', 'osm-green', 'osm-provider']) byId(id).addEventListener('change', changed);
  byId('osm-display-mode').addEventListener('change', () => {
    toggleImported(!displayed || byId('osm-display-mode').value !== 'replace');
  });
  async function loadVectors(mode, label, read) {
    const attempt = ++localSequence;
    cancel();
    message.textContent = '正在讀取建築向量…';
    try {
      const data = await read();
      if (attempt !== localSequence) return;
      const source = mode === 'snapshot'
        ? { ...data, features:data.features.filter((f) => !['road','green'].includes(f.properties?.kind)) }
        : data;
      const result = readBuildingFile(source, mode, label);
      if (mode === 'snapshot') {
        selectPlace(data.query);
        selectRadius(data.query.radius);
      }
      displayed = { mode };
      const extras = mode === 'snapshot' ? data.features : [];
      const roads = extras.filter((f) => f.properties.kind === 'road');
      const green = extras.filter((f) => f.properties.kind === 'green');
      setLayers(result.outlines, result.points, roads, green, { query:data.query, offline:mode === 'snapshot', sources:data.sources });
      toggleImported(byId('osm-display-mode').value !== 'replace');
      sourceNotice(result.outlines, label);
      byId('osm-source-info').hidden = false;
      const scope = mode === 'snapshot' ? `原始查詢 ${context(data.query)}。取得時間 ${new Date(data.fetched_at).toLocaleString('zh-TW')}。` : '顯示檔案中的建築輪廓，完整性依提供的資料而定。';
      const offlineDetail = mode === 'snapshot' ? ['roads','green'].map((kind) => {
        const source = data.sources?.[kind];
        if (!source) return `${kinds[kind]} · 未保存`;
        const count = kind === 'roads' ? roads.length : green.length;
        const state = source.partial ? '部分成功' : count ? '成功' : '成功，無物件';
        return `${kinds[kind]} · ${state}（${count} 筆） · ${providerLabel[source.query?.provider] ?? 'OSM'} · ${new Date(source.fetched_at).toLocaleString('zh-TW')}`;
      }).join('\n') : '';
      byId('osm-source-detail').textContent = `${label}。${scope}建築 ${result.outlines.length} 筆、設施點 ${result.points.length} 筆。\n${offlineDetail}`;
      message.textContent = `已載入${label}。${result.rejected ? `已略過 ${result.rejected} 筆無效或非建築面資料。` : ''}`;
    } catch (error) {
      if (attempt === localSequence) message.textContent = `讀取失敗。${error.message}${displayed ? ' 保留上一份成果。' : ''}`;
    }
  }
  byId('load-osm-snapshot').addEventListener('click', () => {
    void loadVectors('snapshot', '先前保存的真實 OSM 資料', async () => {
      const response = await fetch(new URL('../data/fengjia-osm-100m.geojson', import.meta.url));
      if (!response.ok) throw new Error('示範檔案未載入，請重新整理。');
      const original = await response.json();
      const extra = await fetch(new URL('../data/fengjia-b2.geojson', import.meta.url)).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (!extra || extra.query.lat !== original.query.lat || extra.query.lng !== original.query.lng || extra.query.radius !== original.query.radius) return original;
      const base = { query:original.query, fetched_at:original.fetched_at };
      return { ...original, sources:{ buildings:base, facilities:base, ...extra.sources }, features:[...original.features,...extra.features] };
    });
  });
  byId('building-file').addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (file) void loadVectors('local', `使用者匯入：${file.name}`, async () => JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
    event.target.value = '';
  });
  byId('osm-start').addEventListener('click', async () => {
    if (pending) return;
    const requested = query();
    ++localSequence;
    const active = Object.keys(kinds).filter((key) => requested[key]);
    if (requested.invalidScope || (requested.scope && requested.queryRadius>maxQueryRadius)) {
      message.textContent='緩衝未能建立有效候選圓，或超出既有 1,000 公尺的查詢上限。請檢查基地或縮小緩衝距離。';
      return;
    }
    if (!(requested.radius >= 1 && requested.radius <= maxQueryRadius) || !active.length) {
      message.textContent = '請選擇至少一種資料，並設定 1–1,000 公尺的 API 查詢半徑。';
      return;
    }
    if (typeof window.osmtogeojson !== 'function') {
      message.textContent = '地理資料轉換元件未載入，請重新整理。';
      return;
    }
    const request = new AbortController();
    pending = request;
    setBusy(true);
    const sameScope = displayed?.query && displayed.query.lat === requested.lat && displayed.query.lng === requested.lng &&
      displayed.query.radius === requested.radius && displayed.query.provider === requested.provider &&
      scopeKey(displayed.query) === scopeKey(requested);
    const parts = sameScope ? { ...displayed.parts } : {};
    const failures = {};
    try {
      for (const kind of active) {
        const section = { ...requested, buildings:false, facilities:false, roads:false, green:false, [kind]:true };
        const hit = find(section);
        if (hit) {
          parts[kind] = { ...hit, cached:true };
          continue;
        }
        message.textContent = `正在取得${kinds[kind]}…`;
        try {
          const raw = await fetchOsm(section, request.signal);
          if (pending !== request) return;
          const result = convertOsm(raw, window.osmtogeojson, new Date().toISOString());
          parts[kind] = { query:section, result };
          if (!result.partial) {
            cache.unshift(parts[kind]);
            if (cache.length > 16) cache.pop();
          }
        } catch (error) {
          if (pending !== request) return;
          failures[kind] = error.message;
        }
      }
      paint(parts, requested, failures);
    } finally {
      if (pending === request) {
        pending = undefined;
        setBusy(false);
      }
    }
  });
  return { changed };
}

