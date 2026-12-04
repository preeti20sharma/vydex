/**
 * The shared DataTable (with its loading, error and empty states) plus click-to-sort headers.
 * Columns that can be sorted give a `sortValue`; sorting happens on the rows already loaded.
 */
import TableSortLabel from '@mui/material/TableSortLabel';
import { DataTable, type Column, type DataTableProps } from '@vaultstream/ui';
import { useMemo, useState } from 'react';

export interface SortColumn<Row> extends Column<Row> {
  sortValue?: (row: Row) => number | string;
}

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

export interface SortableTableProps<Row> extends Omit<DataTableProps<Row>, 'columns'> {
  columns: SortColumn<Row>[];
  defaultSort?: SortState;
}

export function SortableTable<Row>({
  columns,
  rows,
  defaultSort,
  ...rest
}: SortableTableProps<Row>) {
  const [sort, setSort] = useState<SortState | null>(defaultSort ?? null);

  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key);
    if (!rows || !sort || !column?.sortValue) return rows;
    const value = column.sortValue;
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const order =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true });
      return order * factor;
    });
  }, [rows, columns, sort]);

  const shown: Column<Row>[] = columns.map((c) => {
    if (!c.sortValue) return c;
    const active = sort?.key === c.key;
    const dir = active ? sort.dir : 'desc';
    return {
      ...c,
      header: (
        <TableSortLabel
          active={active}
          direction={dir}
          onClick={() =>
            setSort({
              key: c.key,
              // Numbers start high-to-low, names A-Z; a second click flips.
              dir: active
                ? sort.dir === 'asc'
                  ? 'desc'
                  : 'asc'
                : c.align === 'right'
                  ? 'desc'
                  : 'asc',
            })
          }
        >
          {c.header}
          {active ? (
            <span className="sr-only">
              {sort.dir === 'asc' ? ', sorted ascending' : ', sorted descending'}
            </span>
          ) : null}
        </TableSortLabel>
      ),
    };
  });

  return <DataTable columns={shown} rows={sorted} {...rest} />;
}
