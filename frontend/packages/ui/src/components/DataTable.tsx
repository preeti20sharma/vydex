'use client';

import Skeleton from '@mui/material/Skeleton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { ReactNode } from 'react';

import { EmptyState, ErrorState, type EmptyStateProps } from './States';

export interface Column<Row> {
  key: string;
  header: ReactNode;
  render: (row: Row) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
}

export interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[] | undefined;
  getRowId: (row: Row) => string;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  empty?: EmptyStateProps;
  onRowClick?: (row: Row) => void;
  /** Accessible table name. */
  caption: string;
  stickyHeader?: boolean;
  maxHeight?: number;
}

/**
 * Simple table with the four list states built in: loading (skeleton rows), error (retry),
 * empty, and populated. Large, sortable lists use MUI X Data Grid instead.
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  loading,
  error,
  onRetry,
  empty = { title: 'Nothing here yet' },
  onRowClick,
  caption,
  stickyHeader = true,
  maxHeight,
}: DataTableProps<Row>) {
  if (error) return <ErrorState onRetry={onRetry} />;
  if (!loading && rows && rows.length === 0) return <EmptyState {...empty} />;

  return (
    <TableContainer sx={maxHeight ? { maxHeight } : undefined}>
      <Table
        stickyHeader={stickyHeader}
        size="small"
        aria-label={caption}
        aria-busy={loading || undefined}
      >
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.key} align={c.align} sx={{ width: c.width }}>
                {c.header}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {loading || !rows
            ? Array.from({ length: 5 }, (_, i) => (
                <TableRow key={`sk-${i}`}>
                  {columns.map((c) => (
                    <TableCell key={c.key}>
                      <Skeleton variant="text" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            : rows.map((row) => (
                <TableRow
                  key={getRowId(row)}
                  hover={Boolean(onRowClick)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  sx={onRowClick ? { cursor: 'pointer' } : undefined}
                >
                  {columns.map((c) => (
                    <TableCell key={c.key} align={c.align}>
                      {c.render(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
