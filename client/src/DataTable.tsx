import { useState } from 'react';
import type { ReactNode } from 'react';
import { Empty } from './ui.tsx';

export interface Column<T> {
  label: string;
  /** Plain value used for searching, filtering, sorting and CSV. */
  value: (row: T) => string | number;
  render?: (row: T) => ReactNode;
  /** 'select' offers the distinct values; 'date' offers a from-to range on YYYY-MM-DD values. */
  filter?: 'select' | 'date';
  /** Filter only; not shown as a column. */
  hidden?: boolean;
}

const PAGE = 15;

export function DataTable<T extends { id: number }>({ rows, columns, initial = {}, onRowClick, actions, exportName, empty = 'No records found.', rowClass }: {
  rows?: T[]; columns: Column<T>[]; initial?: Record<string, string>; onRowClick?: (row: T) => void;
  actions?: (row: T) => ReactNode; exportName?: string; empty?: string; rowClass?: (row: T) => string;
}) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>(initial);
  const [sort, setSort] = useState<{ label: string; down: boolean }>();
  const [page, setPage] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const set = (key: string, value: string) => { setFilters((f) => ({ ...f, [key]: value })); setPage(0); };
  const visible = columns.filter((c) => !c.hidden);
  const active = !!search || Object.values(filters).some(Boolean);

  const matched = (rows ?? []).filter((row) =>
    columns.map((c) => c.value(row)).join(' ').toLowerCase().includes(search.toLowerCase()) &&
    columns.every((c) => {
      const value = String(c.value(row));
      if (c.filter === 'select') return !filters[c.label] || value === filters[c.label];
      if (c.filter === 'date') {
        const day = value.slice(0, 10), from = filters[`${c.label}:from`], to = filters[`${c.label}:to`];
        return (!from || day >= from) && (!to || (!!day && day <= to));
      }
      return true;
    }));
  const sorter = sort && columns.find((c) => c.label === sort.label);
  if (sorter) matched.sort((a, b) => {
    const x = sorter.value(a), y = sorter.value(b);
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return sort!.down ? -order : order;
  });
  const pages = Math.max(1, Math.ceil(matched.length / PAGE));
  const current = Math.min(page, pages - 1);

  function download() {
    const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r](?!$)/, "'$&").replaceAll('"', '""')}"`;
    const csv = [visible.map((c) => cell(c.label)), ...matched.map((r) => visible.map((c) => cell(c.value(r))))].map((l) => l.join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    link.download = `${exportName}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="card">
      <div className={`filter-bar ${showFilters ? '' : 'closed'}`}>
        <label className="search"><span>Search</span><input type="search" value={search} placeholder="Type to search"
          onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></label>
        {columns.filter((c) => c.filter).map((c) => c.filter === 'select' ? (
          <label key={c.label}><span>{c.label}</span>
            <select value={filters[c.label] ?? ''} onChange={(e) => set(c.label, e.target.value)}>
              <option value="">All</option>
              {[...new Set([...(rows ?? []).map((r) => String(c.value(r))), ...(filters[c.label] ? [filters[c.label]] : [])])]
                .filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
        ) : (['from', 'to'] as const).map((end) => (
          <label key={c.label + end}><span>{c.label} {end}</span>
            <input type="date" value={filters[`${c.label}:${end}`] ?? ''} onChange={(e) => set(`${c.label}:${end}`, e.target.value)} />
          </label>
        )))}
      </div>
      <div className="table-tools">
        <span className="muted">{matched.length} of {rows?.length ?? 0} records</span>
        <button className="filter-toggle" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          {showFilters ? 'Hide filters' : 'More filters'}
        </button>
        {active && <button onClick={() => { setSearch(''); setFilters({}); setPage(0); }}>Clear filters</button>}
        {exportName && <button onClick={download} disabled={!matched.length}>Export CSV</button>}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {visible.map((c) => (
                <th key={c.label} aria-sort={sort?.label === c.label ? (sort.down ? 'descending' : 'ascending') : undefined}>
                  <button className="sort" onClick={() => setSort({ label: c.label, down: sort?.label === c.label && !sort.down })}>
                    {c.label} {sort?.label === c.label ? (sort.down ? '▼' : '▲') : ''}
                  </button>
                </th>
              ))}
              {actions && <th />}
            </tr>
          </thead>
          <tbody>
            {matched.slice(current * PAGE, (current + 1) * PAGE).map((row) => (
              <tr key={row.id} className={rowClass?.(row)} onClick={onRowClick && (() => onRowClick(row))}>
                {visible.map((c) => <td key={c.label}>{c.render ? c.render(row) : c.value(row)}</td>)}
                {actions && <td className="actions">{actions(row)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows && !matched.length && <Empty>{empty}</Empty>}
      {pages > 1 && (
        <div className="pager">
          <button disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
          <span>Page {current + 1} of {pages}</span>
          <button disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
