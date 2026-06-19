import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CLIO_TOKEN_URL = 'https://app.clio.com/oauth/token';
const CLIO_API_BASE  = 'https://app.clio.com/api/v4';
const APP_URL        = 'https://invoicereminder.lawstack.co';
const REDIRECT_URI   = 'https://kaitfbrbvsmggfxgeiub.supabase.co/functions/v1/clio-oauth-callback';

Deno.serve(async (req: Request) => {
  const url   = new URL(req.url);
  const code  = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  const state = url.searchParams.get('state');

  if (error || !code) {
    console.error('Clio OAuth error:', error ?? 'no code');
    return Response.redirect(`${APP_URL}/connect?error=auth_failed`, 302);
  }

  // Decode state: { app: 'invoice_reminder', stripe_session_id: string }
  let stripeSessionId = '';
  if (state) {
    try {
      const decoded = JSON.parse(atob(state)) as { app?: string; stripe_session_id?: string };
      // Only handle invoice_reminder state
      if (decoded.app !== 'invoice_reminder') {
        console.error('State app mismatch:', decoded.app);
        return Response.redirect(`${APP_URL}/?error=state_mismatch`, 302);
      }
      stripeSessionId = decoded.stripe_session_id ?? '';
    } catch {
      console.warn('Failed to decode state param:', state);
    }
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  try {
    // 1. Exchange auth code for tokens
    const tokenRes = await fetch(CLIO_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id:     Deno.env.get('INVOICE_REMINDER_CLIO_CLIENT_ID')!,
        client_secret: Deno.env.get('INVOICE_REMINDER_CLIO_CLIENT_SECRET')!,
        grant_type:    'authorization_code',
        code,
        redirect_uri:  REDIRECT_URI,
      }),
    });

    if (!tokenRes.ok) {
      console.error('Token exchange failed:', await tokenRes.text());
      return Response.redirect(`${APP_URL}/connect?error=token_failed`, 302);
    }

    const tokens = await tokenRes.json() as {
      access_token: string;
      refresh_token: string;
      expires_in: number;
    };
    const { access_token, refresh_token, expires_in } = tokens;
    const tokenExpiresAt = new Date(Date.now() + (expires_in ?? 3600) * 1000).toISOString();

    // 2. Get Clio user info
    const whoRes = await fetch(`${CLIO_API_BASE}/users/who_am_i.json?fields=id,email,name`, {
      headers: { 'Authorization': `Bearer ${access_token}` },
    });

    if (!whoRes.ok) {
      console.error('who_am_i failed:', await whoRes.text());
      return Response.redirect(`${APP_URL}/connect?error=clio_api_failed`, 302);
    }

    const { data: clioUser } = await whoRes.json() as { data: { id: number; email: string; name: string } };
    const clioUserId    = String(clioUser.id);
    const attorneyEmail = clioUser.email;
    const attorneyName  = clioUser.name;

    // 3. Get firm/account info
    let clioFirmId   = clioUserId;
    let clioFirmName = clioUser.name;

    const accountsRes = await fetch(`${CLIO_API_BASE}/accounts.json?fields=id,name`, {
      headers: { 'Authorization': `Bearer ${access_token}` },
    });

    if (accountsRes.ok) {
      const accounts = await accountsRes.json() as { data?: { id: number; name: string }[] };
      if (accounts.data && accounts.data.length > 0) {
        clioFirmId   = String(accounts.data[0].id);
        clioFirmName = accounts.data[0].name;
      }
    }

    // 4. Look up Stripe subscription to confirm payment status
    let stripeCustomerId  = '';
    let stripeSubId       = '';
    let subscriptionStatus = 'pending';

    if (stripeSessionId) {
      const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
      if (stripeKey) {
        const sessionRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${stripeSessionId}`,
          { headers: { 'Authorization': `Bearer ${stripeKey}` } }
        );
        if (sessionRes.ok) {
          const session = await sessionRes.json() as {
            customer?: string;
            subscription?: string;
            status?: string;
          };
          stripeCustomerId  = session.customer ?? '';
          stripeSubId       = session.subscription ?? '';
          subscriptionStatus = session.status === 'complete' ? 'active' : 'pending';
        }
      }
    }

    // 5. Upsert invoice_reminder_accounts
    const { error: upsertErr } = await supabase
      .from('invoice_reminder_accounts')
      .upsert({
        firm_id:               clioFirmId,
        clio_user_id:          clioUserId,
        clio_access_token:     access_token,
        clio_refresh_token:    refresh_token,
        clio_token_expires_at: tokenExpiresAt,
        firm_name:             clioFirmName,
        sender_display_name:   attorneyName,
        stripe_customer_id:    stripeCustomerId || null,
        stripe_subscription_id: stripeSubId || null,
        subscription_status:   subscriptionStatus,
      }, { onConflict: 'firm_id' });

    if (upsertErr) {
      console.error('invoice_reminder_accounts upsert failed:', upsertErr);
      return Response.redirect(`${APP_URL}/connect?error=db_failed`, 302);
    }

    console.log(`OAuth complete: firm=${clioFirmId} (${clioFirmName}) email=${attorneyEmail} stripe=${stripeSessionId}`);
    return Response.redirect(`${APP_URL}/setup?firm_id=${encodeURIComponent(clioFirmId)}`, 302);

  } catch (err) {
    console.error('OAuth callback error:', err);
    return Response.redirect(`${APP_URL}/connect?error=unexpected`, 302);
  }
});
