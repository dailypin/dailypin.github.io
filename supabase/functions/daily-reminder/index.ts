// Sends the evening "take your shot" reminder to everyone with reminders on who hasn't played today.
// Called once a day by pg_cron (see the reminders migration). Keys live in Supabase Vault.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: keys, error: kerr } = await sb.rpc("reminder_keys");
  if (kerr || !keys) return new Response("keys missing", { status: 500 });
  if (!keys.cron || req.headers.get("x-cron-secret") !== keys.cron) return new Response("forbidden", { status: 403 });

  webpush.setVapidDetails("https://dailypin.uk", keys.pub, keys.priv);
  const day = new Date().toISOString().slice(0, 10);
  const [{ data: subs }, { data: played }] = await Promise.all([
    sb.from("push_subs").select("endpoint,p256dh,auth,user_id"),
    sb.from("scores").select("user_id").eq("day", day).not("distance", "is", null),
  ]);
  const done = new Set((played ?? []).map((r) => r.user_id));
  const payload = JSON.stringify({
    title: "Your shot's waiting ⛳",
    body: "You've got until midnight to take your one shot at today's pin.",
    url: "./",
  });

  let sent = 0, gone = 0, failed = 0;
  const todo = (subs ?? []).filter((s) => !done.has(s.user_id));
  for (let i = 0; i < todo.length; i += 20) {
    await Promise.all(todo.slice(i, i + 20).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 4 * 3600, urgency: "normal" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { gone++; await sb.from("push_subs").delete().eq("endpoint", s.endpoint); }
        else failed++;
      }
    }));
  }
  return Response.json({ day, sent, removed: gone, failed, skipped_played: (subs?.length ?? 0) - todo.length });
});
