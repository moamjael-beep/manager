export function icon(name, size = 20, cls = '') {
  const safe = String(name || 'circle').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'circle';
  return `<svg class="ic ${cls}" width="${size}" height="${size}" aria-hidden="true"><use href="/icons.svg#i-${safe}"></use></svg>`;
}

export function iconEl(name, size = 20, cls = '') {
  const span = document.createElement('span');
  span.innerHTML = icon(name, size, cls);
  return span.firstElementChild;
}
