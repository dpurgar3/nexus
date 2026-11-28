const fields = new Map([
  ['artikal', 'artikal'], ['artikl', 'artikal'], ['naziv', 'artikal'],
  ['količina', 'kolicina'], ['kolicina', 'kolicina'], ['kol.', 'kolicina'],
  ['cijena', 'cijena'],
]);

function parseDecimal(value) {
  const cleaned = value.trim().replace(/\s*(EUR|€)$/i, '');
  return /^\d+(?:[.,]\d+)?$/.test(cleaned) ? Number(cleaned.replace(',', '.')) : NaN;
}

export function readPdfTable(items) {
  const lines = [];
  const sorted = items.filter(item => item.str?.trim())
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  for (const item of sorted) {
    const y = item.transform[5];
    if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) lines.push({y, items: []});
    lines.at(-1).items.push(item);
  }

  const headers = lines.map(line => line.items.map(item => ({
    field: fields.get(item.str.trim().toLocaleLowerCase('hr')),
    x: item.transform[4],
  })).filter(column => column.field).sort((a, b) => a.x - b.x));
  const headerIndex = headers.findIndex(columns =>
    columns.length === 3 && new Set(columns.map(column => column.field)).size === 3);
  if (headerIndex < 0) return [];

  const columns = headers[headerIndex];
  const rows = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = {artikal: '', kolicina: '', cijena: ''};
    for (const item of line.items.sort((a, b) => a.transform[4] - b.transform[4])) {
      const column = columns.findLast(candidate => item.transform[4] >= candidate.x - 5);
      if (!column) return [];
      cells[column.field] = (cells[column.field] + ' ' + item.str).trim();
    }
    const kolicina = parseDecimal(cells.kolicina);
    const cijena = parseDecimal(cells.cijena);
    if (!cells.artikal || !Number.isFinite(kolicina) || !Number.isFinite(cijena)) return [];
    rows.push({artikal: cells.artikal, kolicina, cijena});
  }
  return rows;
}
