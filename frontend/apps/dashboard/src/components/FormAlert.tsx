import Alert, { type AlertProps } from '@mui/material/Alert';

/** Messages that belong to no single field (wrong password, locked out, network). */
export function FormAlert({
  messages,
  severity = 'error',
}: {
  messages: string[];
  severity?: AlertProps['severity'];
}) {
  if (!messages.length) return null;
  return (
    <Alert severity={severity} role={severity === 'error' ? 'alert' : 'status'} className="mb-4">
      {messages.length === 1 ? (
        messages[0]
      ) : (
        <ul className="list-disc pl-4">
          {messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
