create table invoice_reminder_templates (
  id uuid primary key default gen_random_uuid(),
  firm_id text not null,
  version integer not null default 1,
  touch1_subject text not null,
  touch1_body text not null,
  touch2_subject text not null,
  touch2_body text not null,
  touch3_subject text not null,
  touch3_body text not null,
  approved_at timestamptz,
  approved_by_clio_user_id text,
  created_at timestamptz default now()
);

alter table invoice_reminder_templates enable row level security;

create policy "firm_isolation" on invoice_reminder_templates
  using (firm_id = current_setting('app.firm_id', true));
