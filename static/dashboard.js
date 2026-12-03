'use strict';
const reports = JSON.parse(document.getElementById('report-data').textContent);
const $ = id => document.getElementById(id);
const fmt = v => v === null ? '-' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1}).format(v);
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum = (rows,key) => {const values=rows.map(r=>r[key]).filter(v=>typeof v === 'number');return values.length ? values.reduce((a,b)=>a+b,0) : null;};
let current, filtered = [], trainingGroups = [];
const filters = [['year-filter','year','Все годы'],['university-filter','university','Все организации'],['program-filter','program','Все программы']];

function loadReport() {
  current=reports[Number($('report-select').value)];
  $('demo-tag').hidden=!current.demo;
  $('page-title').textContent=current.code==='F02A'?'Целевые студенты и треки':current.title;
  $('warnings').replaceChildren();
  current.warnings.forEach(w=>{const p=document.createElement('p');p.className='notice';p.textContent=w;$('warnings').append(p);});
  const students=Boolean(current.students);
  $('student-content').hidden=!students;
  $('filters').hidden=!students;
  $('other-content').hidden=students;
  if(!students){
    trainingGroups = getTrainingGroups(current);
    const hasPrograms = Boolean(current.analytics);
    $('training-course-legend').hidden = !hasPrograms;
    $('training-controls').hidden = !trainingGroups.some(group => group.series.some(([, value]) => value !== null));
    fillOptions('training-month', trainingGroups.map(group => group.name), 'Все месяцы', '');
    renderTraining();
    return;
  }
  for(const [id,key,label] of filters){
    const select=$(id);select.replaceChildren(new Option(label,''));
    [...new Set(current.students.records.map(r=>r[key]))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})).forEach(v=>select.add(new Option(v,v)));
  }
  $('student-search').value = '';
  $('comparison-search').value = '';
  $('comparison-limit').value = '10';
  $('status-university').value = '';
  render();
}

function fillOptions(id, values, placeholder, selected) {
  const select = $(id);
  select.replaceChildren(new Option(placeholder, ''), ...values.map(value => new Option(value, value)));
  select.value = values.includes(selected) ? selected : '';
}

function bindChartPoints(container, selector, render, {multiple = false, reset = null} = {}) {
  const targets = [...container.querySelectorAll(selector)];
  const selected = new Set();
  let preview = null;
  const refresh = () => {
    for (const target of targets) {
      const active = target.dataset.point === (preview ?? (multiple ? null : selected.values().next().value));
      target.classList.toggle('is-active', active);
      if (target.matches('button')) {
        target.setAttribute('aria-pressed', String(selected.has(target.dataset.point)));
      }
    }
    render(preview ?? selected.values().next().value ?? null, [...selected]);
  };
  for (const target of targets) {
    const point = target.dataset.point;
    target.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      preview = point;
      refresh();
    });
    target.addEventListener('pointerleave', () => { preview = null; refresh(); });
    target.addEventListener('focus', () => {
      if (target.matches(':focus-visible')) { preview = point; refresh(); }
    });
    target.addEventListener('blur', () => { preview = null; refresh(); });
    target.addEventListener('click', () => {
      if (selected.has(point)) {
        selected.delete(point);
      } else {
        if (!multiple) selected.clear();
        selected.add(point);
      }
      preview = null;
      refresh();
    });
  }
  const clear = () => {
    selected.clear();
    preview = null;
    refresh();
  };
  reset?.addEventListener('click', clear);
  container.addEventListener('keydown', event => {
    if (event.key === 'Escape') clear();
  });
}

function columnScale(values) {
  const lower = Math.min(0, ...values);
  const upper = Math.max(0, ...values);
  const interval = (upper - lower || 4) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(interval));
  const step = ([1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= interval) || 10) * magnitude;
  const min = Math.floor(lower / step);
  const max = Math.max(min + 1, Math.ceil(upper / step));
  const percent = value => (max - value / step) / (max - min) * 100;
  const ticks = Array.from({length: max - min + 1}, (_, index) => (max - index) * step);
  return {percent, ticks};
}

function renderColumns(container, groups, scaleValues, {multiple = false} = {}) {
  if (!groups.length) {
    container.innerHTML = '<div class="empty-chart">Нет данных по выбранным фильтрам</div>';
    return;
  }
  const {percent, ticks} = columnScale(scaleValues);
  const zero = percent(0);
  const points = [];
  const columns = groups.map(({name, series}) => {
    const bars = series.map(([label, value, kind]) => {
      const index = points.push({name, label, value}) - 1;
      const description = `${name}, ${label}: ${value === null ? 'нет значения' : fmt(value)}`;
      const position = percent(value ?? 0);
      const top = Math.min(position, zero);
      const height = Math.abs(position - zero);
      const shape = `<span class="column-shape ${value === null ? 'is-missing' : ''}"></span>`;
      const attrs = `class="column-button ${kind}" style="--column-top:${top}%;--column-height:${height}%"`;
      if (multiple && value === null) return `<span role="img" aria-label="${escapeHtml(description)}" ${attrs}>${shape}</span>`;
      return `<button type="button" ${attrs} data-point="${index}" aria-pressed="false"
        aria-label="${escapeHtml(description)}">${shape}</button>`;
    }).join('');
    return `<div class="column-group"><div class="column-series">${bars}</div><span class="column-label" title="${escapeHtml(name)}">${escapeHtml(name)}</span></div>`;
  }).join('');
  const axis = ticks.map(value => `<span style="top:${percent(value)}%">${fmt(value)}</span>`).join('');
  const lines = ticks.map(value => `<i class="${value === 0 ? 'is-zero' : ''}" style="top:${percent(value)}%"></i>`).join('');
  const hint = multiple ? 'Выберите один или несколько столбцов, чтобы увидеть сумму.' : 'Выберите столбец, чтобы увидеть значение.';
  container.innerHTML = `<div class="column-widget"><div class="column-chart">
    <div class="column-axis" aria-hidden="true">${axis}</div>
    <div class="column-scroll" tabindex="0" role="region" aria-label="Столбцы диаграммы">
      <div class="column-plot"><div class="column-grid" aria-hidden="true">${lines}</div>${columns}</div>
    </div>
  </div><div class="column-summary">
    <p class="column-total" aria-live="polite" hidden></p>
    <p class="column-readout" aria-live="polite">${hint}</p>
    ${multiple ? '<button type="button" class="button column-reset">Сбросить выбор</button>' : ''}
  </div></div>`;
  const readout = container.querySelector('.column-readout');
  const total = container.querySelector('.column-total');
  bindChartPoints(container.firstElementChild, 'button.column-button', (index, selected) => {
    const point = index === null ? null : points[Number(index)];
    const selection = multiple && selected.length > 0;
    total.hidden = !selection;
    total.textContent = selection
      ? `Сумма по выбранным столбцам: ${fmt(selected.reduce((count, key) => count + points[Number(key)].value, 0))} чел. (${selected.length} выбрано)`
      : '';
    readout.textContent = point
      ? `${point.name} · ${point.label}: ${point.value === null ? 'нет значения' : fmt(point.value)}`
      : hint;
  }, {multiple, reset: container.querySelector('.column-reset')});
}

function getTrainingGroups(report) {
  const chart = report.chart;
  const details = report.analytics?.tables.find(table => table.id === 'detail')?.rows;
  if (!details) {
    return chart ? chart.labels.map((name, index) => ({
      name, series: [['Завершили обучение', chart.values[index], 'trained']],
    })) : [];
  }
  const groups = new Map();
  for (const {month, program, completed} of details) {
    if (!groups.has(month)) groups.set(month, []);
    const series = groups.get(month);
    series.push([program, completed, `course-${series.length + 1}`]);
  }
  return Array.from(groups, ([name, series]) => ({name, series}));
}

function renderTraining() {
  const container = $('training-chart');
  const values = trainingGroups.flatMap(group => group.series.map(([, value]) => value)).filter(value => value !== null);
  if (!values.length) {
    container.innerHTML = '<div class="empty-chart">В отчёте нет данных о завершивших обучение.</div>';
    return;
  }
  const month = $('training-month').value;
  const groups = trainingGroups.filter(group => !month || month === group.name);
  renderColumns(container, groups, values, {multiple: true});
}

function renderComparison() {
  const query = $('comparison-search').value.trim().toLocaleLowerCase('ru');
  const byUniversity = new Map();
  for (const row of filtered) {
    if (!row.university.toLocaleLowerCase('ru').includes(query)) continue;
    if (!byUniversity.has(row.university)) byUniversity.set(row.university, []);
    byUniversity.get(row.university).push(row);
  }
  const groups = Array.from(byUniversity, ([name, rows]) => ({
    name, plan: sum(rows, 'plan'), contracts: sum(rows, 'contracts'),
  })).sort((a, b) => (b.contracts ?? 0) - (a.contracts ?? 0) || a.name.localeCompare(b.name, 'ru'));
  const visible = groups.slice(0, Number($('comparison-limit').value) || groups.length);
  $('university-count').textContent = `Показано ${visible.length} из ${groups.length} организаций`;
  renderColumns($('comparison-chart'), visible.map(({name, plan, contracts}) => ({
    name, series: [['План приёма', plan, 'plan'], ['Договоры', contracts, 'contracts']],
  })), visible.flatMap(({plan, contracts}) => [plan ?? 0, contracts ?? 0]));
}

function render(){
  const query=($('student-search')?.value||'').trim().toLocaleLowerCase('ru');
  filtered=current.students.records.filter(r=>filters.every(([id,key])=>!$(id).value||r[key]===$(id).value)&&(!query||[r.university,r.program,r.specialty].some(v=>v.toLocaleLowerCase('ru').includes(query))));
  const totals=Object.fromEntries(['plan','quota','contracts','studying','employed','terminated','graduates'].map(k=>[k,sum(filtered,k)]));
  const cards=[['studying','Продолжают обучение','Контингент на дату'],['employed','Трудоустроены','После завершения обучения'],['terminated','Договоры расторгнуты','На дату отчёта'],['graduates','К трудоустройству','План выпускаемых']];
  $('kpis').innerHTML=cards.map(([key,label,note])=>`<article class="metric"><h2 class="metric__label">${label}</h2><p class="metric__value" data-metric="${key}">${fmt(totals[key])}</p><p class="metric__note">${note}</p></article>`).join('');
  const universities = [...new Set(filtered.map(row => row.university))]
    .sort((a, b) => a.localeCompare(b, 'ru'));
  fillOptions('status-university', universities, 'Все организации', $('status-university').value);
  renderComparison();
  renderStatus();
  $('row-count').textContent=filtered.length;
  $('detail-body').innerHTML=filtered.map(r=>`<tr><td><strong>${escapeHtml(r.university)}</strong><small>${escapeHtml(r.program)}</small></td><td>${escapeHtml(r.year)}</td>${['plan','quota','contracts','studying','employed','terminated'].map(k=>`<td class="${k==='contracts'?'contract-cell':''}">${fmt(r[k])}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="8">Нет заполненных строк по выбранным фильтрам</td></tr>';
}

function renderStatus() {
  const university = $('status-university').value;
  const rows = university ? filtered.filter(row => row.university === university) : filtered;
  const contracts = sum(rows, 'contracts');
  const statuses = [
    ['Продолжают обучение', sum(rows, 'studying'), '#087d6b'],
    ['Трудоустроены', sum(rows, 'employed'), '#9c3d76'],
    ['Договор расторгнут', sum(rows, 'terminated'), '#b04324'],
  ];
  const known = statuses.reduce((total, [, value]) => total + (value ?? 0), 0);
  const valid = contracts !== null && rows.every(row =>
    ['contracts', 'studying', 'employed', 'terminated'].every(key => row[key] !== null && row[key] >= 0)
    && row.studying + row.employed + row.terminated <= row.contracts
  );
  if (valid && contracts > known) statuses.push(['Статус не указан', contracts - known, '#596477']);
  const hasSegments = valid && contracts > 0;
  let offset = 0;
  const segments = hasSegments ? statuses.map(([label, value, color], index) => {
    if (value <= 0) return '';
    const length = value / contracts * 100;
    const segment = `<circle class="donut-segment" data-point="${index}" cx="80" cy="80" r="63" pathLength="100"
      fill="none" stroke="${color}" stroke-width="23" stroke-dasharray="${length} ${100 - length}" stroke-dashoffset="${-offset}">
      <title>${label}: ${fmt(value)} · ${fmt(length)}%</title></circle>`;
    offset += length;
    return segment;
  }).join('') : '';
  const legend = statuses.map(([label, value, color], index) => {
    const interactive = hasSegments && value > 0;
    const description = `<span class="status-label"><i style="--color:${color}"></i>${label}</span>
      <span class="status-values"><strong>${fmt(value)}</strong><small>${hasSegments ? fmt(value / contracts * 100) + '%' : '–'}</small></span>`;
    return interactive
      ? `<button type="button" class="status-row" data-point="${index}" aria-pressed="false">${description}</button>`
      : `<div class="status-row">${description}</div>`;
  }).join('');
  $('status-chart').innerHTML = `<div class="donut-controls"><div class="donut-wrap">
    <svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="63" fill="none" stroke="#e8ecf1" stroke-width="23"/>${segments}</svg>
    <div class="donut-center" aria-live="polite"><strong id="donut-value">${fmt(contracts)}</strong><span id="donut-label">всего договоров</span><span id="donut-share"></span></div>
  </div><div class="status-legend">${legend}</div></div>` +
  (!rows.length ? '<p class="empty-chart">Нет данных по выбранным фильтрам</p>'
    : !valid ? '<p class="notice">Для расчёта долей нужны полные и согласованные значения. Показаны доступные суммы.</p>' : '');

  const plot = $('status-chart');
  const wrap = plot.querySelector('.donut-wrap');
  bindChartPoints(plot.firstElementChild, '[data-point]', index => {
    const [label, value] = index === null ? ['всего договоров', contracts] : statuses[Number(index)];
    $('donut-value').textContent = fmt(value);
    $('donut-label').textContent = label;
    $('donut-share').textContent = index === null ? '' : fmt(value / contracts * 100) + '%';
    wrap.classList.toggle('has-active', index !== null);
  });
}

function exportCsv(){
  const keys=['university','program','year','plan','quota','contracts','studying','employed','terminated'];
  const header=['Организация','Программа','Год','План','Квоты','Договоры','Обучаются','Трудоустроены','Расторгнуты'];
  const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  const csv=[header,...filtered.map(r=>keys.map(k=>r[k]))].map(row=>row.map(cell).join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=current.demo?'Целевые_студенты_ДЕМО.csv':'Целевые_студенты.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
if(reports.length){
  $('report-select').addEventListener('change',loadReport);
  filters.forEach(([id])=>$(id).addEventListener('change',render));
  $('reset-filters').addEventListener('click',()=>{filters.forEach(([id])=>$(id).value='');if($('student-search'))$('student-search').value='';render();});
  $('student-search')?.addEventListener('input',render);
  $('export-csv').addEventListener('click',exportCsv);
  $('comparison-search').addEventListener('input', renderComparison);
  $('comparison-limit').addEventListener('change', renderComparison);
  $('status-university').addEventListener('change', renderStatus);
  $('training-month').addEventListener('change', renderTraining);
  const requested=new URLSearchParams(window.location.search).get('file');
  const reportIndex=reports.findIndex(report=>report.filename===requested);
  if(reportIndex>=0) $('report-select').value=String(reportIndex);
  loadReport();
}
