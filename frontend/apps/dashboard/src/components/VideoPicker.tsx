/** Search the library and pick one video (analytics filters, per-video views). */
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';

import { useVideo, useVideos } from '../lib/videos';

interface Option {
  id: string;
  title: string;
}

export function VideoPicker({
  value,
  onChange,
  label = 'Video',
  size = 'small',
  className,
}: {
  value: string | undefined;
  onChange: (id: string | null) => void;
  label?: string;
  size?: 'small' | 'medium';
  className?: string;
}) {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  // Search as the user types, without a request per key press.
  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 250);
    return () => clearTimeout(t);
  }, [input]);
  const videos = useVideos({ q, sort: 'newest', limit: 20 });
  const selected = useVideo(value ?? null);
  const options: Option[] = (videos.data?.results ?? []).map((v) => ({ id: v.id, title: v.title }));
  const current: Option | null = value
    ? (options.find((o) => o.id === value) ?? {
        id: value,
        title: selected.data?.title ?? value,
      })
    : null;

  return (
    <Autocomplete
      className={className}
      size={size}
      options={options}
      value={current}
      loading={videos.isFetching}
      filterOptions={(x) => x}
      getOptionLabel={(o) => o.title}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onChange={(_e, next) => onChange(next?.id ?? null)}
      onInputChange={(_e, text, reason) => {
        if (reason === 'input' || reason === 'clear') setInput(text);
      }}
      noOptionsText={q ? 'No video matches' : 'No videos yet'}
      renderOption={(props, o) => {
        const { key, ...rest } = props as typeof props & { key: string };
        return (
          <li key={key} {...rest}>
            <span className="truncate">{o.title}</span>
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField {...params} label={label} placeholder="Search by title" />
      )}
    />
  );
}
