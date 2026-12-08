const radians = (degrees) => degrees * Math.PI / 180;
export const comparisonRadii = [100, 300, 500, 800, 1000];

export function distanceMeters(site, point) {
  const deltaLat = radians(point.latitude - site.lat);
  const deltaLng = radians(point.longitude - site.lng);
  const a = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(site.lat)) * Math.cos(radians(point.latitude)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

export function analyzeFacilities(records, site, radius) {
  const allPoints = records.map((record) => ({ ...record, distance: distanceMeters(site, record) }))
    .sort((a, b) => a.distance - b.distance);
  const points = allPoints.filter(({ distance }) => distance <= radius);
  const counts = new Map();
  const nearestByCategory = new Map();
  for (const point of points) {
    const { category } = point;
    counts.set(category, (counts.get(category) ?? 0) + 1);
    if (!nearestByCategory.has(category)) nearestByCategory.set(category, point);
  }
  const categories = Array.from(counts, ([category, count]) => ({
    category, count, fraction: count / points.length
  })).sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'zh-Hant'));
  const comparison = comparisonRadii.map((meters) => ({
    radius: meters, count: allPoints.filter(({ distance }) => distance <= meters).length
  }));
  return { points, allPoints, categories, comparison, nearestByCategory };
}

export const categoryColors = {
  '住宅': '#697a50', '商業': '#9b5b37', '教育': '#536e9b', '交通': '#825a83',
  '綠地': '#34765a', '醫療': '#a45257', '公共設施': '#316f78', '文化': '#876729',
  '宗教': '#845480', '待分類': '#666960'
};

