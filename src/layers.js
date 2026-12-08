export function createLayerControls(colors, onChange) {
  const byId = (id) => document.getElementById(id);
  const form = byId('layer-settings');
  const names = byId('show-names');
  const size = byId('marker-size');
  const circle = byId('show-circle');
  const controls = Object.entries(colors).map(([category, color]) => {
    const row = document.createElement('div');
    row.className = 'layer-row';
    const label = document.createElement('label');
    const visible = document.createElement('input');
    visible.type = 'checkbox';
    visible.defaultChecked = true;
    visible.checked = true;
    label.append(visible, category);
    const ink = document.createElement('input');
    ink.type = 'color';
    ink.defaultValue = color;
    ink.value = color;
    ink.setAttribute('aria-label', `${category}顏色`);
    const opacity = document.createElement('input');
    opacity.type = 'range';
    opacity.min = '10';
    opacity.max = '100';
    opacity.defaultValue = '100';
    opacity.value = '100';
    opacity.setAttribute('aria-label', `${category}不透明度（百分比）`);
    row.append(label, ink, opacity);
    byId('category-layers').append(row);
    return { category, visible, ink, opacity };
  });

  function read() {
    return {
      layers: Object.fromEntries(controls.map(({ category, visible, ink, opacity }) => [
        category, { visible: visible.checked, color: ink.value, opacity: Number(opacity.value) / 100 }
      ])),
      names: names.checked, size: Number(size.value), circle: circle.checked
    };
  }

  form.addEventListener('input', () => onChange(read()));
  circle.addEventListener('change', () => onChange(read()));
  byId('reset-layers').addEventListener('click', () => {
    form.reset();
    circle.checked = true;
    onChange(read());
  });
  return read();
}

