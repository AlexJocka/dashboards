'use strict';

// Pure calculations are also used by the Node regression tests.
function youthSum(rows, key) {
  const values = rows.map(row => row[key]).filter(value => typeof value === 'number' && Number.isFinite(value));
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

function youthComparison(rows, prefix) {
  const paired = rows.filter(row => typeof row[`${prefix}_plan`] === 'number' && typeof row[`${prefix}_actual`] === 'number');
  const plan = youthSum(paired, `${prefix}_plan`);
  const actual = youthSum(paired, `${prefix}_actual`);
  return {count: paired.length, plan, actual, delta: plan === null ? null : actual - plan,
    percent: plan > 0 ? actual / plan * 100 : null};
}

function youthFilter(rows, {year = '', status = '', query = ''}) {
  const search = query.trim().toLocaleLowerCase('ru');
  return rows.filter(row => (!year || row.year === year) && (!status || row.status === status)
    && (!search || [row.event, row.timing_reason, row.budget_reason, row.participants_reason]
      .some(value => String(value || '').toLocaleLowerCase('ru').includes(search))));
}

function youthReasons(rows, field = '') {
  const keys = field ? [field] : ['timing_reason', 'budget_reason', 'participants_reason'];
  const counts = new Map();
  for (const row of rows) {
    for (const key of keys) {
      const text = (row[key] || '').trim().replace(/\s+/g, ' ');
      if (!text) continue;
      const normalized = text.toLocaleLowerCase('ru');
      const group = counts.get(normalized) || {reason: text, count: 0};
      group.count += 1;
      counts.set(normalized, group);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'ru'));
}

function youthCsv(rows) {
  const keys = ['event', 'planned_date', 'actual_date', 'timing_reason', 'budget_plan', 'budget_actual',
    'budget_reason', 'participants_plan', 'participants_actual', 'participants_reason', 'indicator_plan', 'indicator_actual'];
  const header = ['Мероприятие', 'Плановый срок', 'Фактический срок', 'Причина отклонения сроков', 'Бюджет: план, руб.',
    'Бюджет: факт, руб.', 'Причина отклонения бюджета', 'Участники: план, чел.', 'Участники: факт, чел.',
    'Причина отклонения участников', 'Ключевой показатель: план', 'Ключевой показатель: факт'];
  const cell = value => {
    let text = String(value ?? '');
    // Neutralize formulas even when the formula marker follows whitespace/control characters.
    if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [header, ...rows.map(row => keys.map(key => row[key]))]
    .map(row => row.map(cell).join(';')).join('\r\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {youthSum, youthComparison, youthFilter, youthReasons, youthCsv};
}

if (typeof document !== 'undefined') {
  const reports = JSON.parse(document.getElementById('report-data').textContent);
  const $ = id => document.getElementById(id);
  const fmt = value => value === null || value === undefined ? '—' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1}).format(value);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
  const displayDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('.') : (value || '—');
  const signed = value => value === null ? '—' : `${value > 0 ? '+' : ''}${fmt(value)}`;
  let current, filtered = [];

  function bar(label, value, max, actual) {
    return `<div class="youth-bar-row"><span>${label}</span><div class="youth-bar-track"><div class="youth-bar-fill${actual ? ' youth-bar-fill--actual' : ''}" style="width:${value === null ? 0 : value / max * 100}%"></div></div><span class="youth-bar-value">${fmt(value)}</span></div>`;
  }

  function chart(prefix) {
    const rows = filtered.filter(row => row[`${prefix}_plan`] !== null || row[`${prefix}_actual`] !== null);
    const max = Math.max(1, ...rows.flatMap(row => [row[`${prefix}_plan`] || 0, row[`${prefix}_actual`] || 0]));
    return rows.map(row => {
      const comparison = youthComparison([row], prefix);
      const delta = comparison.delta === null ? 'План или факт не заполнен' : `Факт − план: ${signed(comparison.delta)}${prefix === 'budget' ? ' ₽' : ' чел.'}`;
      return `<div class="youth-chart-row"><div class="youth-chart-title"><span>${escape(row.event)}</span><small>${delta}</small></div>${bar('План', row[`${prefix}_plan`], max, false)}${bar('Факт', row[`${prefix}_actual`], max, true)}</div>`;
    }).join('') || '<p class="empty-chart">Нет заполненных показателей по выбранным фильтрам.</p>';
  }

  function renderReasons() {
    const reasons = youthReasons(filtered, $('reason-filter').value);
    const max = Math.max(1, ...reasons.map(item => item.count));
    $('reason-chart').innerHTML = reasons.map(item => `<div class="youth-reason-row"><span>${escape(item.reason)}</span><div class="youth-bar-track"><div class="youth-bar-fill youth-bar-fill--actual" style="width:${item.count / max * 100}%"></div></div><strong class="youth-bar-value">${item.count}</strong></div>`).join('')
      || '<p class="empty-chart">Причины отклонений не указаны.</p>';
  }

  function render() {
    filtered = youthFilter(current.youth.records, {year: $('year-filter').value, status: $('status-filter').value, query: $('event-search').value});
    const budget = youthComparison(filtered, 'budget');
    const participants = youthComparison(filtered, 'participants');
    const cards = [
      ['Мероприятий', filtered.length, `С заполненным фактом: ${filtered.filter(row => row.status === 'Факт заполнен').length}`],
      ['Бюджет по факту, ₽', youthSum(filtered, 'budget_actual'), `План всех выбранных: ${fmt(youthSum(filtered, 'budget_plan'))} ₽`],
      ['Участий по факту, чел.', youthSum(filtered, 'participants_actual'), `План всех выбранных: ${fmt(youthSum(filtered, 'participants_plan'))}; выполнение: ${fmt(participants.percent)}${participants.percent === null ? '' : '%'}`],
      ['Исполнение бюджета', budget.percent === null ? '—' : `${fmt(budget.percent)}%`, `Сопоставимых мероприятий: ${budget.count}; отклонение: ${signed(budget.delta)} ₽`],
    ];
    $('youth-kpis').innerHTML = cards.map(([label, value, note]) => `<article class="metric"><h2 class="metric__label">${label}</h2><p class="metric__value">${typeof value === 'number' ? fmt(value) : value ?? '—'}</p><p class="metric__note">${note}</p></article>`).join('');
    $('filter-summary').textContent = `Показано мероприятий: ${filtered.length} из ${current.youth.records.length}`;
    $('row-count').textContent = filtered.length;
    $('budget-chart').innerHTML = chart('budget');
    $('participants-chart').innerHTML = chart('participants');
    renderReasons();
    $('detail-body').innerHTML = filtered.map(row => {
      const delay = row.delay_days === null ? '' : row.delay_days > 0 ? `Позже плана на ${fmt(row.delay_days)} дн.` : row.delay_days < 0 ? `Раньше плана на ${fmt(-row.delay_days)} дн.` : 'В плановый срок';
      const reasons = [['Сроки', row.timing_reason], ['Бюджет', row.budget_reason], ['Участники', row.participants_reason]]
        .filter(([, value]) => value).map(([label, value]) => `<span class="youth-reason">${label}: ${escape(value)}</span>`).join('');
      return `<tr><td><strong>${escape(row.event)}</strong><span class="status">${escape(row.status)}</span></td><td>${escape(displayDate(row.planned_date))}<span class="youth-fact">${escape(displayDate(row.actual_date))}</span><small>${delay}</small></td><td>${fmt(row.budget_plan)}<span class="youth-fact">${fmt(row.budget_actual)}</span></td><td>${fmt(row.participants_plan)}<span class="youth-fact">${fmt(row.participants_actual)}</span></td><td>${escape(row.indicator_plan || '—')}<span class="youth-fact">${escape(row.indicator_actual || '—')}</span></td><td>${reasons || '—'}</td></tr>`;
    }).join('') || '<tr><td colspan="6">Нет мероприятий по выбранным фильтрам.</td></tr>';
    $('export-csv').disabled = !filtered.length;
  }

  function loadReport() {
    current = reports[Number($('report-select').value)];
    $('demo-tag').hidden = !current.demo;
    $('warnings').replaceChildren();
    for (const warning of current.warnings) {
      const message = document.createElement('p');
      message.className = 'notice';
      message.textContent = warning;
      $('warnings').append(message);
    }
    $('year-filter').replaceChildren(new Option('Все годы', ''));
    [...new Set(current.youth.records.map(row => row.year))].sort().forEach(year => $('year-filter').add(new Option(year, year)));
    $('status-filter').value = '';
    $('event-search').value = '';
    $('reason-filter').value = '';
    render();
  }

  if (reports.length) {
    $('report-select').addEventListener('change', loadReport);
    for (const id of ['year-filter', 'status-filter']) $(id).addEventListener('change', render);
    $('event-search').addEventListener('input', render);
    $('reason-filter').addEventListener('change', renderReasons);
    $('reset-filters').addEventListener('click', () => {
      for (const id of ['year-filter', 'status-filter', 'event-search', 'reason-filter']) $(id).value = '';
      render();
    });
    $('export-csv').addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([youthCsv(filtered)], {type: 'text/csv;charset=utf-8'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = current.demo ? 'Молодёжь_ДЕМО.csv' : 'Молодёжь.csv';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const requested = new URLSearchParams(window.location.search).get('file');
    const index = reports.findIndex(report => report.filename === requested);
    if (index >= 0) $('report-select').value = String(index);
    loadReport();
  }
}
