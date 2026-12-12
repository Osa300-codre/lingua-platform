import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { NextRequest, NextResponse } from "next/server.js";
import ts from "typescript";

const dependency = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const teacherId = "11111111-1111-4111-8111-111111111111";
const studentId = "22222222-2222-4222-8222-222222222222";
function load(file, imports, env = {}) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, {
    module: compiled, exports: compiled.exports, URL, FormData, File, crypto, process: { env },
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      if (name.startsWith("@/lib/")) return load(`src/${name.slice(2)}.ts`, imports, env);
      if (name === "zod") return dependency(name);
      throw new Error(`Unexpected import: ${name}`);
    },
  }, { filename: file });
  return compiled.exports;
}
function callbackHarness({ error = null, returnedId = studentId } = {}) {
  const calls = [];
  const routes = load("src/app/auth/callback/route.ts", {
    "next/server": { NextResponse },
    "@/lib/supabase/server-config": { getSupabaseServerConfig: () => ({ url: "https://auth.example.test", publishableKey: "test-key" }) },
    "@supabase/ssr": { createServerClient(url, key, options) {
      calls.push(["client", url, key]);
      async function finish(method, input) {
        calls.push([method, input]);
        if (!error) options.cookies.setAll([{ name: "sb-test-auth-token", value: "new-student-session", options: { httpOnly: true, secure: true, sameSite: "lax", path: "/" } }], { "Cache-Control": "private, no-store" });
        return { data: { user: error ? null : { id: returnedId } }, error };
      }
      return { auth: { verifyOtp: input => finish("verify", input), exchangeCodeForSession: code => finish("exchange", code) } };
    } },
  });
  return { routes, calls };
}
const requestFor = (query = "", init) => new NextRequest(`https://school.example.test/auth/callback${query}`, init);
function tokenPost(values = {}) {
  return requestFor("", { method: "POST", body: new URLSearchParams({ token_hash: "valid-token", type: "invite", student_id: studentId, ...values }) });
}
function assertPrivate(response) {
  assert.ok(response.headers.get("cache-control")?.includes("no-store"));
  assert.equal(response.headers.get("netlify-cdn-cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.ok(response.headers.get("x-robots-tag").includes("noindex"));
}
for (const method of ["GET", "HEAD"]) {
  test(`${method} invitation preview never consumes its token`, async () => {
    const { routes, calls } = callbackHarness();
    const response = await routes.GET(requestFor(`?token_hash=valid-token&type=invite&student_id=${studentId}`, { method }));
    const location = new URL(response.headers.get("location"), "https://school.example.test");
    assert.equal(response.status, 303);
    assert.equal(location.pathname, "/auth/confirm");
    assert.equal(location.searchParams.get("token_hash"), "valid-token");
    assert.equal(location.searchParams.get("student_id"), studentId);
    assert.deepEqual(calls, []);
    assertPrivate(response);
  });
}
for (const query of ["", "?token_hash=valid-token&type=magiclink", "?type=invite", `?token_hash=${"x".repeat(513)}&type=invite`]) {
  test(`invalid callback is private and does not contact Auth (${query.slice(0, 55)})`, async () => {
    const { routes, calls } = callbackHarness();
    const response = await routes.GET(requestFor(query));
    assert.equal(new URL(response.headers.get("location"), "https://school.example.test").searchParams.get("error"), "link");
    assert.deepEqual(calls, []);
    assertPrivate(response);
  });
}
for (const type of ["invite", "recovery"]) {
  test(`explicit ${type} confirmation sets the new session and redirects with GET`, async () => {
    const { routes, calls } = callbackHarness();
    const response = await routes.POST(tokenPost({ type, next: "https://attacker.example.test" }));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/auth/set-password");
    assert.equal(response.cookies.get("sb-test-auth-token").value, "new-student-session");
    assert.equal(calls[1][0], "verify");
    assert.equal(calls[1][1].type, type);
    assert.equal(calls[1][1].token_hash, "valid-token");
    assertPrivate(response);
  });
}
test("expired confirmation fails without installing another account's session", async () => {
  const { routes } = callbackHarness({ error: { code: "otp_expired" } });
  const response = await routes.POST(tokenPost());
  assert.equal(new URL(response.headers.get("location"), "https://school.example.test").searchParams.get("error"), "link");
  assert.equal(response.cookies.getAll().length, 0);
  assertPrivate(response);
});
test("confirmation cannot substitute a different student identity", async () => {
  const { routes } = callbackHarness({ returnedId: teacherId });
  const response = await routes.POST(tokenPost());
  assert.equal(new URL(response.headers.get("location"), "https://school.example.test").searchParams.get("error"), "link");
  assert.equal(response.cookies.getAll().length, 0);
});
test("PKCE email callbacks retain their code exchange", async () => {
  const { routes, calls } = callbackHarness();
  const response = await routes.GET(requestFor("?code=pkce-code"));
  assert.equal(response.headers.get("location"), "/auth/set-password");
  assert.equal(calls[1][0], "exchange");
  assert.equal(calls[1][1], "pkce-code");
  assertPrivate(response);
});
for (const values of [{ type: "magiclink" }, { token_hash: "" }, { token_hash: "x".repeat(513) }]) {
  test(`rejects malformed confirmation before token exchange (${values.type || "token"})`, async () => {
    const { routes, calls } = callbackHarness();
    const response = await routes.POST(tokenPost(values));
    assert.equal(new URL(response.headers.get("location"), "https://school.example.test").searchParams.get("error"), "link");
    assert.deepEqual(calls, []);
  });
}
test("malformed POST bodies return a controlled error", async () => {
  const { routes, calls } = callbackHarness();
  const response = await routes.POST(requestFor("", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
  assert.equal(new URL(response.headers.get("location"), "https://school.example.test").searchParams.get("error"), "link");
  assert.deepEqual(calls, []);
});
for (const [query, expected] of [
  ["", "/?error=link"],
  ["?code=pkce-code", "/auth/set-password"],
  ["?token_hash=valid-token&type=invite", "/auth/confirm?token_hash=valid-token&type=invite"],
]) {
  test(`callback stays on the public origin behind a localhost reverse proxy (${query || "invalid"})`, async () => {
    const { routes } = callbackHarness();
    const response = await routes.GET(new NextRequest(`http://localhost:3000/auth/callback${query}`));
    assert.equal(response.headers.get("location"), expected);
    assert.equal(new URL(response.headers.get("location"), "https://school.example.test").origin, "https://school.example.test");
    assertPrivate(response);
  });
}
test("confirmation POST stays on the public origin behind a reverse proxy and preserves the session", async () => {
  const { routes } = callbackHarness();
  const response = await routes.POST(new NextRequest("http://localhost:3000/auth/callback", {
    method: "POST", body: new URLSearchParams({ token_hash: "valid-token", type: "invite" }),
  }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/auth/set-password");
  assert.equal(response.cookies.get("sb-test-auth-token").value, "new-student-session");
  assertPrivate(response);
});

for (const [label, user, profile, expected, userError, profileError] of [
  ["teacher", { id: teacherId }, { role: "teacher" }, "/teacher"],
  ["admin", { id: teacherId }, { role: "admin" }, "/teacher"],
  ["student", { id: studentId }, { role: "student" }, "/student"],
  ["anonymous", null, null, "/"],
  ["missing profile", { id: studentId }, null, "/"],
  ["auth failure", { id: studentId }, { role: "student" }, "/", { message: "Auth unavailable" }],
  ["profile failure", { id: studentId }, { role: "student" }, "/", null, { message: "Database unavailable" }],
]) {
  test(`login redirect for ${label} stays on the browser origin behind a reverse proxy`, async () => {
    const routes = load("src/app/api/auth/redirect/route.ts", {
      "next/server": { NextResponse },
      "@/lib/supabase/server-config": { getSupabaseServerConfig: () => ({ url: "https://auth.example.test", publishableKey: "test-key" }) },
      "@supabase/ssr": { createServerClient(url, key, options) {
        return {
          auth: { async getUser() {
            options.cookies.setAll([{ name: "sb-test-auth-token", value: "refreshed-session", options: { httpOnly: true, secure: true, path: "/" } }], { "Cache-Control": "private, no-store" });
            return { data: { user }, error: userError };
          } },
          from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: profileError }) }) }) }),
        };
      } },
    });
    const response = await routes.GET(new NextRequest("http://localhost:3000/api/auth/redirect", {
      headers: { "x-forwarded-host": "attacker.example.test", "x-forwarded-proto": "http" },
    }));
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), expected);
    assert.equal(new URL(response.headers.get("location"), "https://school.example.test").origin, "https://school.example.test");
    assert.equal(response.cookies.get("sb-test-auth-token").value, "refreshed-session");
    assert.ok(response.headers.get("cache-control").includes("no-store"));
  });
}

test("callback middleware does not refresh and overwrite the previous teacher session", async () => {
  const proxy = load("src/lib/supabase/proxy.ts", {
    "next/server": { NextResponse },
    "./server-config": { getSupabaseServerConfig() { throw new Error("Callback must handle its own session"); } },
    "@supabase/ssr": { createServerClient() { throw new Error("Unexpected middleware authentication"); } },
  });
  const response = await proxy.updateSession(requestFor("?token_hash=valid-token&type=invite"));
  assertPrivate(response);
  assert.equal(response.cookies.getAll().length, 0);
});

function invitationHarness({ existing = "missing", role = "teacher", authenticated = true, lookupError = false, generationError = false, rosterAfterError = false } = {}) {
  const calls = [];
  let created = false;
  const supabase = {
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: teacherId, email: "teacher@example.test" } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) }),
    async rpc(name, input) {
      calls.push(["roster", input]);
      if (existing === "teacher") return { data: null, error: { message: "The account is not a student" } };
      if (existing === "failure") return { data: null, error: { message: "Database unavailable" } };
      if (existing === "missing" && !created) return { data: null, error: { message: "Student account not found" } };
      if (created && rosterAfterError) return { data: null, error: { message: "Database unavailable" } };
      return { data: { id: studentId }, error: null };
    },
  };
  const actions = load("src/app/teacher/actions.ts", {
    "next/cache": { revalidatePath: p => calls.push(["revalidate", p]) },
    "@/lib/supabase/server": { createClient: async () => supabase },
    "@supabase/supabase-js": { createClient() {
      calls.push(["admin"]);
      return { auth: { admin: {
        async getUserById(id) {
          calls.push(["lookup", id]);
          return { data: { user: lookupError ? null : { id, email_confirmed_at: existing === "confirmed" ? "2026-12-09T00:00:00Z" : null } }, error: lookupError ? { message: "Unavailable" } : null };
        },
        async generateLink(input) {
          calls.push(["generate", input]);
          if (generationError) return { data: {}, error: { message: "Unavailable" } };
          created = true;
          return { data: { user: { id: studentId }, properties: { hashed_token: "test-token", verification_type: input.type } }, error: null };
        },
      } } };
    } },
  }, { SITE_URL: "https://school.example.test", SUPABASE_URL: "https://auth.example.test", SUPABASE_SERVICE_ROLE_KEY: "test-only" });
  const form = new FormData(); form.set("email", "student@example.test");
  return { actions, calls, form };
}
for (const [existing, type] of [["missing", "invite"], ["pending", "invite"], ["confirmed", "recovery"]]) {
  test(`creates ${type} access for a ${existing} student without changing their password`, async () => {
    const { actions, calls, form } = invitationHarness({ existing });
    const result = await actions.createStudentInviteLink(form);
    assert.equal(result.error, null);
    const link = new URL(result.link);
    assert.equal(link.origin, "https://school.example.test");
    assert.equal(link.searchParams.get("type"), type);
    assert.equal(link.searchParams.get("student_id"), studentId);
    assert.equal(link.searchParams.get("token_hash"), "test-token");
    assert.equal(calls.find(([name]) => name === "generate")[1].type, type);
    assert.equal(calls.filter(([name]) => name === "roster").length, existing === "missing" ? 2 : 1);
  });
}
for (const existing of ["teacher", "failure"]) {
  test(`does not create an Auth token when roster validation returns ${existing}`, async () => {
    const { actions, calls, form } = invitationHarness({ existing });
    assert.ok((await actions.createStudentInviteLink(form)).error);
    assert.ok(!calls.some(([name]) => name === "generate"));
  });
}
test("teacher cannot create an invitation for their own account", async () => {
  const { actions, calls, form } = invitationHarness();
  form.set("email", "teacher@example.test");
  assert.ok((await actions.createStudentInviteLink(form)).error);
  assert.deepEqual(calls, []);
});
for (const options of [{ role: "student" }, { authenticated: false }]) {
  test(`unauthorized invitation request is rejected (${JSON.stringify(options)})`, async () => {
    const { actions, calls, form } = invitationHarness(options);
    await assert.rejects(actions.createStudentInviteLink(form), /Unauthorized|Forbidden/);
    assert.deepEqual(calls, []);
  });
}
test("failed existing-account lookup never generates a replacement token", async () => {
  const { actions, calls, form } = invitationHarness({ existing: "confirmed", lookupError: true });
  assert.ok((await actions.createStudentInviteLink(form)).error);
  assert.ok(!calls.some(([name]) => name === "generate"));
});
test("failed link generation is reported without deleting the existing student", async () => {
  const { actions, form } = invitationHarness({ existing: "confirmed", generationError: true });
  const result = await actions.createStudentInviteLink(form);
  assert.ok(result.error);
  assert.equal(result.link, null);
});
test("new-account roster failure offers a safe retry instead of returning an unusable link", async () => {
  const { actions, form } = invitationHarness({ rosterAfterError: true });
  const result = await actions.createStudentInviteLink(form);
  assert.ok(result.error.includes("Добавить существующий"));
  assert.equal(result.link, null);
});
