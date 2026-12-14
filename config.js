// Supabase project for the daily pin leaderboard.
// The anon key is meant to be public: the database rules decide what anyone can do.
window.DAILY_CONFIG = {
  url: "https://idmenfeehvygqzdbmwxc.supabase.co",
  anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlkbWVuZmVlaHZ5Z3F6ZGJtd3hjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTM3NzAsImV4cCI6MjExMjQ4OTc3MH0.K7Yrgx4MMZ0L04Xt8sdgckIc-YY_M0hsmAYjxyD1ELI",
  // Public key for daily reminder notifications (the private half lives in Supabase secrets).
  vapidKey: "BJ-qFub4dSO2xfSYGFBE9u-eQ3yhqvy2a8qqKOn52f5PGzHkI54ttf_YnUXqMsRklrsY1hgt0Qpzz66w5JotkYE",
  // Google Ad Manager rewarded ad unit, e.g. "/1234567/dailypin_rewarded".
  // Ads stay off until this is filled in AND ads_on is true in Supabase (app_config table).
  adUnit: ""
};
