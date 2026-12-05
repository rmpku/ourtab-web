const byId = (id) => document.getElementById(id);
const now = new Date();
const thisYear = String(now.getFullYear());
const thisMonth = String(now.getMonth() + 1).padStart(2, '0');
const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
let members = [['all', '合计'], ['self', '成员 A'], ['partner', '成员 B']];
let memberNames = Object.fromEntries(members);
const pagesLoader = window.ourtabLoadDashboard;
const typeNames = { expense: '支出', refund: '退款', income: '收入' };
const state = {
  year: '', month: thisMonth, currency: '', category: 'all',
  detailPeriod: 'monthly', detailMember: 'all', limit: 12,
};
const amountFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const axisFormat = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const percentageFormat = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
let ledger;
let activeRequest;

function node(tag, name, text) {
  const element = document.createElement(tag);
  if (name) element.className = name;
  if (text !== undefined) element.textContent = text;
  return element;
}

function money(units, withCurrency = false) {
  if (!state.currency) return '—';
  const amount = amountFormat.format(units / 10000);
  return withCurrency ? `${state.currency} ${amount}` : amount;
}

function options(id, choices, value) {
  const select = byId(id);
  select.replaceChildren(...choices.map(([key, label]) => new Option(label, key)));
  select.value = value;
}

function placeholder(container, text) {
  container.replaceChildren(node('div', 'placeholder', text));
}

function forMember(rows, member) {
  return member === 'all' ? rows : rows.filter((row) => row.member === member);
}

function summary(rows) {
  const sums = { expense: 0, refund: 0, income: 0 };
  for (const row of rows) sums[row.type] += row.amount_units;
  return { ...sums, net: sums.expense - sums.refund };
}

function recordCount(rows) {
  return rows.reduce((total, row) => total + (row.count ?? 1), 0);
}

function renderSummary(period, rows) {
  const cards = members.map(([member, label]) => {
    const records = forMember(rows, member);
    const amounts = summary(records);
    const card = node('article', `summary-card ${member}`);
    const heading = node('div', 'card-heading');
    heading.append(node('h3', '', label), node('span', '', `${recordCount(records)} 笔记录`));
    const totals = node('dl', 'card-totals');
    for (const [key, title] of [['expense', '支出'], ['refund', '退款'], ['income', '收入']]) {
      const pair = node('div');
      pair.append(node('dt', '', title), node('dd', '', money(amounts[key])));
      totals.append(pair);
    }
    const net = node('div', 'net');
    const netLabel = node('span', '', '净支出');
    netLabel.title = '支出减去退款';
    net.append(netLabel, node('strong', '', money(amounts.net, true)));
    card.append(heading, net, totals);
    return card;
  });
  byId(`${period}-summary`).replaceChildren(...cards);
}

function trendPoints(period, rows) {
  const monthly = period === 'monthly';
  const groupedMonth = monthly && ledger.granularity === 'monthly';
  const days = new Date(Number(state.year), Number(state.month), 0).getDate();
  const labels = groupedMonth ? ['全月'] : monthly
    ? Array.from({ length: Math.ceil(days / 7) }, (_, index) =>
      `${index * 7 + 1}–${Math.min(index * 7 + 7, days)}日`)
    : months.map((month) => `${Number(month)}月`);
  const points = labels.map((label) => ({ label, all: 0, self: 0, partner: 0 }));
  for (const row of rows) {
    if (row.type === 'income') continue;
    const index = groupedMonth ? 0 : monthly
      ? Math.floor((Number(row.date.slice(8)) - 1) / 7)
      : Number(row.date.slice(5, 7)) - 1;
    const signed = row.type === 'refund' ? -row.amount_units : row.amount_units;
    points[index][row.member] += signed;
    points[index].all += signed;
  }
  return points;
}

function svg(tag, attributes = {}, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderTrend(period, rows) {
  const target = byId(`${period}-trend`);
  if (!rows.some((row) => row.type !== 'income')) return placeholder(target, '这一范围内暂无消费或退款');

  const points = trendPoints(period, rows);
  const values = points.flatMap(({ all, self, partner }) => [all, self, partner]);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 10000;
  const left = 57;
  const plotWidth = 468;
  const top = 17;
  const height = 153;
  const slot = plotWidth / points.length;
  const width = Math.min(25, slot * 0.26);
  const center = (index) => left + slot * (index + 0.5);
  const y = (value) => top + (max - value) / span * height;

  const graph = svg('svg', { viewBox: '0 0 540 204', role: 'img', 'aria-label': '家庭合计及两位成员的净支出走势' });
  graph.append(svg('desc', {}, points.map((point) => {
    const totals = members.map(([id, label]) => `${label} ${money(point[id], true)}`).join('，');
    return `${point.label} ${totals}`;
  }).join('；')));

  for (const value of new Set([max, 0, min])) {
    const lineY = y(value);
    graph.append(svg('line', { x1: left, y1: lineY, x2: left + plotWidth, y2: lineY, class: value === 0 ? 'axis zero' : 'axis' }));
    graph.append(svg('text', { x: left - 7, y: lineY + 4, 'text-anchor': 'end', class: 'chart-label' }, axisFormat.format(value / 10000)));
  }

  points.forEach((point, index) => {
    const x = center(index);
    graph.append(svg('text', { x, y: 193, 'text-anchor': 'middle', class: 'chart-label' }, point.label));
    for (const [member, shift] of [['self', -width - 1], ['partner', 1]]) {
      const amount = point[member];
      if (!amount) continue;
      const bar = svg('rect', {
        x: x + shift, y: Math.min(y(0), y(amount)), width,
        height: Math.max(1, Math.abs(y(amount) - y(0))), rx: 3, class: `bar ${member}`,
      });
      bar.append(svg('title', {}, `${point.label} · ${memberNames[member]} · ${money(amount, true)}`));
      graph.append(bar);
    }
  });

  graph.append(svg('polyline', {
    points: points.map((point, index) => `${center(index)},${y(point.all)}`).join(' '),
    class: 'combined-series',
  }));
  points.forEach((point, index) => {
    const dot = svg('circle', { cx: center(index), cy: y(point.all), r: 3.4, class: 'combined-dot' });
    dot.append(svg('title', {}, `${point.label} · 合计 · ${money(point.all, true)}`));
    graph.append(dot);
  });

  const legend = node('div', 'legend');
  for (const [member, name] of members) {
    const item = node('span', member);
    item.append(node('i'), document.createTextNode(name));
    legend.append(item);
  }
  target.replaceChildren(legend, graph);
}

function categoryTotals(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.type !== 'expense') continue;
    if (!groups.has(row.category)) groups.set(row.category, { all: 0, self: 0, partner: 0 });
    const amounts = groups.get(row.category);
    amounts.all += row.amount_units;
    amounts[row.member] += row.amount_units;
  }
  return [...groups].sort((a, b) => b[1].all - a[1].all);
}

function renderCategories(period, rows) {
  const target = byId(`${period}-categories`);
  const amounts = categoryTotals(rows);
  if (!amounts.length) return placeholder(target, '这一范围内暂无分类支出');
  const denominators = Object.fromEntries(members.map(([id]) => [
    id, amounts.reduce((sum, [, totals]) => sum + totals[id], 0),
  ]));
  const table = node('table', 'categories');
  const head = node('thead');
  const headings = node('tr');
  for (const label of ['分类', ...members.map(([, label]) => label)]) {
    const cell = node('th', '', label);
    cell.scope = 'col';
    headings.append(cell);
  }
  head.append(headings);
  const body = node('tbody');
  for (const [category, totals] of amounts) {
    const row = node('tr');
    const name = node('th', '', ledger.categories[category] ?? category);
    name.scope = 'row';
    row.append(name);
    for (const [member] of members) {
      const cell = node('td', member, money(totals[member]));
      if (denominators[member]) {
        const ratio = percentageFormat.format(totals[member] / denominators[member]);
        cell.append(node('small', 'category-share', ratio));
      }
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  target.replaceChildren(table);
}

function detailRows() {
  const rows = state.detailPeriod === 'yearly' ? ledger.filtered.yearly : ledger.filtered.monthly;
  return forMember(rows, state.detailMember);
}

function renderTransactions() {
  if (!ledger) return;
  const rows = detailRows();
  const target = byId('transactions');
  const grouped = ledger.granularity === 'monthly';
  byId('transactions-title').textContent = grouped ? '汇总明细' : '交易明细';
  byId('transaction-count').textContent = `共 ${recordCount(rows)} 笔记录`;
  byId('more').hidden = rows.length <= state.limit;
  if (!rows.length) return placeholder(target, '这一范围内暂无交易记录');
  target.replaceChildren(...rows.slice(0, state.limit).map((row) => {
    const item = node('div', 'transaction');
    const first = node('div');
    first.append(node('span', '', grouped ? row.date.slice(0, 7) : row.date), node('span', 'context', memberNames[row.member]));
    const second = node('div');
    const category = ledger.categories[row.category] ?? row.category;
    const facts = grouped ? `${typeNames[row.type]} · ${row.count} 笔` : `${category} · ${typeNames[row.type]}`;
    second.append(node('span', '', row.description || category), node('span', 'context', facts));
    const credit = row.type !== 'expense';
    item.append(first, second, node('span', credit ? 'value credit' : 'value', `${credit ? '+' : '−'}${money(row.amount_units)}`));
    return item;
  }));
}

function render() {
  if (!ledger) return;
  state.limit = 12;
  const yearly = ledger.transactions.filter((row) =>
    row.currency === state.currency && (state.category === 'all' || row.category === state.category));
  const monthly = yearly.filter((row) => row.date.slice(5, 7) === state.month);
  ledger.filtered = { monthly, yearly };
  byId('monthly-dates').textContent = `${state.year} 年 ${Number(state.month)} 月`;
  byId('yearly-dates').textContent = `${state.year} 年`;
  byId('monthly-trend-title').textContent = ledger.granularity === 'monthly' ? '全月净支出对比' : '月度净支出走势';
  for (const [period, rows] of Object.entries(ledger.filtered)) {
    renderSummary(period, rows);
    renderTrend(period, rows);
    renderCategories(period, rows);
  }
  renderTransactions();
}

async function loadPayload(year, signal) {
  if (pagesLoader) return pagesLoader(year, signal);
  const query = year ? `?year=${encodeURIComponent(year)}` : '';
  const response = await fetch(`/api/dashboard${query}`, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 401) throw new Error('请先登录 OurTab。');
  if (!response.ok) throw new Error('暂时无法读取账本，请刷新重试。');
  return response.json();
}

async function load(year = '', resetMonth = false) {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  const status = byId('status');
  const button = byId('refresh');
  button.disabled = true;
  status.hidden = false;
  status.classList.remove('error');
  status.textContent = '正在读取账本…';
  try {
    const payload = await loadPayload(year, controller.signal);
    if (activeRequest !== controller) return;
    ledger = payload;
    members = [['all', '合计'], ['self', ledger.members.self], ['partner', ledger.members.partner]];
    memberNames = Object.fromEntries(members);
    byId('household-label').textContent = `${memberNames.self} 和 ${memberNames.partner} 的收支`;
    state.year = ledger.year;
    if (resetMonth || !year) state.month = ledger.transactions[0]?.date.slice(5, 7) ?? thisMonth;
    const currencies = [...new Set(ledger.transactions.map((row) => row.currency))].sort();
    if (!currencies.includes(state.currency)) state.currency = currencies[0] ?? '';
    const years = [...new Set([state.year, thisYear, ...ledger.years])].sort().reverse();
    options('year', years.map((value) => [value, `${value} 年`]), state.year);
    options('month', months.map((value) => [value, `${Number(value)} 月`]), state.month);
    options('currency', currencies.length ? currencies.map((currency) => [currency, currency]) : [['', '暂无币种']], state.currency);
    options('category', [['all', '全部分类'], ...Object.entries(ledger.categories)], state.category);
    options('detail-member', [['all', '全部成员'], ...members.slice(1)], state.detailMember);
    byId('content').hidden = false;
    status.hidden = ledger.transactions.length > 0;
    status.textContent = '这一年还没有账目。记入第一笔后，刷新即可查看图表。';
    render();
  } catch (error) {
    if (error.name === 'AbortError' || activeRequest !== controller) return;
    ledger = undefined;
    byId('content').hidden = true;
    status.classList.add('error');
    status.textContent = error.message || '暂时无法读取账本，请刷新重试。';
  } finally {
    if (activeRequest === controller) button.disabled = false;
  }
}

for (const key of ['month', 'currency', 'category']) {
  byId(key).addEventListener('change', (event) => {
    state[key] = event.target.value;
    render();
  });
}
for (const [id, key] of [['detail-period', 'detailPeriod'], ['detail-member', 'detailMember']]) {
  byId(id).addEventListener('change', (event) => {
    state[key] = event.target.value;
    state.limit = 12;
    renderTransactions();
  });
}
byId('year').addEventListener('change', (event) => load(event.target.value, true));
byId('refresh').addEventListener('click', () => load(state.year));
byId('more').addEventListener('click', () => {
  state.limit += 12;
  renderTransactions();
});
if (pagesLoader) {
  window.addEventListener('ourtab:unlocked', () => load('', true), { once: true });
} else {
  load();
}
