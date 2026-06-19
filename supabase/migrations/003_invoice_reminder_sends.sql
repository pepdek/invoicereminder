create table invoice_reminder_sends (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid references invoice_reminder_sequences(id),
  firm_id text not null,
  touch_number integer not null,
  idempotency_key text unique not null,  -- firm_id + ':' + clio_invoice_id + ':' + touch_number
  sent_at timestamptz,
  resend_message_id text,
  recipient_email text,
  status text default 'pending',         -- sent | delivered | bounced | failed
  error_message text,
  created_at timestamptz default now()
);

alter table invoice_reminder_sends enable row level security;

create policy "firm_isolation" on invoice_reminder_sends
  using (firm_id = current_setting('app.firm_id', true));
