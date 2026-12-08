import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importFacilities } from '../src/data.js';
import { analyzeFacilities, comparisonRadii } from '../src/analysis.js';
import { createExports } from '../src/exports.js';
import { buildSummary } from '../src/results.js';

const read = (file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8');
const rules = JSON.parse(await read('categories.json'));
const site = { name: '測試基地', lat: 24.1794, lng: 120.6461 };
const date = '2026-12-07T00:00:00.000Z';

test('三種輸入共用占比、各類最近點與累計半徑比較', async () => {
  const results = [];
  for (const filename of ['demo.csv', 'demo.json', 'demo.geojson']) {
    const dataset = importFacilities(await read(filename), filename, rules);
    const analysis = analyzeFacilities(dataset.records, site, 500);
    results.push({ categories: analysis.categories, comparison: analysis.comparison });
    assert.equal(analysis.comparison.find(({ radius }) => radius === 500).count, analysis.points.length);
    assert.equal(analysis.allPoints.length, 12);
    assert.equal(analysis.nearestByCategory.size, analysis.categories.length);
    assert.ok(Math.abs(analysis.categories.reduce((sum, entry) => sum + entry.fraction, 0) - 1) < 1e-12);
  }
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[1], results[2]);
  const empty = analyzeFacilities([], site, 100);
  assert.deepEqual(empty.comparison, comparisonRadii.map((radius) => ({ radius, count: 0 })));
});

test('六種匯出與分析一致，CSV 可回讀並防止公式起始字元', async () => {
  const dataset = importFacilities(await read('demo.csv'), 'demo.csv', rules);
  const analysis = analyzeFacilities(dataset.records, site, 500);
  const files = createExports(dataset, analysis, site, 500, date);
  assert.equal(Object.keys(files).length, 6);
  for (const [key, length] of [['cleaned', 12], ['range', analysis.points.length]]) {
    assert.ok(files[key].text.startsWith('\uFEFF'));
    const reimport = importFacilities(files[key].text, files[key].name, rules);
    assert.equal(reimport.records.length, length);
    assert.ok(reimport.records.every((record) => record.simulated));
  }
  const project = JSON.parse(files.project.text);
  assert.equal(project.metadata.radius_m, 500);
  assert.equal(project.metadata.analysis_date, date);
  assert.deepEqual(project.radius_comparison, analysis.comparison);
  assert.equal(project.facilities_in_radius.length, analysis.points.length);
  assert.equal(project.cleaning_report.length, 12);
  const geo = JSON.parse(files.geo.text);
  assert.equal(geo.type, 'FeatureCollection');
  assert.deepEqual(geo.features[0].geometry.coordinates, [analysis.points[0].longitude, analysis.points[0].latitude]);
  assert.equal(importFacilities(files.geo.text, files.geo.name, rules).records.length, analysis.points.length);
  assert.ok(project.category_statistics.every((row) => row.valid_total === analysis.points.length));

  const suspicious = importFacilities('name,longitude,latitude,source\n=123,-120,-24,@來源', 'test.csv', rules);
  const guarded = createExports(suspicious, analyzeFacilities(suspicious.records, site, 500), site, 500, date).cleaned.text;
  assert.match(guarded, /"'=123","-120","-24"/);
  assert.match(guarded, /"'@來源"/);
});

test('摘要引用基地、有效筆數、資料來源與分析限制', async () => {
  const dataset = importFacilities(await read('demo.csv'), 'demo.csv', rules);
  const analysis = analyzeFacilities(dataset.records, site, 500);
  const summary = buildSummary(dataset, analysis, site, 500);
  for (const snippet of ['測試基地', '500 公尺', `${analysis.points.length} 筆有效設施`, '各類最近設施', '1,000 公尺', 'demo.csv', '完整度']) {
    assert.ok(summary.includes(snippet), snippet);
  }
});

