import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startMock } from "./mock-platform.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const mock = await startMock();
const app = spawn(process.execPath, [root + "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3297"], {
  cwd: root, stdio: "inherit",
  env: { ...process.env, SUPABASE_URL: "http://127.0.0.1:3298", SUPABASE_PUBLISHABLE_KEY: "test-public-key", SUPABASE_SERVICE_ROLE_KEY: "test-service-key", SITE_URL: "https://example.test", NEXT_TELEMETRY_DISABLED: "1" },
});
function stop() { app.kill(); mock.close(); }
process.on("SIGINT", stop); process.on("SIGTERM", stop);
app.on("exit", code => { mock.close(); process.exitCode = code ?? 0; });
