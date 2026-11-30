const el = id => document.getElementById(id);
const numbers = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const format = number => number == null ? 'Unavailable' : numbers.format(number);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const pageSize = 8;
let page = 0;
let snapshot;

function node(name, text, className) {
  const element = document.createElement(name);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function svgNode(name, attributes, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text) element.textContent = text;
  return element;
}

function animateUpdate(element, distance, duration) {
  element.getAnimations().forEach(animation => animation.cancel());
  if (!reducedMotion.matches) {
    element.animate([{ opacity: .5, transform: 'translateX(' + distance + 'px)' }, { opacity: 1, transform: 'none' }],
      { duration, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  }
}

function renderChart({ scannedAt, sessions }) {
  const chart = el('chart');
  const days = new Map();
  const date = new Date(scannedAt);
  date.setUTCDate(date.getUTCDate() - 13);
  for (let index = 0; index < 14; index++) {
    days.set(date.toISOString().slice(0, 10), { label: dayLabel.format(date), total: 0, known: 0, missing: 0 });
    date.setUTCDate(date.getUTCDate() + 1);
  }
  for (const session of sessions) {
    const day = days.get(session.startedAt.slice(0, 10));
    if (!day) continue;
    if (session.usage?.total != null) {
      day.total += session.usage.total;
      day.known++;
    } else {
      day.missing++;
    }
  }

  const plotted = [...days.values()];
  const anyKnown = plotted.some(day => day.known);
  el('chart-note').hidden = !anyKnown;
  const inspector = el('chart-inspector');
  inspector.hidden = !anyKnown;
  if (!anyKnown) {
    chart.replaceChildren(node('p', 'No session token totals are available for this period.', 'empty'));
    return;
  }
  const max = Math.max(1, ...plotted.map(day => day.total));
  const step = 10 ** Math.floor(Math.log10(max));
  const ceiling = Math.ceil(max / step) * step;
  const baseline = 147;
  const height = 125;
  const daySelect = el('chart-day');
  const detail = el('chart-detail');
  const dayMarks = [];
  const chartSvg = svgNode('svg', { viewBox: '0 0 560 180', role: 'img', 'aria-labelledby': 'plot-title plot-description' });
  chartSvg.append(
    svgNode('title', { id: 'plot-title' }, 'Recorded tokens by session start date'),
    svgNode('desc', { id: 'plot-description' }, plotted.map(day => {
      const value = day.known ? format(day.total) + ' tokens' : 'no totals';
      return day.label + ': ' + value + (day.missing ? ', ' + format(day.missing) + ' without totals' : '');
    }).join('. ')),
  );
  for (const fraction of [0, 0.5, 1]) {
    const y = baseline - fraction * height;
    chartSvg.append(
      svgNode('line', { x1: 54, x2: 552, y1: y, y2: y, class: 'gridline' }),
      svgNode('text', { x: 0, y: y + 4, class: 'axis-label' }, compact.format(ceiling * fraction)),
    );
  }
  function selectDay(index) {
    const day = plotted[index];
    daySelect.selectedIndex = index;
    dayMarks.forEach((mark, position) => mark.classList.toggle('selected', index === position));
    const result = day.known ? format(day.total) + ' tokens' : 'No token totals';
    const coverage = day.known + day.missing;
    detail.textContent = coverage ? result + ' · ' + format(day.known) + '/' + format(coverage) + ' sessions with totals' : 'No sessions recorded';
    animateUpdate(detail, 3, 160);
  }

  plotted.forEach((day, index) => {
    const x = 60 + index * 35.4;
    const mark = svgNode('g', { class: 'day-mark' });
    const hitArea = svgNode('rect', { x: x - 6, y: 17, width: 34, height: 136, rx: 2, class: 'day-hit' });
    mark.append(hitArea);
    mark.addEventListener('click', () => selectDay(index));
    if (day.known) {
      const barHeight = Math.max(2, day.total / ceiling * height);
      const bar = svgNode('rect', { x, y: baseline - barHeight, width: 22, height: barHeight, rx: 2, class: 'bar' });
      mark.append(bar);
    } else if (day.missing) {
      mark.append(svgNode('line', { x1: x + 5, x2: x + 17, y1: baseline - 1, y2: baseline - 1, class: 'missing-bar' }));
    }
    if ([0, 4, 8, 13].includes(index)) {
      mark.append(svgNode('text', { x: x + 11, y: 173, 'text-anchor': 'middle', class: 'axis-label' }, day.label));
    }
    chartSvg.append(mark);
    dayMarks.push(mark);
  });
  const previousDay = daySelect.value;
  daySelect.replaceChildren(...plotted.map(day => node('option', day.label)));
  daySelect.onchange = () => selectDay(daySelect.selectedIndex);
  chart.replaceChildren(chartSvg);
  const previousIndex = plotted.findIndex(day => day.label === previousDay);
  selectDay(previousIndex >= 0 ? previousIndex : plotted.findLastIndex(day => day.known));
}

function renderSources(agents) {
  const rows = agents.map(agent => {
    const row = node('li', '', 'source');
    const text = node('div', '');
    const label = node('p', agent.name, 'source-name');
    const command = agent.detected === null ? 'Detection disabled in demo'
      : agent.detected ? 'Command detected on PATH' : 'Command not found on PATH';
    let status = 'Detection only';
    let detail = command;
    let hasData = false;
    if (agent.integrated) {
      const diagnostics = agent.diagnostics;
      if (!diagnostics.sourceFound) {
        status = diagnostics.skipped ? 'Read issue' : 'No log folders';
      } else if (agent.sessions === 0) {
        status = diagnostics.skipped ? 'Read issue' : 'No sessions';
      } else if (agent.withTotals === 0) {
        status = 'No token totals';
      } else {
        hasData = true;
        status = agent.withTotals < agent.sessions || diagnostics.skipped ? 'Partial totals' : 'Totals available';
      }
      if (agent.sessions) detail += ' · ' + format(agent.withTotals) + '/' + format(agent.sessions) + ' with totals';
      if (diagnostics.skipped) detail += ' · ' + format(diagnostics.skipped) + ' read issues';
    }
    const prompt = node('span', agent.integrated ? '>_' : '··', 'source-mark');
    prompt.setAttribute('aria-hidden', 'true');
    text.append(label, node('p', detail, 'source-detail'));
    row.append(prompt, text, node('span', status, hasData ? 'source-status has-data' : 'source-status'));
    return row;
  });
  el('sources').replaceChildren(...rows);
}

function renderSessions(direction = 0) {
  const { sessions, agents } = snapshot;
  const agentNames = new Map(agents.map(agent => [agent.id, agent.name]));
  const offset = page * pageSize;
  el('empty-sessions').hidden = sessions.length > 0;
  el('scroll-hint').hidden = sessions.length === 0;
  el('session-table').hidden = sessions.length === 0;
  el('pager').hidden = sessions.length === 0;
  el('sessions').replaceChildren(...sessions.slice(offset, offset + pageSize).map(session => {
    const row = document.createElement('tr');
    const identity = document.createElement('td');
    identity.append(node('strong', agentNames.get(session.agent) ?? session.agent), node('span', session.id.slice(0, 12), 'session-id'));
    row.append(identity, node('td', dateTime.format(new Date(session.startedAt))));
    for (const field of ['total', 'input', 'output']) {
      const value = session.usage?.[field];
      row.append(node('td', format(value), value == null ? 'numeric missing' : 'numeric'));
    }
    return row;
  }));
  el('page-status').textContent = sessions.length
    ? format(offset + 1) + '–' + format(Math.min(offset + pageSize, sessions.length)) + ' of ' + format(sessions.length) : '';
  el('previous').disabled = page === 0;
  el('next').disabled = offset + pageSize >= sessions.length;
  if (direction) animateUpdate(el('sessions'), direction * 8, 200);
}

function render(data) {
  const known = data.sessions.filter(session => session.usage?.total != null);
  el('total').textContent = format(known.length ? known.reduce((sum, session) => sum + session.usage.total, 0) : null);
  el('session-count').textContent = format(data.sessions.length);
  el('coverage').textContent = format(known.length) + ' of ' + format(data.sessions.length) + ' sessions with totals';
  el('demo').hidden = data.mode !== 'demo';
  renderChart(data);
  renderSources(data.agents);
  renderSessions();
  el('dashboard').hidden = false;
}

async function refresh() {
  el('refresh').disabled = true;
  el('refresh-label').textContent = 'Reading logs…';
  el('error').hidden = true;
  el('scan-status').textContent = 'Reading data…';
  try {
    const response = await fetch('/api/dashboard', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not read dashboard data');
    snapshot = await response.json();
    page = 0;
    render(snapshot);
    el('scan-status').textContent = (snapshot.mode === 'demo' ? 'Demo generated ' : 'Last scanned ')
      + dateTime.format(new Date(snapshot.scannedAt)) + ' UTC';
  } catch {
    el('scan-status').textContent = 'Refresh failed';
    el('error').textContent = 'Unable to load usage data. Check that the local server is running and try again.'
      + (snapshot ? ' The dashboard may still show previously loaded data.' : '');
    el('error').hidden = false;
  } finally {
    el('refresh').disabled = false;
    el('refresh-label').textContent = 'Refresh data';
  }
}

el('refresh').addEventListener('click', refresh);
el('previous').addEventListener('click', () => {
  page--;
  renderSessions(-1);
  if (el('previous').disabled) el('next').focus({ preventScroll: true });
});
el('next').addEventListener('click', () => {
  page++;
  renderSessions(1);
  if (el('next').disabled) el('previous').focus({ preventScroll: true });
});
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) {
    for (const id of ['chart-detail', 'sessions']) {
      el(id).getAnimations().forEach(animation => animation.cancel());
    }
  }
});
refresh();
