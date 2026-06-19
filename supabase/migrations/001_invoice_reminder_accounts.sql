create table invoice_reminder_accounts (
  id uuid primary key default gen_random_uuid(),
  firm_id text unique not null,
  clio_user_id text not null,
  clio_access_token text,
  clio_refresh_token text,
  clio_token_expires_at timestamptz,
  firm_name text,
  firm_phone text,
  stripe_customer_id text,
  stripe_subscription_id text,
  subscription_status text default 'pending',
  threshold_days integer default 30,
  sequence_depth integer default 3,
  touch3_escalation boolean default false,
  sender_display_name text,
  sender_email text,
  cc_email text,
  minimum_invoice_amount integer default 0,
  template_approved_at timestamptz,
  template_version integer default 1,
  onboarding_complete boolean default false,
  created_at timestamptz default now()
);

alter table invoice_reminder_accounts enable row level security;

create policy "firm_isolation" on invoice_reminder_accounts
  using (firm_id = current_setting('app.firm_id', true));
