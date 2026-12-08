import { formatShare } from './charts.js';

function byId(id) { return document.getElementById(id); }

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function formatDistance(distance) {
  return `${distance.toLocaleString('zh-TW', { maximumFractionDigits: 1 })} 公尺`;
}

export function dataLabel(simulated, source) {
  return simulated ? '模擬資料' : source ? '使用者提供' : '來源未註明';
}

export function renderImport(dataset) {
  byId('data-report').hidden = false;
  const invalid = dataset.report.filter(({ status }) => status === '排除').length;
  const duplicates = dataset.report.filter(({ status }) => status === '重複').length;
  const unclassified = dataset.records.filter(({ category }) => category === '待分類').length;
  const simulated = dataset.report.filter((row) => row.simulated).length;
  byId('import-result').textContent =
    `${dataset.filename} · 共 ${dataset.report.length} 筆，保留 ${dataset.records.length} 筆、排除 ${invalid} 筆、重複 ${duplicates} 筆、待分類 ${unclassified} 筆、標記為模擬 ${simulated} 筆。`;
  const records = new Map(dataset.records.map((record) => [record.number, record]));
  byId('data-rows').replaceChildren(...dataset.report.map((entry) => {
    const record = records.get(entry.number);
    const row = document.createElement('tr');
    for (const value of [
      entry.number, entry.name || '—', entry.originalCategory || '—', record?.category ?? '—',
      `${entry.status}${entry.reason ? `：${entry.reason}` : ''}`,
      `${dataLabel(entry.simulated, entry.source)}${entry.source ? ` · ${entry.source}` : ''}`
    ]) row.append(element('td', value));
    const details = document.createElement('details');
    details.append(element('summary', '查看'), element('pre', JSON.stringify(entry.raw, null, 2) ?? '—'));
    const raw = document.createElement('td');
    raw.append(details);
    row.append(raw);
    return row;
  }));
}

export function renderAnalysis(dataset, analysis, colors) {
  const { points, categories } = analysis;
  const nearest = points[0];
  byId('total-count').textContent = String(points.length);
  byId('nearest').textContent = nearest ? `${nearest.name} · ${formatDistance(nearest.distance)}` : '無';
  byId('data-hint').textContent = `已清洗點位 ${dataset.records.length} 筆。僅顯示範圍內設施。`;
  byId('category-counts').replaceChildren(...categories.map(({ category, count, fraction }) => {
    const item = element('li', `${category} · ${count} 筆（${formatShare(fraction)}）`);
    const dot = document.createElement('span');
    dot.className = 'category-dot';
    dot.style.backgroundColor = colors[category];
    item.prepend(dot);
    return item;
  }));
  byId('empty-categories').hidden = Boolean(points.length);
  byId('distance-report').hidden = false;
  byId('distance-rows').replaceChildren(...points.map(({ name, category, distance }) => {
    const row = document.createElement('tr');
    row.append(element('td', name), element('td', category), element('td', formatDistance(distance)));
    return row;
  }));
  byId('empty-distances').hidden = Boolean(points.length);
}

export function buildSummary(dataset, analysis, site, radius) {
  const { points, categories, comparison, nearestByCategory } = analysis;
  const simulated = points.filter((point) => point.simulated).length;
  const main = categories.slice(0, 3).map(({ category, count, fraction }) =>
    `${category} ${count} 筆（${formatShare(fraction)}）`).join('、');
  const nearest = [...nearestByCategory.values()].map((point) =>
    `${point.category}：${point.name}（${formatDistance(point.distance)}）`).join('；');
  const sources = [...new Set(dataset.records.map(({ source }) => source || '來源未註明'))];
  const scales = comparison.map((entry) => `${entry.radius.toLocaleString('zh-TW')} 公尺 ${entry.count} 筆`).join('、');
  const paragraphs = [
    `${site.name}（緯度 ${site.lat.toFixed(5)}、經度 ${site.lng.toFixed(5)}）以基地中心 ${radius.toLocaleString('zh-TW')} 公尺為分析範圍，共有 ${points.length} 筆有效設施，其中 ${simulated} 筆標記為模擬。`
  ];
  if (points.length) paragraphs.push(`主要類別為${main}。各類最近設施為${nearest}。`);
  paragraphs.push(`同一基地的累計筆數為 ${scales}。`);
  paragraphs.push(`資料來自 ${dataset.filename}${sources.length ? `（${sources.join('、')}）` : ''}。結果受匯入資料涵蓋範圍與完整度影響。距離為中心點直線距離，比例按設施筆數計算。`);
  return paragraphs.join('\n\n');
}

