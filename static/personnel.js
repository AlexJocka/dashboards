'use strict';
const reports = JSON.parse(document.getElementById('report-data').textContent);
const $ = id => document.getElementById(id);
const fmt = value => value === null ? '-' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1}).format(value);
const metrics = [
  ['headcount', 'Среднесписочная численность'],
  ['dismissed', 'Уволено за период'],
  ['hired', 'Принято за период']
];
const colors = {headcount: 'personnel-headcount', dismissed: 'personnel-dismissed', hired: 'personnel-hired'};

function personnelReasonItems(value) {
  return String(value || '').split(/[,;\n]+/)
    .map(part => part.replace(/\s+/g, ' ').trim().replace(/^[\s.]+|[\s.]+$/g, ''))
    .filter(Boolean);
}

function personnelAggregate(records) {
  const reasonCounts = new Map();
  records.forEach((record, index) => {
    const hasSubcategories = !record.subcategory && records[index + 1]?.subcategory;
    if (!record.total && !hasSubcategories && (record.dismissed || 0) > 0) {
      for (const reason of personnelReasonItems(record.reasons)) {
        reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
      }
    }
  });
  const totals = Object.fromEntries(metrics.map(([key]) => {
    const values = records.filter(record => record.total && typeof record[key] === 'number').map(record => record[key]);
    return [key, values.length ? values.reduce((total, value) => total + value, 0) : null];
  }));
  const reason_frequencies = [...reasonCounts].sort((left, right) =>
    right[1] - left[1] || left[0].localeCompare(right[0], 'ru')).map(([reason, count]) => ({reason, count}));
  return {records, totals, reason_frequencies};
}

function combinePersonnel(reports, state) {
  const items = reports.flatMap(report => (report.personnel?.records || []).map(row => ({
    filename: report.filename, row, sources: row.sources || [],
  })));
  const records = CombineReports.bindSources(CombineReports.mergeRecords(items, {
    ...state,
    key: row => CombineReports.normalize(row.role),
    label: (row, filenames) => ({...row, role: `${row.role} (${filenames.join(', ')})`}),
  }));
  return {
    ...CombineReports.shell(reports),
    ...CombineReports.exportMeta(reports, state),
    personnel: personnelAggregate(records),
  };
}

function renderReport(report) {
  $('demo-tag').hidden = !report.demo;
  $('warnings').replaceChildren();
  report.warnings.forEach(warning => {
    const message = document.createElement('p');
    message.className = 'notice';
    message.textContent = warning;
    $('warnings').append(message);
  });

  const data = report.personnel;
  $('personnel-kpis').innerHTML = metrics.map(([key, label]) =>
    `<article class="metric"><h2 class="metric__label">${label}</h2><p class="metric__value">${fmt(data.totals[key])}</p><p class="metric__note">По строке «ИТОГО», человек</p></article>`
  ).join('');

  const categories = data.records.filter(row => !row.total && !row.subcategory
    && metrics.some(([key]) => row[key] !== null)).map(row => ({
    name: row.role, series: metrics.map(([key, label]) => [label, row[key], colors[key]]),
  }));
  DashboardUI.renderColumns($('personnel-category-chart'), categories, undefined, {
    unit: 'чел.', empty: 'Числовые показатели в этой книге не заполнены.',
  });

  const topCount = data.reason_frequencies[0]?.count;
  const reasons = data.reason_frequencies.map(({reason, count}) => ({
    name: reason, series: [['Упоминания', count, 'personnel-reason']],
    note: count === topCount ? 'Наиболее частая причина' : '',
  }));
  DashboardUI.renderColumns($('personnel-reason-chart'), reasons, undefined, {
    empty: 'В отчёте не указаны причины увольнения.',
  });

  const tables = data.records.length ? [{
    title: 'Движение персонала по категориям',
    columns: ['Категория персонала', ...metrics.map(([, label]) => label), 'Причины увольнения'],
    rows: data.records.map(row => [row.role, ...metrics.map(([key]) => row[key]), row.reasons || null]),
    rowClasses: data.records.map(row => row.total ? 'personnel-total' : row.subcategory ? 'personnel-subcategory' : ''),
  }] : [];
  const template = report.template || report.filename;
  DashboardUI.renderDetailTables($('personnel-detail'), tables, {
    filename: report.filename,
    template,
    exportRows: CombineReports.rowsToCopy(data.records.map(row => row._sourcesByFile), template, report.combineMode),
    clearRows: report.clearRows || [],
    combineMode: report.combineMode,
    downloadName: report.combined ? 'Общие данные.xlsx' : report.filename,
    note: 'Подкатегории показаны отдельно от итогов по основным категориям.',
  });
}

if (reports.length) DashboardUI.bindReportPicker(reports, renderReport, combinePersonnel);
