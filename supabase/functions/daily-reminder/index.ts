// Sends the evening "take your shot" reminder to everyone with reminders on who hasn't played today.
// Called once a day by pg_cron (see the reminders migration). Keys live in Supabase Vault.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// same pin as the game: index.html course()
const rngFrom = (str: string) => {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
};
// hand-picked days with their own pin, in metres: keep in step with HOLE_EDITS, URBAN_DAYS and REAL_DAYS in index.html
const PINS: Record<string, number> = { "2026-12-20": 150, "2026-12-22": 146, "2026-12-23": 156,
  // moon golf days: twice the usual distance
  "2027-01-17": 256, "2027-01-23": 358, "2027-02-13": 270, "2027-03-18": 320, "2027-03-27": 182, "2027-04-01": 278, "2027-04-29": 200, "2027-05-02": 258, "2027-05-13": 260, "2027-06-19": 192, "2027-06-22": 268, "2027-06-26": 350, "2027-07-07": 384, "2027-07-26": 298, "2027-08-20": 408, "2027-10-22": 386, "2027-11-03": 238, "2027-11-22": 232, "2027-12-30": 258, "2027-12-31": 190 };
const pinFor = (day: string) => PINS[day] ?? Math.round(55 + rngFrom("pin-" + day)() * 165);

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
  const yd = Math.round(pinFor(day) * 1.0936);
  const payload = JSON.stringify({
    title: "Your shot's waiting ⛳",
    body: `Today's pin is ${yd} yards. You've got until midnight to take your one shot.`,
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
