process.env.DATABASE_URL = (process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/flowforge_test").replace(/\/\/[^@]*@/, "//flowforge_app:test@");
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
process.env.ENCRYPTION_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.APP_URL = "https://flowforge.test";
for (const key of ["QSTASH_TOKEN", "GEMINI_API_KEY", "RESEND_API_KEY", "VERCEL"]) delete process.env[key];
