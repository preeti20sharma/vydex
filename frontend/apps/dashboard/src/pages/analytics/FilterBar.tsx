/** Date range, folder, video and userId filters for every Analytics tab. */
import FilterAltOffRounded from '@mui/icons-material/FilterAltOffRounded';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import { FolderSelect } from '../../components/FolderSelect';
import { VideoPicker } from '../../components/VideoPicker';
import { utcToday } from '../../lib/format';
import { PERIODS, periodOf, rangeForPeriod, useAnalyticsParams } from './params';

const PERIOD_LABEL: Record<string, string> = {
  '7': 'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
  '365': 'Last 12 months',
  custom: 'Custom range',
};

export function FilterBar({ showVideo = true }: { showVideo?: boolean }) {
  const { filters, update, clear, active } = useAnalyticsParams();
  const period = periodOf(filters);
  const [custom, setCustom] = useState(period === 'custom');
  const shownPeriod = custom ? 'custom' : period;
  const [userId, setUserId] = useState(filters.user_id ?? '');
  useEffect(() => setUserId(filters.user_id ?? ''), [filters.user_id]);
  const applyUser = () => {
    const value = userId.trim();
    if (value !== (filters.user_id ?? '')) update({ user_id: value || null });
  };
  const today = utcToday();

  return (
    <div
      role="group"
      aria-label="Filters"
      className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-start"
    >
      <TextField
        select
        size="small"
        label="Period"
        className="lg:w-44"
        value={shownPeriod}
        onChange={(e) => {
          const value = e.target.value;
          if (value === 'custom') {
            setCustom(true);
            const range = filters.start ? filters : rangeForPeriod(30);
            update({ start: range.start, end: range.end ?? today });
            return;
          }
          setCustom(false);
          // 30 days is the API's default: keep the address short.
          if (value === '30') update({ start: null, end: null });
          else update(rangeForPeriod(Number(value)));
        }}
      >
        {[...PERIODS.map(String), 'custom'].map((p) => (
          <MenuItem key={p} value={p}>
            {PERIOD_LABEL[p]}
          </MenuItem>
        ))}
      </TextField>
      {shownPeriod === 'custom' ? (
        <>
          <TextField
            type="date"
            size="small"
            label="From"
            className="lg:w-40"
            value={filters.start ?? ''}
            onChange={(e) => update({ start: e.target.value || null })}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: filters.end ?? today } }}
          />
          <TextField
            type="date"
            size="small"
            label="To"
            className="lg:w-40"
            value={filters.end ?? ''}
            onChange={(e) => update({ end: e.target.value || null })}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: filters.start, max: today },
            }}
            helperText="Days are UTC"
          />
        </>
      ) : null}
      <FolderSelect
        className="lg:w-48"
        value={filters.folder}
        allLabel="All folders"
        onChange={(id) => update({ folder: id ? String(id) : null })}
      />
      {showVideo ? (
        <VideoPicker
          className="lg:w-64"
          value={filters.video}
          onChange={(id) => update({ video: id })}
        />
      ) : null}
      <TextField
        size="small"
        label="User ID"
        className="lg:w-48"
        placeholder="The OTP’s userId"
        value={userId}
        onChange={(e) => setUserId(e.target.value.slice(0, 128))}
        onBlur={applyUser}
        onKeyDown={(e) => {
          if (e.key === 'Enter') applyUser();
        }}
      />
      {active || filters.start || filters.end ? (
        <Button
          variant="ghost"
          size="sm"
          startIcon={<FilterAltOffRounded />}
          onClick={() => {
            setCustom(false);
            setUserId('');
            clear();
          }}
        >
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}
