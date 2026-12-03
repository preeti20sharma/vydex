import { zodResolver } from '@hookform/resolvers/zod';
import TextField from '@mui/material/TextField';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, useToast } from '@vaultstream/ui';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';

import { FormAlert } from '../components/FormAlert';
import { api, ApiError, unwrap } from '../lib/api';
import { keys, queryClient } from '../lib/queries';

const schema = z.object({ name: z.string().trim().min(2, 'Use at least 2 characters.').max(120) });

export function CreateOrganizationForm({ onDone }: { onDone?: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const form = useForm<{ name: string }>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: { name: '' },
  });
  const create = useMutation({
    mutationFn: (name: string) => unwrap(api.POST('/api/app/organizations/', { body: { name } })),
    onSuccess: (me) => {
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.session[0] });
      queryClient.setQueryData(keys.me, me);
      toast.success(`${me.active?.organization.name} is ready.`);
      onDone?.();
      navigate('/');
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fields = error.fieldErrors();
        if (fields.name) form.setError('name', { message: fields.name });
      }
    },
  });
  const { errors, isValid } = form.formState;
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(({ name }) => create.mutate(name))}
      className="grid gap-4"
    >
      <FormAlert
        messages={
          create.error instanceof ApiError && !Object.keys(create.error.fieldErrors()).length
            ? [create.error.message]
            : []
        }
      />
      <TextField
        label="Organization name"
        autoFocus
        {...form.register('name')}
        error={!!errors.name}
        helperText={errors.name?.message ?? 'Usually your company, school or channel name.'}
      />
      <Button type="submit" disabled={!isValid} loading={create.isPending}>
        Create organization
      </Button>
    </form>
  );
}

export function CreateOrganizationDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create an organization"
      description="A separate workspace with its own videos, team and plan. You will be its owner."
      maxWidth="xs"
    >
      <CreateOrganizationForm onDone={onClose} />
    </Dialog>
  );
}
