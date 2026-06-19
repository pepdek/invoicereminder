create table invoice_reminder_action_tokens (
  id uuid primary key default gen_random_uuid(),
  firm_id text not null,
  sequence_id uuid references invoice_reminder_sequences(id),
  action text not null,           -- pause | resume | view
  token text unique not null default encode(gen_random_bytes(32), 'hex'),
  used_at timestamptz,
  expires_at timestamptz default now() + interval '14 days',
  created_at timestamptz default now()
);

alter table invoice_reminder_action_tokens enable row level security;

create policy "firm_isolation" on invoice_reminder_action_tokens
  using (firm_id = current_setting('app.firm_id', true));
