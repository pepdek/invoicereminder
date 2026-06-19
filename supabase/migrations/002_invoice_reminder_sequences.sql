create table invoice_reminder_sequences (
  id uuid primary key default gen_random_uuid(),
  firm_id text not null,
  clio_invoice_id text not null,
  clio_matter_id text,
  client_display_name text,
  invoice_amount integer,         -- cents
  invoice_due_date date,
  status text default 'active',   -- active | paused | completed | stopped
  touch_count integer default 0,
  last_touch_at timestamptz,
  next_touch_at timestamptz,
  stopped_reason text,            -- paid | voided | matter_closed | attorney_paused | sequence_complete
  created_at timestamptz default now(),
  unique(firm_id, clio_invoice_id)
);

alter table invoice_reminder_sequences enable row level security;

create policy "firm_isolation" on invoice_reminder_sequences
  using (firm_id = current_setting('app.firm_id', true));
