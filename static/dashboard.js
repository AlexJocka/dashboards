'use strict';
const reports = JSON.parse(document.getElementById('report-data').textContent);
const $ = id => document.getElementById(id);
const fmt = v => v === null ? '-' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1}).format(v);
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum = (rows,key) => {const values=rows.map(r=>r[key]).filter(v=>typeof v === 'number');return values.length ? values.reduce((a,b)=>a+b,0) : null;};
let current, filtered = [];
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
    $('training-controls').hidden = !current.chart;
    fillOptions('training-month', current.chart?.labels || [], 'Все месяцы', '');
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

function barGroup(name, series, max, annotation = '') {
  const bars = series.map(([label, value, kind]) => {
    const width = Math.max(0, (value ?? 0) / max * 100);
    return `<div class="bar-line" aria-label="${label}: ${fmt(value)}">
      <div class="bar-track" aria-hidden="true"><div class="bar ${kind}" style="width:${width}%"></div></div>
      <span class="bar-value" title="${label}: ${fmt(value)}">${fmt(value)}</span>
    </div>`;
  }).join('');
  return `<div class="bar-group"><div class="bar-heading"><span class="bar-name">${escapeHtml(name)}</span><small>${annotation}</small></div>${bars}</div>`;
}

function renderTraining() {
  const chart = current.chart;
  if (!chart) {
    $('training-chart').innerHTML = '<div class="empty-chart">В отчёте нет данных для графика.</div>';
    return;
  }
  const month = $('training-month').value;
  const max = Math.max(1, ...chart.values);
  $('training-chart').innerHTML = chart.labels.map((name, index) => {
    return !month || month === name
      ? barGroup(name, [['Обучено', chart.values[index], 'trained']], max)
      : '';
  }).join('');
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
  const max = Math.max(1, ...visible.flatMap(({plan, contracts}) => [plan ?? 0, contracts ?? 0]));
  $('university-count').textContent = `Показано ${visible.length} из ${groups.length} организаций`;
  $('comparison-chart').innerHTML = visible.map(({name, plan, contracts}) => {
    const ratio = plan > 0 && contracts !== null ? fmt(contracts / plan * 100) + '% плана' : '';
    return barGroup(name, [['План приёма', plan, 'plan'], ['Договоры', contracts, 'contracts']], max, ratio);
  }).join('') || '<div class="empty-chart">Нет данных по выбранным фильтрам</div>';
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
    const segment = `<circle class="donut-segment" data-status="${index}" cx="80" cy="80" r="63" pathLength="100"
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
      ? `<button type="button" class="status-row" data-status="${index}" aria-pressed="false">${description}</button>`
      : `<div class="status-row">${description}</div>`;
  }).join('');
  $('status-chart').innerHTML = `<div class="donut-wrap">
    <svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="63" fill="none" stroke="#e8ecf1" stroke-width="23"/>${segments}</svg>
    <div class="donut-center" aria-live="polite"><strong id="donut-value">${fmt(contracts)}</strong><span id="donut-label">всего договоров</span></div>
  </div><div class="status-legend">${legend}</div>` +
  (!rows.length ? '<p class="empty-chart">Нет данных по выбранным фильтрам</p>'
    : !valid ? '<p class="notice">Для расчёта долей нужны полные и согласованные значения. Показаны доступные суммы.</p>' : '');

  let selected = null;
  const targets = $('status-chart').querySelectorAll('[data-status]');
  targets.forEach(target => target.addEventListener('click', () => {
    const index = Number(target.dataset.status);
    selected = selected === index ? null : index;
    targets.forEach(element => {
      const match = Number(element.dataset.status) === selected;
      element.classList.toggle('is-muted', selected !== null && !match);
      if (element.matches('button')) element.setAttribute('aria-pressed', String(match));
    });
    const [label, value] = selected === null ? ['всего договоров', contracts] : statuses[selected];
    $('donut-value').textContent = fmt(value);
    $('donut-label').textContent = label;
  }));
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
