import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface SetupPayload {
  firm_id: string;
  threshold_days: number;
  sequence_depth: number;
  touch3_escalation: boolean;
  minimum_invoice_amount: number;
  sender_display_name: string;
  sender_email: string;
  firm_phone: string;
  cc_email: string;
  template_approved: boolean;
}

const BLOCKED_DOMAINS = ['lawstack.co', 'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com'];

function validatePayload(p: SetupPayload): string | null {
  if (!p.firm_id)                                    return 'firm_id required';
  if (!p.sender_display_name?.trim())                return 'sender_display_name required';
  if (!p.sender_email)                               return 'sender_email required';
  if (!p.template_approved)                          return 'template_approved must be true';
  if (![15, 30, 45, 60].includes(p.threshold_days)) return 'invalid threshold_days';
  if (![1, 2, 3].includes(p.sequence_depth))        return 'invalid sequence_depth';
  if (p.minimum_invoice_amount < 0)                  return 'minimum_invoice_amount must be >= 0';

  const domain = (p.sender_email.split('@')[1] ?? '').toLowerCase();
  if (BLOCKED_DOMAINS.some((d) => domain === d))    return 'sender_email must be a firm address';

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const payload = await req.json() as SetupPayload;
    const validationError = validatePayload(payload);
    if (validationError) {
      return new Response(
        JSON.stringify({ error: validationError }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Verify account exists and has active subscription
    const { data: account, error: fetchErr } = await supabase
      .from('invoice_reminder_accounts')
      .select('clio_user_id, subscription_status')
      .eq('firm_id', payload.firm_id)
      .maybeSingle();

    if (fetchErr || !account) {
      return new Response(
        JSON.stringify({ error: 'account not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if ((account as { subscription_status: string }).subscription_status !== 'active') {
      return new Response(
        JSON.stringify({ error: 'subscription not active' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const clioUserId = (account as { clio_user_id: string }).clio_user_id;
    const now = new Date().toISOString();

    // Save settings and mark onboarding complete
    const { error: updateErr } = await supabase
      .from('invoice_reminder_accounts')
      .update({
        threshold_days:          payload.threshold_days,
        sequence_depth:          payload.sequence_depth,
        touch3_escalation:       payload.touch3_escalation,
        minimum_invoice_amount:  payload.minimum_invoice_amount,
        sender_display_name:     payload.sender_display_name.trim(),
        sender_email:            payload.sender_email.trim().toLowerCase(),
        firm_phone:              payload.firm_phone?.trim() ?? null,
        cc_email:                payload.cc_email?.trim().toLowerCase() || null,
        template_approved_at:    now,
        template_version:        1,
        onboarding_complete:     true,
      })
      .eq('firm_id', payload.firm_id);

    if (updateErr) {
      console.error('save-setup update failed:', updateErr);
      return new Response(
        JSON.stringify({ error: 'failed to save settings' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Store default templates
    const { error: tmplErr } = await supabase
      .from('invoice_reminder_templates')
      .upsert({
        firm_id:                 payload.firm_id,
        version:                 1,
        touch1_subject:          'Invoice #{invoice_number} — {matter_name} — Payment Due',
        touch1_body:             `{client_first_name},\n\nI'm following up on Invoice #{invoice_number} for {matter_name}, which was due on {due_date}.\n\nInvoice amount: {invoice_amount}\n\nIf you've already sent payment, please disregard this message.\n\nTo make a payment or discuss your balance, please reply to this email or contact our office at {firm_phone}.\n\nThank you,\n{attorney_display_name}\n{firm_name}`,
        touch2_subject:          'Follow-up: Invoice #{invoice_number} — {matter_name}',
        touch2_body:             `{client_first_name},\n\nI wanted to follow up on my previous message regarding Invoice #{invoice_number} for {matter_name}, which remains outstanding.\n\nBalance due: {invoice_amount}\n\nPlease reply or contact our office if you have any questions.\n\nThank you,\n{attorney_display_name}\n{firm_name}`,
        touch3_subject:          'Final notice: Invoice #{invoice_number} — {matter_name}',
        touch3_body:             payload.touch3_escalation
          ? `{client_first_name},\n\nThis is a final notice regarding Invoice #{invoice_number} for {matter_name}.\n\nBalance due: {invoice_amount}\nOriginal due date: {due_date}\n\nPlease be advised that failure to remit payment may require us to pursue further remedies.\n\nPlease contact our office at your earliest convenience to arrange payment.\n\n{attorney_display_name}\n{firm_name}`
          : `{client_first_name},\n\nThis is a final notice regarding Invoice #{invoice_number} for {matter_name}.\n\nBalance due: {invoice_amount}\nOriginal due date: {due_date}\n\nPlease contact our office at your earliest convenience to arrange payment.\n\n{attorney_display_name}\n{firm_name}`,
        approved_at:             now,
        approved_by_clio_user_id: clioUserId,
      }, { onConflict: 'firm_id,version' });

    if (tmplErr) {
      console.error('template upsert failed (non-fatal):', tmplErr);
    }

    console.log(`setup complete: firm=${payload.firm_id}`);

    return new Response(
      JSON.stringify({ ok: true }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('save-setup unexpected error:', err);
    return new Response(
      JSON.stringify({ error: 'unexpected error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
