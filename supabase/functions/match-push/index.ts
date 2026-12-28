// Sends one player a 1v1 notification: a challenge, "your shot", or a result.
// Called by the database (public.match_push in the matches migration), with the same Vault keys and secret as daily-reminder.
// Deploy without JWT checks, as the database sends the secret instead: supabase functions deploy match-push --no-verify-jwt
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: keys, error: kerr } = await sb.rpc("reminder_keys");
  if (kerr || !keys) return new Response("keys missing", { status: 500 });
  if (!keys.cron || req.headers.get("x-cron-secret") !== keys.cron) return new Response("forbidden", { status: 403 });

  const { user_id, match_id, title, body } = await req.json().catch(() => ({}));
  if (!user_id || !match_id || !title) return new Response("bad request", { status: 400 });
  webpush.setVapidDetails("https://dailypin.uk", keys.pub, keys.priv);
  const { data: subs } = await sb.from("push_subs").select("endpoint,p256dh,auth").eq("user_id", user_id);
  // one notification per match: a newer one replaces the last
  const payload = JSON.stringify({ title, body, url: `./?match=${match_id}`, tag: `match-${match_id}` });

  let sent = 0, gone = 0, failed = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 24 * 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { gone++; await sb.from("push_subs").delete().eq("endpoint", s.endpoint); }
      else failed++;
    }
  }));
  return Response.json({ sent, removed: gone, failed });
});
