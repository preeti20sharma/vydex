/** Security: the websites that may show this organization's videos. */
import Alert from '@mui/material/Alert';
import TextField from '@mui/material/TextField';
import { Button, Card, CardHeader, ErrorState, SkeletonText, useToast } from '@vaultstream/ui';
import { useState } from 'react';

import { FormAlert } from '../components/FormAlert';
import { PageHeader } from '../components/PageHeader';
import { can } from '../lib/permissions';
import { useMe } from '../lib/queries';
import { splitSites, useRegisteredSites, useSaveRegisteredSites } from '../lib/security';

function SitesForm({ saved, canChange }: { saved: string[]; canChange: boolean }) {
  const toast = useToast();
  const save = useSaveRegisteredSites();
  const [text, setText] = useState(saved.join('\n'));
  const sites = splitSites(text);
  const changed = sites.join('\n') !== saved.join('\n');

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(sites, {
          onSuccess: (now) => {
            setText(now.join('\n'));
            toast.success('Registered websites saved.');
          },
        });
      }}
    >
      {saved.length ? (
        <Alert severity="success">
          Your videos play only on the websites below. Everywhere else they are refused.
        </Alert>
      ) : (
        <Alert severity="warning">
          No website is registered, so your videos can play on any website that has the embed code.
        </Alert>
      )}
      <FormAlert messages={save.error ? [save.error.message] : []} />
      <TextField
        label="Websites"
        multiline
        minRows={4}
        disabled={!canChange}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'example.com\n*.example.org'}
        helperText="One per line. example.com also covers www.example.com. *.example.com covers its subdomains only."
        slotProps={{ htmlInput: { spellCheck: false } }}
      />
      {canChange ? (
        <div>
          <Button type="submit" loading={save.isPending} disabled={!changed}>
            Save websites
          </Button>
        </div>
      ) : (
        <p className="text-sm text-text-muted">Only owners and admins can change this list.</p>
      )}
    </form>
  );
}

export function SecurityPage() {
  const { data: me } = useMe();
  const sites = useRegisteredSites();
  return (
    <>
      <PageHeader title="Security" lede="Choose where your videos can play." />
      <Card>
        <CardHeader
          title="Registered websites"
          description="Covers every video and every link, including embed codes you have already shared. The preview in this dashboard always works."
        />
        {sites.isPending ? (
          <SkeletonText lines={4} />
        ) : sites.isError ? (
          <ErrorState onRetry={() => void sites.refetch()} />
        ) : (
          <SitesForm saved={sites.data} canChange={can(me, 'manage_security')} />
        )}
      </Card>
    </>
  );
}
