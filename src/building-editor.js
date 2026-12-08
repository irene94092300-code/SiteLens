import { buildingUse, buildingDistance } from './buildings.js';
import { palettes, storageKey, buildingIdentity, effectiveBuilding, groupFor, readEditFile, validateEdit } from './building-edits.js';
import { downloadExport } from './exports.js';

export function connectBuildingEditor(map, current, onEdits=()=>{}, onStyle=()=>{}, environmentStyle=()=>null) {
  const byId = (id) => document.getElementById(id);
  const val = (id) => byId(id).value;
  const checked = (id) => byId(id).checked;
  const message = (text) => { byId('be-status').textContent = text; };
  const styles = new Map();
  const selected = new Set();
  let features = [];
  let edits = new Map();
  let history = [];
  let previous;

  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored) {
      edits = new Map(readEditFile(stored).map((edit) => [edit.key, edit]));
      history = Array.isArray(stored.history) ? stored.history.filter((line) => typeof line === 'string').slice(0, 50) : [];
    }
  } catch {
    message('無法讀取本機修正。請保留先前匯出的調查檔案。');
  }

  function effective(feature) { return effectiveBuilding(feature, edits, buildingUse(feature.properties.tags)); }
  const editing = () => checked('be-mode');
  const figure = () => checked('be-figure');
  const group = (feature) => groupFor(effective(feature).category);

  map.setBuildingPresentation({
    isEditing: editing,
    effective,
    onSelect(feature) {
      const { key } = buildingIdentity(feature);
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      render();
    },
    style(feature) {
      const options = styles.get(group(feature));
      const active = editing() && selected.has(buildingIdentity(feature).key);
      const heightStyle=environmentStyle(feature,effective(feature));
      return {
        visible: Boolean(heightStyle) || figure() || options.visible.checked,
        fillColor: figure() ? val('be-figure-ink') : options.color.value,
        fillOpacity: figure() ? Number(val('be-figure-opacity')) / 100 : Number(options.opacity.value) / 100,
        opacity: 1, stroke: active || figure() || options.stroke.checked,
        color: active ? '#713f32' : figure() ? '#737771' : '#625d54',
        weight: active ? 3 : 1,
        ...heightStyle
      };
    }
  });

  for (const [name, color] of Object.entries(palettes)) {
    for (const id of ['be-category', 'be-select-category']) byId(id).append(new Option(name, name));
    const row = document.createElement('div');
    row.className = 'building-style-row';
    const label = document.createElement('label');
    const visible = document.createElement('input');
    visible.type = 'checkbox';
    visible.checked = true;
    label.append(visible, name);
    const ink = document.createElement('input');
    ink.type = 'color';
    ink.value = color;
    ink.setAttribute('aria-label', `${name}填色`);
    const opacity = document.createElement('input');
    opacity.type = 'range';
    opacity.min = '0'; opacity.max = '100'; opacity.value = '72';
    opacity.setAttribute('aria-label', `${name}不透明度`);
    const stroke = document.createElement('input');
    stroke.type = 'checkbox';
    stroke.checked = true;
    stroke.setAttribute('aria-label', `${name}顯示外框`);
    row.append(label, ink, opacity, stroke);
    row.addEventListener('input', render);
    byId('be-styles').append(row);
    styles.set(name, { visible, color: ink, opacity, stroke });
  }

  function render() {
    byId('be-selection').textContent = `已選取 ${selected.size} 棟`;
    byId('be-map-mode').textContent = editing() ? `建築編輯 · ${selected.size} 棟` : figure() ? '建築虛實' : byId('env-height').checked ? '建築高度' : '都市機能';
    byId('be-form').hidden = !editing();
    for (const id of ['be-apply', 'be-clear-height', 'be-restore']) byId(id).disabled = !selected.size;
    byId('be-undo').disabled = !previous;
    byId('be-export-data').disabled = !features.length;
    const totals = new Map();
    for (const feature of features) {
      const category = group(feature);
      totals.set(category, (totals.get(category) ?? 0) + 1);
    }
    const rows = [];
    for (const [category, count] of totals) {
      const row = document.createElement('li');
      row.dataset.mapHidden = String(!styles.get(category).visible.checked);
      const mark = document.createElement('i');
      mark.className = 'building-key';
      mark.style.backgroundColor = styles.get(category).color.value;
      row.append(mark, `${category} ${count} 棟（${(100 * count / features.length).toFixed(1)}%）`);
      const bar = document.createElement('span');
      bar.className = 'building-bar';
      bar.setAttribute('aria-hidden', 'true');
      bar.style.width = `${100 * count / features.length}%`;
      bar.style.backgroundColor = styles.get(category).color.value;
      row.append(bar);
      rows.push(row);
    }
    byId('be-legend').replaceChildren(...rows);
    byId('be-summary').textContent = features.length
      ? `目前載入 ${features.length} 棟。未知機能 ${totals.get('未知機能') ?? 0} 棟。占比以載入建築棟數計算。`
      : '載入建築資料後顯示棟數及機能占比。';
    byId('be-history').textContent = history.join('\n') || '尚無修改紀錄。';
    map.refreshBuildings();
    onStyle();
  }

  function commit(next, label, remember = true) {
    const updatedHistory = [`${new Date().toLocaleString('zh-TW')} · ${label}`, ...history].slice(0, 50);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ type: 'SiteLensBuildingEdits', version: 1, edits: [...next.values()], history: updatedHistory }));
    } catch {
      message('本機儲存失敗，未套用修改。');
      return false;
    }
    if (remember) previous = edits;
    edits = next;
    history = updatedHistory;
    message(label);
    render();
    onEdits();
    return true;
  }

  function selectMatching(predicate) {
    for (const feature of features) if (predicate(feature)) selected.add(buildingIdentity(feature).key);
    render();
  }

  byId('be-mode').addEventListener('change', () => {
    selected.clear();
    render();
  });
  const applyFigure = () => {
    map.setFigureMode(figure(), val('be-figure-bg'));
    render();
  };
  for (const id of ['be-figure', 'be-figure-bg', 'be-figure-ink', 'be-figure-opacity']) byId(id).addEventListener('input', applyFigure);
  byId('be-select-all').addEventListener('click', () => {
    const { site, radius } = current();
    selectMatching((feature) => buildingDistance(feature.geometry, site) <= radius);
  });
  byId('be-select-group').addEventListener('click', () => selectMatching((feature) => group(feature) === val('be-select-category')));
  byId('be-select-unknown').addEventListener('click', () => selectMatching((feature) => group(feature) === '未知機能'));
  byId('env-pick-levels').onclick=()=>{
    if(map.leaflet.getContainer().classList.contains('site-tool')){
      byId('env-assumption-status').textContent='請先完成基地繪製或編輯。';
      return;
    }
    const match=(feature)=>{const h=effective(feature);return h.height==null&&h.levels!=null;};
    if(!features.some(match)){
      byId('env-assumption-status').textContent='本批資料沒有可依已知樓層推估的建築。仍可啟用示意高度。';
      return;
    }
    const mode=byId('be-mode');
    if(!mode.checked){mode.checked=true;mode.dispatchEvent(new Event('change'));}
    selected.clear();
    byId('be-height').value='';
    byId('be-levels').value='';
    byId('be-estimate').checked=true;
    selectMatching(match);
    byId('be-floor-height').focus();
    message(`已選取 ${selected.size} 棟有樓層但缺高度的建築。請填每層高度後確認套用。`);
  };
  byId('be-clear').addEventListener('click', () => { selected.clear(); render(); });
  byId('be-cancel').addEventListener('click', () => {
    byId('be-form').reset();
    selected.clear();
    message('已取消本次編輯。');
    render();
  });
  byId('be-reset').addEventListener('click', () => {
    for (const [name, style] of styles) {
      style.color.value = palettes[name]; style.opacity.value = '72';
      style.visible.checked = true; style.stroke.checked = true;
    }
    byId('be-figure-bg').value = '#f4f2ec';
    byId('be-figure-ink').value = '#858984';
    byId('be-figure-opacity').value = '85';
    applyFigure();
  });

  function changeSelected(kind) {
    const targets = features.filter((feature) => selected.has(buildingIdentity(feature).key));
    if (!targets.length) return;
    const next = new Map(edits);
    try {
      const category = val('be-category') || undefined;
      const levels = val('be-levels') === '' ? undefined : Number(val('be-levels'));
      const manual = val('be-height') === '' ? undefined : Number(val('be-height'));
      const estimate = checked('be-estimate');
      if (kind === 'apply') {
        if (estimate && manual !== undefined) throw new Error('請擇一使用人工高度或樓層推估。');
        if (!category && levels === undefined && manual === undefined && !estimate) throw new Error('請選擇機能，或輸入樓層與高度設定。');
      }
      for (const feature of targets) {
        const existing = effective(feature);
        const { key, geometry } = existing;
        if (kind === 'restore') { next.delete(key); continue; }
        if (kind === 'clear' && !existing.edit) continue;
        const update = { ...existing.edit, key, geometry, at: new Date().toISOString() };
        if (kind === 'clear') {
          Object.assign(update, { levels: undefined, heightMode: undefined, height: undefined, floorHeight: undefined });
          if (!update.category) { next.delete(key); continue; }
        } else {
          if (category) update.category = category;
          if (levels !== undefined) update.levels = levels;
          if (manual !== undefined) Object.assign(update, { heightMode: 'manual', height: manual });
          if (estimate) {
            const known = levels ?? existing.levels;
            if (!(Number.isFinite(Number(known)) && Number(known) > 0)) throw new Error('選取中有建築缺少樓層數。請先補充樓層，再推估高度。');
            Object.assign(update, { heightMode: 'estimate', floorHeight: Number(val('be-floor-height')) });
          }
          if (val('be-source').trim()) update.source = val('be-source').trim();
          if (val('be-note').trim()) update.note = val('be-note').trim();
        }
        next.set(key, validateEdit(update));
      }
      const label = { apply: '套用調查修正', clear: '清除樓層及高度修正', restore: '恢復原始資料' }[kind];
      if (!window.confirm(`確定對 ${targets.length} 棟建築${label}？`)) return;
      const details = kind === 'apply' ? [
        category, levels === undefined ? '' : `${levels} 層`,
        manual === undefined ? '' : `人工高度 ${manual} 公尺`,
        estimate ? `推估每層 ${val('be-floor-height')} 公尺` : '',
        val('be-source').trim()
      ].filter(Boolean).join('、') : '';
      commit(next, `${label} · ${targets.length} 棟${details ? ` · ${details}` : ''}`);
    } catch (error) {
      message(error.message);
    }
  }

  byId('be-form').addEventListener('submit', (event) => { event.preventDefault(); changeSelected('apply'); });
  byId('be-clear-height').addEventListener('click', () => changeSelected('clear'));
  byId('be-restore').addEventListener('click', () => changeSelected('restore'));
  byId('be-undo').addEventListener('click', () => {
    if (!previous) return;
    const saved = previous;
    previous = undefined;
    if (!commit(saved, '已復原上一次修改。', false)) previous = saved;
  });

  function exportJson(name, data, mime = 'application/json') {
    downloadExport({ name, mime, text: JSON.stringify(data, null, 2) });
  }
  byId('be-export').addEventListener('click', () => exportJson('sitelens-building-edits.json', {
    type: 'SiteLensBuildingEdits', version: 1, edits: [...edits.values()], history
  }));
  byId('be-export-data').addEventListener('click', () => exportJson('sitelens-building-analysis.geojson', {
    type: 'FeatureCollection',
    features: features.map((feature) => {
      const result = effective(feature);
      return { ...feature, properties: { ...feature.properties, originalCategory: result.originalCategory,
        editedCategory: result.edit?.category ?? null, effectiveCategory: result.category,
        originalHeight: result.original, manualHeight: result.manual, estimatedHeight: result.estimate,
        effectiveHeight: result.height, heightMode: result.heightMode, effectiveLevels: result.levels,
        investigation: result.edit ? { source: result.edit.source, note: result.edit.note, editedAt: result.edit.at,
          assumedFloorHeight: result.edit.floorHeight ?? null } : null } };
    })
  }, 'application/geo+json'));
  byId('be-import').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const incoming = readEditFile(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
      const conflicts = incoming.filter((entry) => edits.has(entry.key) && JSON.stringify(edits.get(entry.key)) !== JSON.stringify(entry));
      if (conflicts.length && !window.confirm(`有 ${conflicts.length} 筆同一識別碼的修正衝突。確定使用匯入檔取代這些本機修正？取消將保留全部現有資料。`)) return;
      const next = new Map(edits);
      for (const entry of incoming) next.set(entry.key, entry);
      commit(next, `已匯入 ${incoming.length} 筆調查修正。`);
    } catch (error) {
      message(`讀取修正失敗。${error.message}`);
    }
  });

  render();
  const connect = (outlines) => {
    features = outlines;
    selected.clear();
    render();
  };
  connect.outputStyle=(feature)=>{
    const options=styles.get(feature.properties.effectiveCategory);
    return {fillColor:options?.color.value??'#a7a394',fillOpacity:Number(options?.opacity.value??72)/100,
      stroke:options?.stroke.checked??true,color:'#625d54',weight:1};
  };
  connect.palette=()=>Object.fromEntries([...styles].map(([name,style])=>[name,style.color.value]));
  connect.statBuildings=()=>features.map(feature=>{
    const item=effective(feature);
    return {...feature,properties:{...feature.properties,effectiveCategory:groupFor(item.category),
      originalCategory:item.originalCategory,editedCategory:item.edit?.category??null,editedAt:item.edit?.at??null,
      editSource:item.edit?.source??null,editNote:item.edit?.note??null,effectiveLevels:item.levels??null,
      effectiveHeight:item.height??null,manualHeight:item.manual,estimatedHeight:item.estimate}};
  });
  return connect;
}

