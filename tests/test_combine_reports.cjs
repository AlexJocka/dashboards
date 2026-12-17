const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {mergeRecords, mergeTables, rebuildCharts, rowsToCopy} = require('../static/combine-reports.js');

const row = (role, headcount, total = false) => ({role, headcount, total, reasons: ''});

test('identical rows collapse once and keep a row that exists in only one file', () => {
  const items = [
    {filename: 'a.xlsx', row: row('Руководители', 10)},
    {filename: 'a.xlsx', row: row('Рабочие', 4)},
    {filename: 'b.xlsx', row: row('Руководители', 10)},
    {filename: 'b.xlsx', row: row('Специалисты', 3)},
  ];
  const merged = mergeRecords(items, {
    mode: 'newest', priority: 'b.xlsx',
    key: item => item.role, label: (item, files) => ({...item, role: `${item.role} (${files.join(', ')})`}),
  }).map(item => item.row);
  assert.deepEqual(merged.map(item => item.role), ['Руководители', 'Рабочие', 'Специалисты']);
  assert.equal(merged[0].headcount, 10);
});

test('newest file replaces a conflicting row and duplicate mode keeps both names', () => {
  const items = [
    {filename: 'a.xlsx', row: row('Руководители', 10)},
    {filename: 'b.xlsx', row: row('Руководители', 12)},
    {filename: 'a.xlsx', row: row('Итого', 10, true)},
    {filename: 'b.xlsx', row: row('Итого', 12, true)},
  ];
  const options = {
    key: item => item.role,
    label: (item, files) => ({...item, role: `${item.role} (${files.join(', ')})`}),
  };
  const newest = mergeRecords(items, {...options, mode: 'newest', priority: 'b.xlsx'}).map(item => item.row);
  assert.deepEqual(newest.map(item => [item.role, item.headcount]), [['Руководители', 12], ['Итого', 12]]);
  const duplicates = mergeRecords(items, {...options, mode: 'duplicates', priority: 'b.xlsx'}).map(item => item.row);
  assert.deepEqual(duplicates.map(item => item.role), [
    'Руководители (a.xlsx)', 'Руководители (b.xlsx)', 'Итого (a.xlsx)', 'Итого (b.xlsx)',
  ]);
});

test('duplicates keep one identical row and every differing file, unique keeps the rest', () => {
  const items = [
    {filename: 'a.xlsx', row: row('Руководители', 10), sources: [{sheet: 'Форма', row: 5}]},
    {filename: 'b.xlsx', row: row('Руководители', 10), sources: [{sheet: 'Форма', row: 5}]},
    {filename: 'c.xlsx', row: row('Руководители', 10), sources: [{sheet: 'Форма', row: 5}]},
    {filename: 'a.xlsx', row: row('Рабочие', 1), sources: [{sheet: 'Форма', row: 6}]},
    {filename: 'b.xlsx', row: row('Рабочие', 2), sources: [{sheet: 'Форма', row: 6}]},
    {filename: 'c.xlsx', row: row('Рабочие', 3), sources: [{sheet: 'Форма', row: 6}]},
    {filename: 'a.xlsx', row: row('Специалисты', 4), sources: [{sheet: 'Форма', row: 7}]},
    {filename: 'c.xlsx', row: row('Стажёры', 8), sources: [{sheet: 'Форма', row: 8}]},
  ];
  const options = {
    key: item => item.role,
    label: (item, files) => ({...item, role: `${item.role} (${files.join(', ')})`}),
  };
  const duplicates = mergeRecords(items, {...options, mode: 'duplicates', priority: 'c.xlsx'});
  assert.deepEqual(duplicates.map(item => item.row.role), [
    'Руководители', 'Рабочие (a.xlsx)', 'Рабочие (b.xlsx)', 'Рабочие (c.xlsx)',
  ]);
  assert.deepEqual(rowsToCopy(duplicates.map(item => Object.fromEntries(item.sourcesByFile)), 'a.xlsx', 'duplicates'), [
    {filename: 'a.xlsx', sheet: 'Форма', row: 5},
    {filename: 'a.xlsx', sheet: 'Форма', row: 6},
    {filename: 'b.xlsx', sheet: 'Форма', row: 6},
    {filename: 'c.xlsx', sheet: 'Форма', row: 6},
  ]);
  const unique = mergeRecords(items, {...options, mode: 'unique', priority: 'c.xlsx'}).map(item => item.row.role);
  assert.deepEqual(unique, ['Специалисты', 'Стажёры']);
});

test('repeated labels in one file stay separate and match the other file by order', () => {
  const rows = filename => [
    {filename, row: {role: 'из них руководителей', dismissed: 0}},
    {filename, row: {role: 'из них сотрудников', dismissed: 0}},
    {filename, row: {role: 'из них руководителей', dismissed: 0}},
    {filename, row: {role: 'из них сотрудников', dismissed: 1, reasons: '5 причина'}},
  ];
  const merged = mergeRecords([...rows('a.xlsx'), ...rows('b.xlsx')], {
    mode: 'newest', priority: 'b.xlsx',
    key: item => item.role,
    label: (item, files) => ({...item, role: `${item.role} (${files.join(', ')})`}),
  }).map(item => item.row);
  assert.equal(merged.length, 4);
  assert.deepEqual(merged.map(item => item.dismissed), [0, 0, 0, 1]);
  assert.ok(merged.every(item => !item.role.includes('xlsx')));
});

test('older files that disagree stay separate when the chosen file has no such row', () => {
  const items = ['a.xlsx', 'c.xlsx'].map(filename => ({filename, row: row('Рабочие', filename === 'a.xlsx' ? 1 : 2)}));
  const merged = mergeRecords(items, {
    mode: 'newest', priority: 'b.xlsx',
    key: item => item.role, label: (item, files) => ({...item, role: `${item.role} (${files.join(', ')})`}),
  }).map(item => item.row.role);
  assert.deepEqual(merged, ['Рабочие (a.xlsx)', 'Рабочие (c.xlsx)']);
});

test('table charts are rebuilt from the surviving rows', () => {
  const reports = ['a.xlsx', 'b.xlsx'].map((filename, index) => ({
    filename,
    additional: {
      chart_definitions: [{title: 'По вузам', unit: 'чел.', labels: ['Численность']}],
      tables: [{
        title: 'Вузы', columns: ['Вуз', 'Год', 'Численность'],
        rows: [['МГУ', '2024', index === 0 ? 5 : 9], ['МГУ', '2025', 1]],
        links: [[{chart: 0, name: 'МГУ', values: [index === 0 ? 5 : 9]}], [{chart: 0, name: 'МГУ', values: [1]}]],
      }],
    },
  }));
  const tables = mergeTables(reports, {mode: 'newest', priority: 'b.xlsx'});
  assert.deepEqual(tables[0].rows, [['МГУ', '2024', 9], ['МГУ', '2025', 1]]);
  assert.deepEqual(rebuildCharts(reports[0].additional.chart_definitions, tables), [{
    title: 'По вузам', unit: 'чел.', labels: ['Численность'],
    groups: [{name: 'МГУ', values: [10]}],
  }]);
  const marked = mergeTables(reports, {mode: 'duplicates', priority: 'b.xlsx'});
  assert.deepEqual(marked[0].rows.map(row => row[0]), ['МГУ (a.xlsx)', 'МГУ (b.xlsx)', 'МГУ']);
});

test('file picker adds combined data and passes the chosen newer file', () => {
  class Element {
    constructor(id) {
      this.id = id;
      this.hidden = false;
      this.value = '0';
      this.dataset = {};
      this.children = [];
      this.listeners = {};
    }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    append(...nodes) { this.children.push(...nodes); }
    add(node) { this.append(node); }
    querySelector(selector) {
      const name = selector.match(/name="([^"]+)"/)[1];
      const checked = selector.includes(':checked');
      const walk = nodes => {
        for (const node of nodes) {
          if (node.name === name && (!checked || node.checked)) return node;
          const found = walk(node.children || []);
          if (found) return found;
        }
        return null;
      };
      return walk(this.children);
    }
  }
  const select = new Element('report-select');
  const controls = new Element('combine-controls');
  controls.hidden = true;
  const priority = new Element('combine-priority');
  controls.children.push(priority);
  const mode = new Element('newest');
  mode.name = 'combine-mode';
  mode.value = 'newest';
  mode.checked = true;
  controls.children.push(mode);
  const elements = {'report-select': select, 'combine-controls': controls, 'combine-priority': priority};
  const rendered = [];
  const context = {
    document: {
      getElementById: id => elements[id],
      createElement: () => new Element(),
      createTextNode: text => ({text}),
    },
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    URL,
    window: {location: {href: 'http://localhost/personnel'}, history: {replaceState() {}}},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/dashboard-ui.js'), 'utf8'), context);
  const reports = [
    {filename: 'old.xlsx', personnel: {records: [{role: 'Итого', total: true, headcount: 4, dismissed: 1, hired: 0, reasons: '', subcategory: false}]}},
    {filename: 'new.xlsx', personnel: {records: [{role: 'Итого', total: true, headcount: 9, dismissed: 2, hired: 1, reasons: '', subcategory: false}]}},
  ];
  context.DashboardUI.bindReportPicker(reports, report => rendered.push(report), (source, state) => ({state, names: source.map(report => report.filename)}));
  assert.equal(select.children.at(-1).text, 'Общие данные');
  assert.equal(rendered[0].filename, 'old.xlsx');
  select.value = 'combined';
  select.listeners.change();
  assert.equal(controls.hidden, false);
  assert.equal(rendered[1].state.mode, 'newest');
  assert.equal(rendered[1].state.priority, 'new.xlsx');
  mode.value = 'duplicates';
  mode.checked = true;
  controls.listeners.change();
  assert.equal(rendered[2].state.mode, 'duplicates');
  assert.equal(priority.hidden, true);
});
