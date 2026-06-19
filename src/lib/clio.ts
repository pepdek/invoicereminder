const CLIO_AUTH_BASE = 'https://app.clio.com/oauth/authorize';

// Redirect URI must point to the Supabase edge function — not the app subdomain.
// Register this exact URI in the Clio app settings.
const CLIO_REDIRECT_URI =
  'https://kaitfbrbvsmggfxgeiub.supabase.co/functions/v1/clio-oauth-callback';

export function buildClioAuthUrl(stripeSessionId: string): string {
  const clientId = import.meta.env.VITE_INVOICE_REMINDER_CLIO_CLIENT_ID;

  const state = btoa(
    JSON.stringify({ app: 'invoice_reminder', stripe_session_id: stripeSessionId })
  );

  const params = new URLSearchParams({
    client_id:     clientId,
    redirect_uri:  CLIO_REDIRECT_URI,
    scope:         'invoices contacts matters',
    response_type: 'code',
    state,
  });

  return `${CLIO_AUTH_BASE}?${params.toString()}`;
}
