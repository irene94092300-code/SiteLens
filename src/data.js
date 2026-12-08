function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let state = 'start';

  function finishField() {
    row.push(field);
    field = '';
    state = 'start';
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === 'quoted') {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else state = 'closed';
      continue;
    }
    if (char === ',' || char === '\n' || char === '\r') {
      finishField();
      if (char !== ',') {
        rows.push(row);
        row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
      continue;
    }
    if (state === 'closed' || (char === '"' && state !== 'start')) {
      throw new Error(`CSV 第 ${rows.length + 1} 筆紀錄引號格式錯誤。`);
    }
    if (char === '"') state = 'quoted';
    else {
      field += char;
      state = 'plain';
    }
  }

  if (state === 'quoted') throw new Error('CSV 有未結束的引號。');
  if (row.length || state !== 'start') {
    finishField();
    rows.push(row);
  }
  const headers = rows.shift()?.map((value) => value.trim().toLowerCase());
  if (!headers || ['name', 'longitude', 'latitude'].some((key) => !headers.includes(key))) {
    throw new Error('CSV 表頭須包含 name、longitude、latitude。');
  }
  if (headers.some((key) => !key) || headers.length !== new Set(headers).size) {
    throw new Error('CSV 表頭有空白或重複欄位。');
  }
  return rows.flatMap((values, index) => {
    if (values.length === 1 && !values[0].trim()) return [];
    const raw = Object.fromEntries(headers.map((key, i) => [key, values[i]]));
    const issue = values.length === headers.length ? '' : '欄位數與表頭不同';
    return [{ number: index + 2, raw, issue }];
  });
}

function parseJson(text, geo) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('JSON 格式錯誤，請檢查括號、引號與逗號。');
  }

  if (!geo && data?.type !== 'FeatureCollection') {
    if (!Array.isArray(data)) throw new Error('JSON 須為設施物件陣列。');
    return data.map((raw, index) => ({ number: index + 1, raw }));
  }
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('GeoJSON 須為含 features 陣列的 FeatureCollection。');
  }
  return data.features.map((feature, index) => {
    const properties = feature?.properties ?? {};
    const geometry = feature?.geometry;
    const raw = { ...properties, id: properties.id ?? feature?.id };
    if (feature?.type !== 'Feature' || geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) {
      return { number: index + 1, raw, original: feature, issue: '只支援 GeoJSON Point 設施點位' };
    }
    [raw.longitude, raw.latitude] = geometry.coordinates;
    return { number: index + 1, raw, original: feature };
  });
}

const textValue = (value) => typeof value === 'string' ? value.trim() : '';

function coordinate(value, limit) {
  if (typeof value !== 'number' &&
      (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))) return NaN;
  const number = Number(value);
  return Math.abs(number) <= limit ? number : NaN;
}

export function importFacilities(content, filename, categories) {
  const ext = filename.split('.').pop().toLowerCase();
  const text = content.replace(/^\uFEFF/, '');
  let rows;
  if (ext === 'csv') rows = parseCsv(text);
  else if (ext === 'json' || ext === 'geojson') rows = parseJson(text, ext === 'geojson');
  else throw new Error('請選擇 CSV、JSON 或 GeoJSON 檔案。');

  const lookup = new Map(Object.entries(categories).flatMap(([category, aliases]) =>
    [category, ...aliases].map((alias) => [alias.toLowerCase(), category])));
  const records = [];
  const seen = new Map();
  const report = rows.map(({ raw, original = raw, number, issue }) => {
    const name = textValue(raw?.name);
    const originalCategory = textValue(raw?.category);
    const longitude = coordinate(raw?.longitude, 180);
    const latitude = coordinate(raw?.latitude, 90);
    const source = textValue(raw?.source);
    const originalId = raw?.id ?? '';
    const simulated = raw?.is_simulated === true || /^true$/i.test(textValue(raw?.is_simulated));
    const detail = { number, name, originalCategory, source, simulated, raw: original };
    const problems = [];
    if (issue) problems.push(issue);
    else {
      if (!name) problems.push('缺少設施名稱');
      if (!Number.isFinite(longitude)) problems.push('經度缺漏或無效');
      if (!Number.isFinite(latitude)) problems.push('緯度缺漏或無效');
    }
    if (problems.length) return { ...detail, status: '排除', reason: problems.join('、') };

    const key = JSON.stringify([String(originalId), name, longitude, latitude, originalCategory, source, simulated]);
    if (seen.has(key)) return { ...detail, status: '重複', reason: `與第 ${seen.get(key)} 筆相同` };
    seen.set(key, number);
    const category = lookup.get(originalCategory.toLowerCase()) ?? '待分類';
    records.push({ number, id: originalId, name, longitude, latitude, originalCategory, category, source, simulated });
    return { ...detail, status: '保留', reason: category === '待分類' ? '原始類型缺漏或無對應類別' : '' };
  });
  return { filename, records, report };
}

