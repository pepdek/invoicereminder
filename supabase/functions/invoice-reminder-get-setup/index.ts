import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const url    = new URL(req.url);
  const firmId = url.searchParams.get('firm_id');

  if (!firmId) {
    return new Response(
      JSON.stringify({ error: 'firm_id required' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data, error } = await supabase
    .from('invoice_reminder_accounts')
    .select([
      'firm_id', 'firm_name', 'firm_phone',
      'sender_display_name', 'sender_email', 'cc_email',
      'threshold_days', 'sequence_depth', 'touch3_escalation',
      'minimum_invoice_amount', 'subscription_status', 'clio_access_token',
    ].join(','))
    .eq('firm_id', firmId)
    .maybeSingle();

  if (error || !data) {
    console.error('get-setup fetch failed:', error);
    return new Response(
      JSON.stringify({ error: 'account not found' }),
      { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const account = data as {
    subscription_status: string;
    clio_access_token: string | null;
    [key: string]: unknown;
  };

  // Guard: must have active subscription and Clio token
  if (account.subscription_status !== 'active' || !account.clio_access_token) {
    return new Response(
      JSON.stringify({ error: 'account not ready' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // Strip sensitive fields before returning
  const { clio_access_token: _token, subscription_status: _status, ...safe } = account;

  return new Response(
    JSON.stringify(safe),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
});
