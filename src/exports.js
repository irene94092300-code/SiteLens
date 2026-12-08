function csvCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' &&
      (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text))) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

export function csv(columns, rows) {
  return '\uFEFF' + [columns, ...rows.map((row) => columns.map((key) => row[key]))]
    .map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const metadataColumns = [
  'site_name', 'site_longitude', 'site_latitude', 'radius_m', 'analysis_date', 'input_filename'
];
const pointColumns = [
  'id', 'name', 'longitude', 'latitude', 'category', 'original_category', 'distance_m',
  'source', 'is_simulated', 'in_radius', 'record_number'
];

export function createExports(dataset, analysis, site, radius, analysisDate) {
  const metadata = {
    site_name: site.name, site_longitude: site.lng, site_latitude: site.lat,
    radius_m: radius, analysis_date: analysisDate, input_filename: dataset.filename
  };
  const inRange = new Set(analysis.points.map(({ number }) => number));
  const pointRow = (point) => ({
    ...metadata, id: point.id, name: point.name, longitude: point.longitude, latitude: point.latitude,
    category: point.category, original_category: point.originalCategory, distance_m: point.distance,
    source: point.source, is_simulated: point.simulated, in_radius: inRange.has(point.number),
    record_number: point.number
  });
  const all = analysis.allPoints.map(pointRow);
  const points = analysis.points.map(pointRow);
  const byNumber = new Map(all.map((row) => [row.record_number, row]));
  const sources = [...new Set(points.map((point) => point.source || '來源未註明'))];
  const simulatedCount = points.filter((point) => point.is_simulated).length;
  const categoryRows = analysis.categories.map(({ category, count, fraction }) => ({
    ...metadata, category, count, fraction, valid_total: points.length, sources: sources.join('、'),
    simulated_count: simulatedCount
  }));
  const reportRows = dataset.report.map((entry) => ({
    ...byNumber.get(entry.number), ...metadata, record_number: entry.number, name: entry.name,
    original_category: entry.originalCategory, source: entry.source, is_simulated: entry.simulated,
    status: entry.status, reason: entry.reason, raw_record: JSON.stringify(entry.raw)
  }));
  const project = {
    schema_version: 1, metadata, distance_method: 'spherical_center_distance',
    cleaned_facilities: all, facilities_in_radius: points, category_statistics: categoryRows,
    radius_comparison: analysis.comparison, cleaning_report: reportRows
  };
  const geo = {
    type: 'FeatureCollection', analysis: metadata,
    features: points.map(({ longitude, latitude, ...properties }) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [longitude, latitude] }, properties
    }))
  };
  const csvFile = (name, columns, rows) => ({ name, mime: 'text/csv;charset=utf-8', text: csv(columns, rows) });
  return {
    cleaned: csvFile('sitelens-cleaned.csv', [...pointColumns, ...metadataColumns], all),
    range: csvFile('sitelens-in-range.csv', [...pointColumns, ...metadataColumns], points),
    categories: csvFile('sitelens-categories.csv', ['category', 'count', 'fraction', 'valid_total', 'sources', 'simulated_count', ...metadataColumns], categoryRows),
    report: csvFile('sitelens-cleaning-report.csv', [...pointColumns, 'status', 'reason', 'raw_record', ...metadataColumns], reportRows),
    project: { name: 'sitelens-project.json', mime: 'application/json', text: JSON.stringify(project, null, 2) },
    geo: { name: 'sitelens-points.geojson', mime: 'application/geo+json', text: JSON.stringify(geo, null, 2) }
  };
}

export function downloadExport({ name, mime, text }) {
  const url = URL.createObjectURL((text instanceof Blob ? text : new Blob([text], { type: mime })));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

