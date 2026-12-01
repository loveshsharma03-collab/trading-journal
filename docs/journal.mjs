import {options} from './options.mjs';
import {money, net, summarize, units, validate} from './finance.mjs';

const byId = id => document.getElementById(id);
const status = byId('status');
const review = byId('review');
const form = review.querySelector('form');
const local = location.hostname === '127.0.0.1';
const shownTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
});
const pageSize = 30;
let snapshot;
let page = 0;
let activeDeal;
let syncing = false;
let reviews = {};

try {
  reviews = JSON.parse(localStorage.getItem('mt5-journal-reviews') ?? '{}') ?? {};
  if (typeof reviews !== 'object' || Array.isArray(reviews)) reviews = {};
} catch {
  status.textContent = 'Saved reviews could not be loaded.';
}

function format(value) {
  return snapshot.account.currency + ' ' + money(value, snapshot.account.digits);
}

function cell(row, content) {
  const td = row.insertCell();
  td.textContent = content;
  return td;
}

function empty(container, message) {
  const p = document.createElement('p');
  p.textContent = message;
  container.replaceChildren(p);
}

function render() {
  const tbody = byId('rows');
  const chart = byId('chart');
  if (!snapshot) {
    empty(chart, 'Import a snapshot to see weekly or monthly trading P&L in IST.');
    tbody.replaceChildren();
    cell(tbody.insertRow(), 'No account history loaded.').colSpan = 7;
    return;
  }
  const {account, deals} = snapshot;
  const {trading, flows, periods} = summarize(deals, byId('period').value);
  byId('balance').textContent = format(units(account.balance));
  byId('equity').textContent = format(units(account.equity));
  byId('net').textContent = format(trading);
  byId('flows').textContent = format(flows);

  const bars = Array.from(periods).sort(([a], [b]) => a.localeCompare(b)).slice(-14);
  chart.replaceChildren();
  if (!bars.length) empty(chart, 'No trading P&L recorded.');
  const absolute = value => value < 0n ? -value : value;
  const max = Math.max(1, ...bars.map(([, value]) => Number(absolute(value))));
  for (const [label, value] of bars) {
    const row = document.createElement('div');
    row.className = 'chart-row';
    const date = document.createElement('span');
    date.textContent = label;
    const meter = document.createElement('meter');
    meter.setAttribute('aria-label', label + ' P&L magnitude');
    meter.max = max;
    meter.value = Number(absolute(value));
    const output = document.createElement('output');
    output.textContent = format(value);
    const direction = value < 0n ? 'negative' : 'positive';
    meter.classList.add(direction);
    output.classList.add(direction);
    row.append(date, meter, output);
    chart.append(row);
  }
  if (bars.length) {
    const caption = document.createElement('small');
    caption.textContent = (byId('period').value === 'week' ? 'Weeks starting Monday' : 'Calendar months')
      + ' · IST · latest 14 periods with trading activity';
    chart.append(caption);
  }

  const symbol = byId('symbol').value.trim().toUpperCase();
  const kind = byId('kind').value;
  const filtered = deals.filter(deal => (!kind || deal.kind === kind)
    && deal.symbol.toUpperCase().includes(symbol));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  page = Math.min(page, pages - 1);
  tbody.replaceChildren();
  for (const deal of filtered.slice(page * pageSize, (page + 1) * pageSize)) {
    const row = tbody.insertRow();
    cell(row, shownTime.format(new Date(deal.time)));
    cell(row, deal.symbol || '—');
    cell(row, [deal.kind, deal.side].filter(Boolean).join(' · ')).title = deal.comment;
    cell(row, deal.symbol ? deal.volume : '—');
    cell(row, deal.symbol ? deal.price : '—');
    cell(row, format(net(deal)));
    if (deal.kind === 'entry' || deal.kind === 'exit') {
      const button = document.createElement('button');
      button.textContent = reviews[account.id + '/' + deal.ticket] ? 'Edit review' : 'Review';
      button.addEventListener('click', () => openReview(account.id, deal));
      cell(row, '').append(button);
    } else cell(row, '—');
  }
  if (!filtered.length) cell(tbody.insertRow(), 'No records match.').colSpan = 7;
  byId('page').textContent = (page + 1) + ' / ' + pages + ' · ' + filtered.length + ' records';
  byId('prev').disabled = page === 0;
  byId('next').disabled = page + 1 === pages;
}

function openReview(accountId, deal) {
  activeDeal = accountId + '/' + deal.ticket;
  const prior = reviews[activeDeal] ?? {};
  byId('deal-info').textContent = deal.symbol + ' · ' + deal.side + ' · ticket ' + deal.ticket;
  const selections = byId('selections');
  selections.replaceChildren();
  for (const [key, categories] of Object.entries(options)) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const selected = Array.isArray(prior[key]) ? prior[key] : [];
    const label = key[0].toUpperCase() + key.slice(1);
    const updateCount = () => {
      const values = Array.from(details.querySelectorAll('input:checked')).map(input => input.value);
      summary.textContent = label + (values.length ? ' · ' + values.join(', ') : ' · Select');
    };
    details.append(summary);
    for (const [category, values] of Object.entries(categories)) {
      const fieldset = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = category;
      fieldset.append(legend);
      for (const value of values) {
        const item = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.name = key;
        box.value = value;
        box.checked = selected.includes(value);
        item.append(box, ' ' + value);
        fieldset.append(item);
      }
      details.append(fieldset);
    }
    details.addEventListener('change', updateCount);
    updateCount();
    selections.append(details);
  }
  form.elements.namedItem('notes').value = prior.notes ?? '';
  review.showModal();
}

function load(payload, source) {
  validate(payload);
  const priorAccount = snapshot?.account.id;
  payload.deals.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  snapshot = payload;
  if (priorAccount !== payload.account.id) page = 0;
  byId('export').disabled = false;
  status.textContent = source + ' · ' + shownTime.format(new Date(payload.fetchedAt))
    + ' IST · ' + payload.deals.length + ' records';
  render();
}

async function refresh() {
  if (syncing || document.hidden) return;
  syncing = true;
  try {
    const response = await fetch('/api/mt5', {cache: 'no-store', signal: AbortSignal.timeout(20000)});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'MT5 sync failed.');
    if (payload.fetchedAt !== snapshot?.fetchedAt || !status.textContent.startsWith('Connected to local MT5')) {
      load(payload, 'Connected to local MT5');
    }
  } catch (error) {
    status.textContent = error.message + (snapshot ? ' Showing the last loaded snapshot.' : '');
  } finally {
    syncing = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(form);
  const entry = {notes: fields.get('notes')};
  for (const key of Object.keys(options)) entry[key] = fields.getAll(key);
  const updated = {...reviews, [activeDeal]: entry};
  try {
    localStorage.setItem('mt5-journal-reviews', JSON.stringify(updated));
    reviews = updated;
    review.close();
    render();
  } catch {
    byId('deal-info').textContent = 'Browser storage is unavailable. Your review has not been saved.';
  }
});
byId('cancel').addEventListener('click', () => review.close());
byId('prev').addEventListener('click', () => { page--; render(); });
byId('next').addEventListener('click', () => { page++; render(); });
for (const id of ['symbol', 'kind', 'period']) {
  byId(id).addEventListener('input', () => { page = 0; render(); });
}
byId('import').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const imported = validate(JSON.parse(await file.text()));
    const added = {};
    for (const deal of imported.deals) {
      const entry = imported.reviews?.[deal.ticket];
      if (!entry || typeof entry.notes !== 'string') continue;
      const safeEntry = {notes: entry.notes};
      for (const key of Object.keys(options)) {
        const allowed = Object.values(options[key]).flat();
        safeEntry[key] = Array.isArray(entry[key]) ? entry[key].filter(value => allowed.includes(value)) : [];
      }
      added[imported.account.id + '/' + deal.ticket] = safeEntry;
    }
    if (Object.keys(added).length) {
      const updated = {...added, ...reviews};
      localStorage.setItem('mt5-journal-reviews', JSON.stringify(updated));
      reviews = updated;
    }
    load(imported, 'Imported snapshot');
  } catch (error) {
    status.textContent = error.message;
  } finally {
    event.target.value = '';
  }
});
byId('export').addEventListener('click', () => {
  const exportedReviews = {};
  for (const deal of snapshot.deals) {
    const existing = reviews[snapshot.account.id + '/' + deal.ticket];
    if (existing) exportedReviews[deal.ticket] = existing;
  }
  const payload = {...snapshot, reviews: exportedReviews};
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'mt5-snapshot-' + snapshot.fetchedAt.slice(0, 10) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

status.textContent ||= local ? 'Connecting to MT5…' : 'Import a private MT5 snapshot from your computer.';
byId('prev').disabled = true;
byId('next').disabled = true;
render();
if (local) {
  byId('sync').hidden = false;
  byId('sync').addEventListener('click', refresh);
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 30000);
  refresh();
}
