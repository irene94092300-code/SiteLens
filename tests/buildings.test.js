import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildingUse, buildingDistance, footprintArea, readBuildingFile } from '../src/buildings.js';

const square = (x, y, side) => [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]];
const outer = square(120, 24, .001);
const hole = square(120.0003, 24.0003, .0004);
const geometry = { type: 'Polygon', coordinates: [outer, hole] };
const withoutHole = { type: 'Polygon', coordinates: [outer] };

test('建築機能使用整棟標籤，店家標籤不覆蓋住宅或未知建築', () => {
  assert.equal(buildingUse({ building: 'yes', shop: 'convenience' }).category, '未知機能');
  assert.equal(buildingUse({ building: 'apartments', shop: 'convenience' }).category, '住宅');
  assert.equal(buildingUse({ 'building:use': 'residential;commercial' }).category, '複合使用（住宅、商業）');
});

test('建築面積扣除孔洞，距離處理洞內、實心輪廓內和多重面', () => {
  assert.ok(footprintArea(withoutHole) > 11000 && footprintArea(withoutHole) < 11500);
  assert.ok(footprintArea(geometry) < footprintArea(withoutHole));
  assert.equal(buildingDistance(geometry, { lat: 24.0001, lng: 120.0001 }), 0);
  assert.ok(buildingDistance(geometry, { lat: 24.0005, lng: 120.0005 }) > 19);
  const multi = { type: 'MultiPolygon', coordinates: [[square(120.002, 24, .0002)], [outer, hole]] };
  assert.ok(footprintArea(multi) > footprintArea(geometry));
  assert.equal(buildingDistance(multi, { lat: 24.0001, lng: 120.0021 }), 0);
});

test('真實快照和本機向量匯入區分來源，不改動原始資料', async () => {
  const data = JSON.parse(await readFile(new URL('../data/fengjia-osm-100m.geojson', import.meta.url), 'utf8'));
  const snapshot = readBuildingFile(data, 'snapshot', '快照');
  assert.equal(snapshot.outlines.length, 25);
  assert.equal(snapshot.points.length, 54);
  assert.equal(snapshot.outlines[0].properties.data_mode, 'snapshot');
  assert.equal(data.features[0].properties.data_mode, undefined);
  const local = readBuildingFile(data, 'local', '本機檔');
  assert.equal(local.outlines.length, 25);
  assert.equal(local.points.length, 0);
  assert.equal(local.rejected, 54);
  assert.throws(() => readBuildingFile({ type: 'FeatureCollection', features: [] }, 'local', ''), /沒有有效/);
});
