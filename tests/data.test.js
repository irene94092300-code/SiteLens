import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const read = (name) => readFile(new URL(`../data/${name}`, import.meta.url), 'utf8');

test('三種格式的 12 筆模擬資料一致', async () => {
  const [csv, json, geo, categories] = await Promise.all([
    read('demo.csv'), read('demo.json'), read('demo.geojson'), read('categories.json')
  ]);
  const records = JSON.parse(json);
  const collection = JSON.parse(geo);
  const rules = JSON.parse(categories);
  assert.equal(records.length, 12);
  assert.equal(new Set(records.map(({ id }) => id)).size, 12);
  assert.equal(collection.type, 'FeatureCollection');
  assert.deepEqual(collection.features.map(({ type, id, geometry, properties }) => {
    assert.equal(type, 'Feature');
    assert.equal(id, properties.id);
    assert.equal(geometry.type, 'Point');
    const [longitude, latitude] = geometry.coordinates;
    return { ...properties, longitude, latitude };
  }), records);
  const csvLines = csv.trimEnd().split(/\r?\n/);
  assert.deepEqual(csvLines[0].split(','), Object.keys(records[0]));
  assert.deepEqual(csvLines.slice(1), records.map(record => Object.values(record).join(',')));
  for (const record of records) {
    assert.equal(record.is_simulated, true);
    assert.match(record.source, /模擬/);
    assert.ok(Math.abs(record.longitude) <= 180 && Math.abs(record.latitude) <= 90);
    assert.ok(rules[record.category].includes(record.category));
  }
});

