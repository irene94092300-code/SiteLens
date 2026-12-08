import { initialSite, initialRadius } from './config.js';
import { createSiteMap } from './map.js';
import { importFacilities } from './data.js';
import { analyzeFacilities, categoryColors } from './analysis.js';
import { buildSummary, renderAnalysis, renderImport } from './results.js';
import { renderCharts } from './charts.js';
import { createLayerControls } from './layers.js';
import { createExports, downloadExport } from './exports.js';
import { connectGeodata } from './geodata-ui.js';
import { connectBuildingEditor } from './building-editor.js';
import { connectSite } from './site-editor.js';
import { connectQuant } from './quant-ui.js';
import { connectEnvironment } from './environment-ui.js';
import { connectBoard } from './board-ui.js';
import { inScope } from './site-scope.js';

const byId = (id) => document.getElementById(id);
const latInput = byId('lat');
const lngInput = byId('lng');
const nameInput = byId('site-name');
const pick = byId('pick');
const status = byId('site-status');
const radiusInput = byId('radius');
const customForm = byId('custom-form');
let site = { ...initialSite };
let radius = initialRadius;

function render() {
  latInput.value = site.lat;
  lngInput.value = site.lng;
  byId('map-title').textContent = site.name;
  renderMapMeta();
}

function renderMapMeta() {
  byId('map-meta').textContent = `${site.lat.toFixed(5)}, ${site.lng.toFixed(5)} · 半徑 ${radius.toLocaleString('zh-TW')} 公尺`;
}

function start() {
  render();
  if (!window.L) {
    const message = byId('tile-status');
    message.textContent = '地圖元件未載入，請確認 vendor 資料夾完整後重新整理。';
    message.hidden = false;
    return;
  }
  const map = createSiteMap(site, radius, byId('tile-status'), (lat, lng) => {
    if (Math.abs(lat) > 85) {
      status.textContent = '選點請使用南北緯 85 度之間的位置。';
      return;
    }
    updateSite(Number(lat.toFixed(6)), Number(lng.toFixed(6)), false);
  });
  let dataset;
  let analysis;
  let analyzedAt;
  let importSequence = 0;
  let categoryRequest;
  const importStatus = byId('import-status');
  let quantitative,environment;
  const updateBuildingEditor = connectBuildingEditor(map, () => ({ site, radius }),
    ()=>{quantitative?.update();environment?.update();},()=>quantitative?.render(),(f,effective)=>environment?.style(f,effective));
  let boundary;
  const geodata = connectGeodata({
    map,
    onBuildings: updateBuildingEditor,
    onQuantData: (data)=>{quantitative?.setData(data);environment?.update();},
    onQuantFailure: (failures)=>quantitative?.setFailure(failures),
    current: () => ({ ...site, radius, ...boundary?.query() }),
    selectPlace(place) {
      nameInput.value = place.name;
      updateSite(place.lat, place.lng, true);
    },
    selectRadius(value) {
      radiusInput.value = String(value);
      customForm.hidden = true;
      updateRadius(value);
    },
    toggleImported: (visible) => map.showImported(visible)
  });
  let layerSettings = createLayerControls(categoryColors, (next) => {
    layerSettings = next;
    map.showRange(next.circle);
    paintAnalysis();
  });
  boundary = connectSite({
    wrapper:map, current:()=>({...site,radius}),
    notify:()=>{geodata.changed();quantitative?.update();environment?.update();},
    setCenter({lat,lng,name}) {
      if(typeof name==='string') nameInput.value=name;
      updateSite(lat,lng,true);
    },
    setDistance(value) {
      radiusInput.value = [...radiusInput.options].some((o)=>o.value===String(value)) ? String(value) : 'custom';
      customForm.hidden = radiusInput.value !== 'custom';
      byId('custom-radius').value=value;
      updateRadius(value);
    }
  });
  quantitative=connectQuant({
    getContext:()=>({current:{...site,radius,...boundary.query()},design:boundary.design(),buildings:updateBuildingEditor.statBuildings()}),
    getPalette:updateBuildingEditor.palette, highlight:(feature,focus)=>map.highlightQuant(feature,focus),
    highlightBuilding:(category,geometry)=>map.highlightQuant({
      type:'FeatureCollection',features:updateBuildingEditor.statBuildings().filter(f=>f.properties.effectiveCategory===category&&inScope(f,geometry))
    })
  });
  quantitative.update();
  environment=connectEnvironment({map,current:()=>({site,radius,design:boundary.design()}),buildings:updateBuildingEditor.statBuildings});

  connectBoard(()=>({site,radius,design:boundary.design(),query:boundary.query(),buildingEditor:updateBuildingEditor,
    quantitative,map,environment,dataset}));

  function paintAnalysis() {
    if (!analysis) return;
    const colors = Object.fromEntries(Object.entries(layerSettings.layers)
      .map(([category, layer]) => [category, layer.color]));
    map.setFacilities(analysis.points, layerSettings);
    renderAnalysis(dataset, analysis, colors);
    renderCharts(analysis, colors, radius, byId('bar-sort').value);
  }

  function refreshAnalysis() {
    if (!dataset) return;
    analysis = analyzeFacilities(dataset.records, site, radius);
    analyzedAt = new Date().toISOString();
    byId('summary').textContent = buildSummary(dataset, analysis, site, radius);
    byId('copy-summary').disabled = false;
    byId('copy-status').textContent = '';
    byId('export-button').disabled = false;
    paintAnalysis();
  }

  byId('bar-sort').addEventListener('change', paintAnalysis);
  byId('export-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!analysis) return;
    const files = createExports(dataset, analysis, site, radius, analyzedAt);
    downloadExport(files[byId('export-format').value]);
  });
  byId('copy-summary').addEventListener('click', async () => {
    const summary = byId('summary');
    try {
      await navigator.clipboard.writeText(summary.textContent);
      byId('copy-status').textContent = '已複製摘要。';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(summary);
      selection.removeAllRanges();
      selection.addRange(range);
      byId('copy-status').textContent = '已選取摘要，請按 Ctrl+C 或 ⌘C 複製。';
    }
  });

  async function loadDataset(filename, readText) {
    const attempt = ++importSequence;
    importStatus.textContent = '正在讀取資料…';
    categoryRequest ??= fetch(new URL('../data/categories.json', import.meta.url))
      .then((response) => {
        if (!response.ok) throw new Error('分類對照表無法載入。');
        return response.json();
      }).catch((error) => {
        categoryRequest = undefined;
        throw error;
      });
    try {
      const [text, categories] = await Promise.all([readText(), categoryRequest]);
      if (attempt !== importSequence) return;
      dataset = importFacilities(text, filename, categories);
      const simulated = dataset.records.filter((point) => point.simulated).length;
      byId('facility-source').textContent = simulated === dataset.records.length && simulated > 0
        ? `模擬測試點位 · ${simulated} 筆` : `使用者匯入點位 · ${dataset.records.length} 筆（模擬 ${simulated} 筆）`;
      renderImport(dataset);
      refreshAnalysis();
      importStatus.textContent = dataset.records.length
        ? `已匯入 ${filename}。`
        : `已讀取 ${filename}，沒有可分析的點位。請查看清洗結果。`;
    } catch (error) {
      if (attempt !== importSequence) return;
      const previous = dataset ? ` 目前仍顯示 ${dataset.filename}。` : '';
      importStatus.textContent = `匯入失敗。${error.message}${previous}`;
    }
  }

  const fileInput = byId('data-file');
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (file) void loadDataset(file.name, () => file.text());
    fileInput.value = '';
  });
  byId('load-demo').addEventListener('click', () => {
    void loadDataset('demo.csv', async () => {
      const response = await fetch(new URL('../data/demo.csv', import.meta.url));
      if (!response.ok) throw new Error('模擬資料無法載入。');
      return response.text();
    });
  });

  function setPicking(active) {
    pick.setAttribute('aria-pressed', String(active));
    map.setPicking(active);
  }

  function updateSite(lat, lng, recenter) {
    site = { name: nameInput.value.trim() || '未命名基地', lat, lng };
    setPicking(false);
    map.update(site, radius, recenter);
    render();
    refreshAnalysis();
    boundary?.changed();
    geodata.changed();
    quantitative?.update();
    environment?.update();
    status.textContent = '已更新基地中心。';
  }

  function updateRadius(value) {
    radius = value;
    map.update(site, radius);
    renderMapMeta();
    refreshAnalysis();
    boundary?.changed();
    geodata.changed();
    quantitative?.update();
    environment?.update();
  }

  byId('site-form').addEventListener('submit', (event) => {
    event.preventDefault();
    updateSite(latInput.valueAsNumber, lngInput.valueAsNumber, true);
  });
  pick.addEventListener('click', () => {
    const active = pick.getAttribute('aria-pressed') !== 'true';
    setPicking(active);
    if(active && byId('be-mode').checked) {
      byId('be-mode').checked=false;
      byId('be-mode').dispatchEvent(new Event('change'));
    }
    status.textContent = active ? '請點選地圖上的基地位置。' : '已取消地圖選點。';
  });
  byId('be-mode').addEventListener('change',()=>{if(byId('be-mode').checked)setPicking(false);});
  radiusInput.addEventListener('change', () => {
    const custom = radiusInput.value === 'custom';
    customForm.hidden = !custom;
    if (custom) byId('custom-radius').focus();
    else updateRadius(Number(radiusInput.value));
  });
  customForm.addEventListener('submit', (event) => {
    event.preventDefault();
    updateRadius(byId('custom-radius').valueAsNumber);
  });
  byId('center').addEventListener('click', () => map.recenter());
}

start();

