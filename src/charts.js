const formatter = new Intl.NumberFormat('zh-TW', { style: 'percent', maximumFractionDigits: 1 });
export const formatShare = (fraction) => formatter.format(fraction);

function appendBar(list, label, count, max, color, current = false) {
  const row = document.createElement('li');
  row.className = 'chart-bar';
  if (current) row.dataset.current = 'true';
  const name = document.createElement('span');
  name.textContent = label;
  const track = document.createElement('span');
  track.className = 'bar-track';
  track.setAttribute('aria-hidden', 'true');
  const bar = document.createElement('span');
  bar.style.width = `${max ? count / max * 100 : 0}%`;
  bar.style.backgroundColor = color;
  track.append(bar);
  const value = document.createElement('strong');
  value.textContent = String(count);
  row.append(name, track, value);
  list.append(row);
}

export function renderCharts(analysis, colors, radius, sort) {
  const { categories, points, allPoints, comparison } = analysis;
  const donut = document.getElementById('donut');
  const bars = document.getElementById('category-bars');
  const radii = document.getElementById('radius-bars');
  donut.hidden = points.length === 0;
  document.getElementById('donut-total').textContent = String(points.length);

  let start = 0;
  const segments = categories.map(({ category, fraction }, index) => {
    const end = index === categories.length - 1 ? 100 : start + fraction * 100;
    const stop = `${colors[category]} ${start}% ${end}%`;
    start = end;
    return stop;
  });
  donut.style.background = segments.length ? `conic-gradient(${segments.join(', ')})` : '';
  bars.replaceChildren();
  document.getElementById('empty-bars').hidden = points.length > 0;
  if (points.length) {
    const ordered = Object.keys(colors).map((category) => ({
      category, count: categories.find((entry) => entry.category === category)?.count ?? 0
    }));
    if (sort === 'count') ordered.sort((a, b) => b.count - a.count);
    for (const { category, count } of ordered) appendBar(bars, category, count, categories[0].count, colors[category]);
  }

  radii.replaceChildren();
  document.getElementById('empty-radii').hidden = allPoints.length > 0;
  if (allPoints.length) {
    const max = comparison.at(-1).count;
    for (const entry of comparison) {
      appendBar(radii, `${entry.radius.toLocaleString('zh-TW')} m`, entry.count, max, '#647862', entry.radius === radius);
    }
  }
}

