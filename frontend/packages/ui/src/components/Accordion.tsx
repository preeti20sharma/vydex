'use client';

import AddRounded from '@mui/icons-material/AddRounded';
import MuiAccordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import { useState, type ReactNode } from 'react';

export interface AccordionItem {
  id: string;
  title: ReactNode;
  content: ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  /** Allow several panels open at once (FAQ hub) or only one (default). */
  multiple?: boolean;
  defaultOpen?: string[];
}

/** FAQ-style accordion with a plus icon that turns into a cross when open. */
export function Accordion({ items, multiple = false, defaultOpen = [] }: AccordionProps) {
  const [open, setOpen] = useState<string[]>(defaultOpen);

  const toggle = (id: string) => (_: unknown, expanded: boolean) => {
    setOpen((prev) => {
      if (expanded) return multiple ? [...prev, id] : [id];
      return prev.filter((x) => x !== id);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => (
        <MuiAccordion key={item.id} expanded={open.includes(item.id)} onChange={toggle(item.id)}>
          <AccordionSummary
            id={`${item.id}-header`}
            aria-controls={`${item.id}-content`}
            expandIcon={<AddRounded className="text-primary" />}
            sx={{
              px: 3,
              py: 1,
              '& .MuiAccordionSummary-expandIconWrapper.Mui-expanded': {
                transform: 'rotate(45deg)',
              },
            }}
          >
            <span className="font-heading text-base font-semibold text-text">{item.title}</span>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 3, pb: 3, pt: 0 }}>
            <div className="text-text-muted">{item.content}</div>
          </AccordionDetails>
        </MuiAccordion>
      ))}
    </div>
  );
}
