import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importFacilities } from '../src/data.js';
import { analyzeFacilities, distanceMeters } from '../src/analysis.js';

const read = (name) => readFile(new URL(`../data/${name}`, import.meta.url), 'utf8');
const categories = JSON.parse(await read('categories.json'));

test('三種檔案匯入後得到同一批分類與座標', async () => {
  const names = ['demo.csv', 'demo.json', 'demo.geojson'];
  const imports = await Promise.all(names.map(async (name) => importFacilities(await read(name), name, categories)));
  const comparable = ({ records }) => records.map(({ number, ...record }) => record);
  assert.equal(imports[0].records.length, 12);
  assert.deepEqual(comparable(imports[0]), comparable(imports[1]));
  assert.deepEqual(comparable(imports[1]), comparable(imports[2]));
  assert.ok(imports[0].records.every((record) => record.simulated));
});

test('CSV 處理 BOM、引號、逗號、跨列、重複及缺漏', () => {
  const header = 'name,longitude,latitude,category,source,is_simulated';
  const valid = '"測試,""甲""\n分館",120.65,24.18,學校,模擬,true';
  const { records, report } = importFacilities([
    '\uFEFF' + header, valid, valid, '無座標,,24.18,商店,,false',
    '同址另一設施,120.65,24.18,未知,,false', '欄位不足,120'
  ].join('\r\n'), 'sample.CSV', categories);
  assert.deepEqual(records.map(({ category }) => category), ['教育', '待分類']);
  assert.equal(records[0].name, '測試,"甲"\n分館');
  assert.deepEqual(report.map(({ status }) => status), ['保留', '重複', '排除', '保留', '排除']);
  assert.throws(() => importFacilities(header + '\n"破損', 'bad.csv', categories), /引號/);
  assert.throws(() => importFacilities('{', 'bad.json', categories), /JSON 格式/);
});

test('GeoJSON 拒收不支援幾何與超界座標', () => {
  const features = [
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [181, 24] }, properties: { name: '超界' } }
  ];
  const { records, report } = importFacilities(JSON.stringify({ type: 'FeatureCollection', features }), 'sample.geojson', categories);
  assert.equal(records.length, 0);
  assert.match(report[0].reason, /Point/);
  assert.match(report[1].reason, /經度/);
});

test('距離以公尺計算，包含邊界，按距離排序，空結果可處理', () => {
  const site = { lat: 0, lng: 0 };
  const point = { latitude: 0, longitude: 0.001, category: '交通' };
  const center = { latitude: 0, longitude: 0, category: '待分類' };
  const distance = distanceMeters(site, point);
  assert.ok(Math.abs(distance - 111.195) < 0.01);
  const result = analyzeFacilities([point, center], site, distance);
  assert.deepEqual(result.points.map(({ distance }) => distance), [0, distance]);
  assert.equal(result.categories.find(({ category }) => category === '待分類').fraction, 0.5);
  assert.equal(analyzeFacilities([point], site, distance - 0.01).points.length, 0);
  assert.deepEqual(analyzeFacilities([], site, 100).categories, []);
});
