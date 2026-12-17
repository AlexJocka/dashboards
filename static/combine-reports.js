'use strict';

var CombineReports = (() => {
  function normalize(value) {
    return String(value ?? '').trim().toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ');
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function shell(reports) {
    const warnings = [];
    for (const report of reports) {
      for (const warning of report.warnings || []) {
        if (!warnings.includes(warning)) warnings.push(warning);
      }
    }
    return {
      filename: 'Общие данные.xlsx',
      combined: true,
      demo: reports.every(report => report.demo),
      warnings,
      code: reports[0].code,
      title: reports[0].title,
    };
  }

  function comparable(row) {
    if (Array.isArray(row)) return row;
    const copy = {...row};
    delete copy.sources;
    delete copy._sourcesByFile;
    return copy;
  }

  function mergeRecords(items, {mode, priority, key, label}) {
    const seenCount = new Map();
    const slots = new Map();
    const slotOrder = [];
    for (const item of items) {
      const base = key(comparable(item.row));
      const perFile = seenCount.get(item.filename) || new Map();
      seenCount.set(item.filename, perFile);
      const occurrence = perFile.get(base) || 0;
      perFile.set(base, occurrence + 1);
      const slot = `${base}\0${occurrence}`;
      if (!slots.has(slot)) {
        slots.set(slot, []);
        slotOrder.push(slot);
      }
      slots.get(slot).push(item);
    }

    const byKey = new Map();
    for (const slot of slotOrder) {
      const variants = [];
      const bySignature = new Map();
      for (const item of slots.get(slot)) {
        const signature = JSON.stringify(comparable(item.row));
        let entry = bySignature.get(signature);
        if (!entry) {
          entry = {row: comparable(item.row), links: item.links || [], filenames: [], sourcesByFile: new Map()};
          bySignature.set(signature, entry);
          variants.push(entry);
        }
        if (!entry.filenames.includes(item.filename)) entry.filenames.push(item.filename);
        if (!entry.sourcesByFile.has(item.filename)) {
          entry.sourcesByFile.set(item.filename, item.sources || []);
        }
      }
      byKey.set(slot, variants);
    }

    const present = (entry, filenames) => {
      const row = clone(entry.row);
      const links = (entry.links || []).map(link => ({
        chart: link.chart,
        name: filenames ? `${link.name} (${filenames.join(', ')})` : link.name,
        values: link.values.slice(),
      }));
      return {row: filenames ? label(row, filenames) : row, links, sourcesByFile: entry.sourcesByFile};
    };

    const merged = [];
    for (const variants of byKey.values()) {
      const filesInSlot = new Set(variants.flatMap(entry => entry.filenames));
      if (mode === 'duplicates' && filesInSlot.size < 2) continue;
      if (mode === 'unique' && filesInSlot.size !== 1) continue;
      if (variants.length === 1) {
        merged.push(present(variants[0]));
        continue;
      }
      if (mode === 'duplicates') {
        for (const entry of variants) {
          for (const filename of entry.filenames) {
            merged.push(present({
              row: entry.row,
              links: entry.links,
              sourcesByFile: new Map([[filename, entry.sourcesByFile.get(filename) || []]]),
            }, [filename]));
          }
        }
        continue;
      }
      let chosen = variants;
      if (mode === 'newest') {
        const preferred = variants.filter(entry => entry.filenames.includes(priority));
        if (preferred.length) chosen = preferred;
      }
      const mark = chosen.length > 1;
      for (const entry of chosen) merged.push(present(entry, mark ? entry.filenames : null));
    }
    return merged;
  }

  function numericColumns(rows) {
    const width = rows.reduce((count, row) => Math.max(count, row.length), 0);
    return Array.from({length: width}, (_, index) => {
      let sawNumber = false;
      for (const row of rows) {
        const value = row[index];
        if (typeof value === 'number') sawNumber = true;
        else if (value != null && String(value).trim() !== '') return false;
      }
      return sawNumber;
    });
  }

  function mergeTables(reports, state) {
    const grouped = new Map();
    for (const report of reports) {
      for (const table of report.additional?.tables || []) {
        if (!grouped.has(table.title)) {
          grouped.set(table.title, {columns: table.columns, items: []});
        }
        const bucket = grouped.get(table.title);
        table.rows.forEach((row, index) => {
          bucket.items.push({
            filename: report.filename, row, links: table.links?.[index] || [], sources: table.sources?.[index] || [],
          });
        });
      }
    }
    return [...grouped].map(([title, bucket]) => {
      const numeric = numericColumns(bucket.items.map(item => item.row));
      const merged = mergeRecords(bucket.items, {
        ...state,
        key: row => JSON.stringify(row.map((value, index) => numeric[index] ? null : normalize(value))),
        label(row, filenames) {
          const index = row.findIndex((value, column) => !numeric[column] && String(value ?? '').trim());
          if (index >= 0) row[index] = `${row[index]} (${filenames.join(', ')})`;
          return row;
        },
      });
      return {
        title,
        columns: bucket.columns,
        rows: merged.map(item => item.row),
        links: merged.map(item => item.links),
        sourcesByFile: merged.map(item => Object.fromEntries(item.sourcesByFile || [])),
      };
    });
  }

  function addNumbers(left, right) {
    if (left == null) return right ?? null;
    if (right == null) return left;
    return left + right;
  }

  function rebuildCharts(definitions, tables) {
    const groups = definitions.map(() => new Map());
    for (const table of tables) {
      for (const links of table.links || []) {
        for (const link of links) {
          if (!link.name || (link.values || []).every(value => value == null)) continue;
          const bucket = groups[link.chart];
          if (!bucket) continue;
          const previous = bucket.get(link.name);
          bucket.set(link.name, previous
            ? previous.map((value, index) => addNumbers(value, link.values[index]))
            : link.values.slice());
        }
      }
    }
    return definitions.flatMap((definition, index) => {
      const rows = [...groups[index]];
      if (!rows.length) return [];
      return [{
        title: definition.title,
        unit: definition.unit,
        labels: definition.labels,
        groups: rows.map(([name, values]) => ({name, values})),
      }];
    });
  }

  function dataRows(report) {
    const rows = [];
    const take = sources => {
      for (const source of sources || []) {
        if (source?.sheet && source.row) rows.push({sheet: source.sheet, row: source.row});
      }
    };
    for (const record of report?.personnel?.records || []) take(record.sources);
    for (const record of report?.youth?.records || []) take(record.sources);
    for (const record of report?.students?.records || []) take(record.sources);
    for (const table of report?.analytics?.tables || []) {
      for (const row of table.rows || []) take(row.sources);
    }
    for (const table of report?.additional?.tables || []) {
      for (const group of table.sources || []) take(group);
    }
    return rows;
  }

  function exportMeta(reports, state) {
    const template = state.mode === 'newest' ? state.priority : reports[0].filename;
    const source = reports.find(report => report.filename === template) || reports[0];
    const replace = state.mode === 'duplicates' || state.mode === 'unique';
    return {template, combineMode: state.mode, clearRows: replace ? dataRows(source) : []};
  }

  function combineAdditional(reports, state) {
    const tables = mergeTables(reports, state);
    const definitions = reports.find(report => report.additional?.chart_definitions)?.additional.chart_definitions || [];
    const note = reports.find(report => report.additional?.note)?.additional.note || '';
    return {
      ...shell(reports),
      ...exportMeta(reports, state),
      additional: {
        note,
        charts: rebuildCharts(definitions, tables),
        tables: tables.map(({title, columns, rows, sourcesByFile}) => ({title, columns, rows, sourcesByFile})),
      },
    };
  }

  function bindSources(merged) {
    return merged.map(item => ({...item.row, _sourcesByFile: Object.fromEntries(item.sourcesByFile || [])}));
  }

  function rowsToCopy(groups, template, mode = 'newest') {
    const copies = [];
    const seen = new Set();
    const replace = mode === 'duplicates' || mode === 'unique';
    for (const grouped of groups) {
      if (!grouped) continue;
      const names = Object.keys(grouped);
      let chosen;
      if (!replace) {
        if (grouped[template]) continue;
        chosen = names.slice(0, 1);
      } else if (names.length > 1) {
        chosen = [names.includes(template) ? template : names[0]];
      } else {
        chosen = names;
      }
      for (const filename of chosen) {
        for (const source of grouped[filename] || []) {
          const marker = `${filename}\0${source.sheet}\0${source.row}`;
          if (!filename || seen.has(marker)) continue;
          seen.add(marker);
          copies.push({filename, sheet: source.sheet, row: source.row});
        }
      }
    }
    return copies;
  }

  async function downloadWorkbook(template, copies, filename, {layout = 'append', clear = []} = {}) {
    const response = await fetch('/export.xlsx', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({template, rows: copies, layout, clear}),
    });
    if (!response.ok) return;
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    normalize, shell, mergeRecords, mergeTables, rebuildCharts, combineAdditional,
    exportMeta, bindSources, rowsToCopy, downloadWorkbook,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CombineReports;
