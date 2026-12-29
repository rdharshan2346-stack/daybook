// Daybook: reads a sales sheet in the browser and draws a dashboard from it.
const $ = (id) => document.getElementById(id);
const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const toDay = (iso) => Date.parse(iso + 'T00:00:00Z');
const nice = (iso) => new Date(toDay(iso)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (h) => ((h % 12) || 12) + (h < 12 ? ' am' : ' pm');

const state = { rows: [], days: 90, category: 'All', source: '' };

// ---------- reading a file ----------

// Column names people actually use, mapped to the names the dashboard needs.
const COLUMNS = {
  date: ['date', 'order date', 'sale date', 'bill date', 'day'],
  time: ['time', 'order time', 'hour'],
  item: ['item', 'product', 'item name', 'product name', 'name'],
  category: ['category', 'type', 'group'],
  quantity: ['quantity', 'qty', 'units', 'count'],
  price: ['price', 'rate', 'unit price', 'price per unit'],
  amount: ['amount', 'total', 'sales', 'revenue', 'total amount'],
  payment: ['payment', 'payment method', 'paid by', 'mode', 'payment mode'],
};

function parseCSV(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  const first = text.split('\n')[0];
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}

// "5/3/2026" is read as day/month unless the file shows it is month/day.
function monthFirst(values) {
  return values.some((v) => {
    const m = String(v).match(/^\s*(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/);
    return m && +m[2] > 12;
  });
}

function parseDate(value, usOrder) {
  if (value instanceof Date) return isNaN(value) ? null : value.toISOString().slice(0, 10);
  const text = String(value ?? '').trim();
  let y, m, d, match;
  if ((match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [, y, m, d] = match;
  else if ((match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})/))) {
    [, d, m, y] = match;
    if (usOrder) [d, m] = [m, d];
    if (y.length === 2) y = '20' + y;
  } else return null;
  const date = new Date(Date.UTC(+y, m - 1, +d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === +d ? date.toISOString().slice(0, 10) : null;
}

function parseHour(value) {
  if (value instanceof Date) return value.getUTCHours();
  if (typeof value === 'number' && value >= 0 && value < 1) return Math.floor(value * 24); // Excel time
  const m = String(value ?? '').trim().match(/(?:^|[T ])(\d{1,2})(?::\d{2})?(?::\d{2})?\s*([ap]\.?m\.?)?$/i);
  if (!m) return null;
  let hour = +m[1];
  if (m[2]) hour = (hour % 12) + (m[2][0].toLowerCase() === 'p' ? 12 : 0);
  return hour < 24 ? hour : null;
}

const parseNumber = (v) => {
  if (typeof v === 'number') return v;
  const text = String(v ?? '').replace(/₹|rs\.?|inr|[$,\s]/gi, '');
  return text === '' ? NaN : Number(text);
};

function toRows(table) {
  const headerAt = table.findIndex((r) => r.filter((c) => String(c ?? '').trim()).length > 1);
  if (headerAt < 0) throw new Error('That file looks empty.');
  const headers = table[headerAt].map((h) => String(h ?? '').trim().toLowerCase().replace(/[_]+/g, ' '));
  const col = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const name = names.find((n) => headers.includes(n));
    if (name) col[key] = headers.indexOf(name);
  }
  const missing = [];
  if (col.date === undefined) missing.push('date');
  if (col.item === undefined) missing.push('item');
  if (col.amount === undefined && col.price === undefined) missing.push('price (or amount)');
  if (missing.length) throw new Error(`I couldn't find a column for ${missing.join(', ')}. The template shows the column names to use.`);

  const body = table.slice(headerAt + 1).filter((r) => r.some((c) => String(c ?? '').trim()));
  const usOrder = monthFirst(body.map((r) => r[col.date]));
  const rows = [];
  let skipped = 0;
  for (const r of body) {
    const date = parseDate(r[col.date], usOrder);
    const item = String(r[col.item] ?? '').trim();
    const quantity = col.quantity === undefined ? 1 : parseNumber(r[col.quantity]);
    const price = col.price === undefined ? parseNumber(r[col.amount]) / quantity : parseNumber(r[col.price]);
    if (!date || !item || !(quantity > 0) || !(price >= 0) || !isFinite(price)) { skipped++; continue; }
    const hour = col.time !== undefined ? parseHour(r[col.time]) : null;
    rows.push({
      date, hour, item, quantity, price,
      category: String(r[col.category] ?? '').trim() || 'Other',
      payment: String(r[col.payment] ?? '').trim() || 'Not recorded',
    });
  }
  if (!rows.length) throw new Error('No row had a readable date, item and price.');
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return { rows, skipped };
}

async function openFile(file) {
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('Please use a file under 5 MB for this demo.');
    let table;
    if (/\.xlsx$/i.test(file.name)) {
      const result = await window.readXlsxFile(file);
      table = result[0] && result[0].data ? result[0].data : result;
    } else table = parseCSV(await file.text());
    const { rows, skipped } = toRows(table);
    load(rows, `Showing ${file.name}: ${rows.length.toLocaleString('en-IN')} rows` +
      (skipped ? `, ${skipped} skipped because something was missing or unreadable.` : '.'));
    notice('');
    document.querySelector('.filters').scrollIntoView({ behavior: 'smooth' });
  } catch (error) {
    notice(error.message || 'Could not read that file.');
  }
}

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

// ---------- working out the numbers ----------

const total = (rows) => rows.reduce((s, r) => s + r.quantity * r.price, 0);

function groupBy(rows, key) {
  const map = new Map();
  for (const r of rows) map.set(key(r), (map.get(key(r)) || 0) + r.quantity * r.price);
  return map;
}

function view() {
  const last = toDay(state.rows.at(-1).date);
  const inCategory = state.rows.filter((r) => state.category === 'All' || r.category === state.category);
  const from = state.days ? last - (state.days - 1) * DAY : toDay(state.rows[0].date);
  const rows = inCategory.filter((r) => toDay(r.date) >= from);
  // The period just before, only if the file covers all of it.
  const before = state.days && toDay(state.rows[0].date) <= from - state.days * DAY
    ? inCategory.filter((r) => toDay(r.date) < from && toDay(r.date) >= from - state.days * DAY) : null;
  const daily = [];
  const byDay = groupBy(rows, (r) => r.date);
  for (let t = Math.max(from, toDay(state.rows[0].date)); t <= last; t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    daily.push({ date, value: byDay.get(date) || 0 });
  }
  return { rows, before, daily };
}

// ---------- drawing ----------

function el(tag, attrs = {}, ...children) {
  const svg = ['svg', 'path', 'line', 'rect', 'circle', 'text'].includes(tag);
  const node = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function tip(event, text) {
  const box = $('tip');
  box.textContent = text;
  box.hidden = false;
  const x = Math.min(event.clientX + 14, window.innerWidth - box.offsetWidth - 8);
  box.style.left = Math.max(8, x) + 'px';
  box.style.top = Math.max(8, event.clientY - box.offsetHeight - 12) + 'px';
}
const hideTip = () => ($('tip').hidden = true);

function drawKpis({ rows, before, daily }) {
  const change = (now, then) => {
    if (!before || !then) return el('em', {}, state.days ? 'no earlier period' : 'whole file');
    const pct = Math.round(((now - then) / then) * 100);
    return el('em', { class: pct > 0 ? 'up' : pct < 0 ? 'down' : '' },
      `${pct > 0 ? '▲' : pct < 0 ? '▼' : '■'} ${Math.abs(pct)}% vs the ${state.days} days before`);
  };
  const revenue = total(rows), previous = before ? total(before) : 0;
  const units = (list) => list.reduce((s, r) => s + r.quantity, 0);
  const average = (list) => (list.length ? total(list) / list.length : 0);
  const best = daily.reduce((a, b) => (b.value > a.value ? b : a), { value: 0 });
  const tile = (label, value, extra) => el('div', { class: 'kpi' }, el('span', {}, label), el('strong', {}, value), extra);
  $('kpis').replaceChildren(
    tile('Revenue', rupees(revenue), change(revenue, previous)),
    tile('Items sold', units(rows).toLocaleString('en-IN'), change(units(rows), before ? units(before) : 0)),
    tile('Average sale', rupees(average(rows)), change(average(rows), before ? average(before) : 0)),
    tile('Best day', best.date ? nice(best.date) : '–', el('em', {}, rupees(best.value) + ' taken')),
  );
}

function drawInsights({ rows, daily }) {
  const out = [];
  if (daily.length >= 14) {
    const sums = Array(7).fill(0), counts = Array(7).fill(0);
    for (const d of daily) { const w = new Date(toDay(d.date)).getUTCDay(); sums[w] += d.value; counts[w]++; }
    const averages = sums.map((s, i) => (counts[i] ? s / counts[i] : 0));
    const top = averages.indexOf(Math.max(...averages));
    const overall = total(rows) / daily.length;
    out.push(`${WEEKDAYS[top]}s are your strongest day, ${Math.round((averages[top] / overall - 1) * 100)}% above an average day.`);
  }
  const items = [...groupBy(rows, (r) => r.item)].sort((a, b) => b[1] - a[1]);
  if (items.length) out.push(`${items[0][0]} earns the most: ${Math.round((items[0][1] / total(rows)) * 100)}% of revenue.`);
  const hours = [...groupBy(rows.filter((r) => r.hour !== null), (r) => r.hour)].sort((a, b) => b[1] - a[1]);
  if (hours.length > 2) out.push(`Your busiest hour starts at ${clock(hours[0][0])}. Have stock and staff ready before it.`);
  else if (items.length > 3) out.push(`${items.at(-1)[0]} earns the least. Check whether it is worth keeping.`);
  $('insights').replaceChildren(...(out.length ? out : ['Add more days of sales to see patterns.']).map((t) => el('li', {}, t)));
}

function drawTrend({ daily }) {
  const box = $('trend');
  const W = box.clientWidth || 600, H = 240, L = 52, B = 24, T = 8;
  const max = Math.max(1, ...daily.map((d) => d.value));
  const step = 10 ** Math.floor(Math.log10(max / 3));
  const tick = Math.ceil(max / 3 / step) * step;
  const top = tick * 3;
  const x = (i) => L + (daily.length < 2 ? (W - L) / 2 : (i * (W - L - 6)) / (daily.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const svg = el('svg', { width: W, height: H, role: 'img', 'aria-label': 'Revenue for each day in the chosen period' });
  for (let i = 0; i <= 3; i++) {
    svg.append(el('line', { x1: L, x2: W, y1: y(tick * i), y2: y(tick * i), stroke: 'var(--line)' }),
      el('text', { x: L - 8, y: y(tick * i) + 4, 'text-anchor': 'end' }, rupees(tick * i)));
  }
  const points = daily.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join('L');
  svg.append(
    el('path', { d: `M${x(0)},${y(0)}L${points}L${x(daily.length - 1)},${y(0)}Z`, fill: 'var(--series)', opacity: '.12' }),
    el('path', { d: `M${points}`, fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
  );
  const marks = W < 500 ? 3 : 6;
  const shown = new Set(Array.from({ length: marks }, (_, i) => Math.round((i * (daily.length - 1)) / (marks - 1))));
  for (const i of shown) {
    svg.append(el('text', { x: x(i), y: H - 4, 'text-anchor': i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle' }, nice(daily[i].date)));
  }
  const cross = el('line', { y1: T, y2: H - B, stroke: 'var(--muted)', opacity: 0 });
  const dot = el('circle', { r: 5, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2, opacity: 0 });
  const hit = el('rect', { x: L, y: 0, width: W - L, height: H, fill: 'transparent' });
  hit.addEventListener('pointermove', (event) => {
    const px = event.clientX - svg.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(daily.length - 1, Math.round(((px - L) / (W - L - 6)) * (daily.length - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', .5);
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(daily[i].value)); dot.setAttribute('opacity', 1);
    tip(event, `${nice(daily[i].date)}\n${rupees(daily[i].value)}`);
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('opacity', 0); dot.setAttribute('opacity', 0); hideTip(); });
  svg.append(cross, dot, hit);
  box.replaceChildren(svg);
}

function drawBars(id, entries, limit) {
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit).reduce((s, e) => s + e[1], 0);
  if (rest) shown.push(['Everything else', rest]);
  const max = Math.max(1, ...shown.map((e) => e[1]));
  const sum = sorted.reduce((s, e) => s + e[1], 0) || 1;
  $(id).replaceChildren(...shown.map(([name, value]) => {
    const fill = el('div', { class: 'fill' });
    fill.style.width = (value / max) * 100 + '%';
    const row = el('div', { class: 'hbar' }, el('span', {}, name), el('div', { class: 'track' }, fill), el('b', {}, rupees(value)));
    row.addEventListener('pointermove', (e) => tip(e, `${name}\n${rupees(value)}, ${Math.round((value / sum) * 100)}% of revenue`));
    row.addEventListener('pointerleave', hideTip);
    return row;
  }));
}

function drawHeat({ rows }) {
  const timed = rows.filter((r) => r.hour !== null);
  $('heatcard').hidden = !timed.length;
  if (!timed.length) return;
  const cells = groupBy(timed, (r) => `${new Date(toDay(r.date)).getUTCDay()}-${r.hour}`);
  const first = Math.min(...timed.map((r) => r.hour)), lastHour = Math.max(...timed.map((r) => r.hour));
  const max = Math.max(...cells.values());
  const box = $('heat');
  const n = lastHour - first + 1, L = 40;
  const size = Math.max(26, Math.floor(((box.parentElement.clientWidth || 600) - L) / n));
  const svg = el('svg', { width: L + n * size, height: 7 * 28 + 22, role: 'img', 'aria-label': 'Revenue by weekday and hour' });
  [1, 2, 3, 4, 5, 6, 0].forEach((day, row) => {
    svg.append(el('text', { x: 0, y: row * 28 + 18 }, WEEKDAYS[day].slice(0, 3)));
    for (let h = first; h <= lastHour; h++) {
      const value = cells.get(`${day}-${h}`) || 0;
      const cell = el('rect', {
        x: L + (h - first) * size, y: row * 28, width: size - 2, height: 26, rx: 4,
        fill: value ? `color-mix(in oklab, var(--series) ${Math.round(12 + 88 * (value / max))}%, var(--surface))` : 'var(--page)',
      });
      cell.addEventListener('pointermove', (e) => tip(e, `${WEEKDAYS[day]}, ${clock(h)}\n${rupees(value)} in this period`));
      cell.addEventListener('pointerleave', hideTip);
      svg.append(cell);
    }
  });
  for (let h = first; h <= lastHour; h += 2) {
    svg.append(el('text', { x: L + (h - first) * size + (size - 2) / 2, y: 7 * 28 + 16, 'text-anchor': 'middle' }, clock(h).replace(' ', '')));
  }
  box.replaceChildren(svg);
}

const HEAD = ['Date', 'Item', 'Category', 'Qty', 'Price', 'Amount', 'Payment'];

function drawTable({ rows }) {
  const newest = rows.slice(-12).reverse();
  const numeric = (i) => (i >= 3 && i <= 5 ? { class: 'num' } : {});
  $('table').replaceChildren(
    el('tr', {}, ...HEAD.map((h, i) => el('th', numeric(i), h))),
    ...newest.map((r) => el('tr', {}, ...[nice(r.date), r.item, r.category, String(r.quantity), rupees(r.price), rupees(r.quantity * r.price), r.payment]
      .map((v, i) => el('td', numeric(i), v)))),
  );
  $('tablenote').textContent = `Newest ${newest.length} of ${rows.length.toLocaleString('en-IN')} rows. The download has all of them.`;
}

function download(name, lines) {
  // A cell starting with = + - @ could run as a formula in Excel, so it gets a leading quote.
  const safe = (v) => {
    let text = String(v);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const url = URL.createObjectURL(new Blob([lines.map((l) => l.map(safe).join(',')).join('\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function render() {
  const data = view();
  hideTip();
  drawKpis(data);
  drawInsights(data);
  drawTrend(data);
  drawBars('top', groupBy(data.rows, (r) => r.item), 8);
  drawBars('pay', groupBy(data.rows, (r) => r.payment), 4);
  drawHeat(data);
  drawTable(data);
}

function drawChips() {
  const cats = ['All', ...[...groupBy(state.rows, (r) => r.category)].sort((a, b) => b[1] - a[1]).slice(0, 8).map((e) => e[0])];
  $('cats').replaceChildren(...cats.map((name) => {
    const b = el('button', { type: 'button', class: name === state.category ? 'on' : '' }, name);
    b.addEventListener('click', () => { state.category = name; drawChips(); render(); });
    return b;
  }));
}

function load(rows, source) {
  Object.assign(state, { rows, source, category: 'All' });
  $('source').textContent = source;
  drawChips();
  render();
}

const showSample = () => load(sampleRows(), 'Showing a made-up chai and snacks stall. Open your own file to see yours.');

$('file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
$('sample').addEventListener('click', () => {
  notice('');
  showSample();
  document.querySelector('.filters').scrollIntoView({ behavior: 'smooth' });
});
$('template').addEventListener('click', (e) => {
  e.preventDefault();
  download('daybook-template.csv', [
    ['date', 'time', 'item', 'category', 'quantity', 'price', 'payment'],
    ['28/12/2026', '09:15', 'Masala chai', 'Drinks', 2, 15, 'UPI'],
    ['28/12/2026', '17:40', 'Samosa', 'Snacks', 3, 18, 'Cash'],
  ]);
});
$('export').addEventListener('click', () => download('daybook-rows.csv', [
  ['date', 'time', 'item', 'category', 'quantity', 'price', 'payment'],
  ...view().rows.map((r) => [r.date, r.hour === null ? '' : `${String(r.hour).padStart(2, '0')}:00`, r.item, r.category, r.quantity, r.price, r.payment]),
]));
$('ranges').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  state.days = +button.dataset.days;
  for (const b of $('ranges').children) b.classList.toggle('on', b === button);
  render();
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  document.addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') openFile(e.dataTransfer.files[0]);
  });
}
$('theme').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? 'Light mode' : 'Dark mode';
});
let resize;
window.addEventListener('resize', () => { clearTimeout(resize); resize = setTimeout(render, 150); });
showSample();
