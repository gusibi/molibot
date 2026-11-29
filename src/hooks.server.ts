import type { Handle } from "@sveltejs/kit";
import { storageRuntimeReady } from "$lib/server/sessions/agentStorageLifecycle.js";
import { getRuntime } from "$lib/server/app/runtime";

// Bootstrap shared runtime once per process.
if (storageRuntimeReady()) getRuntime();

// Node's default for an unhandled rejection is to kill the process, which
// takes down every in-flight run and surfaces as a 503 in the desktop app.
// Log and keep serving instead; individual runs report their own failures.
const globalWithGuard = globalThis as typeof globalThis & { __molibotRejectionGuard?: boolean };
if (!globalWithGuard.__molibotRejectionGuard) {
  globalWithGuard.__molibotRejectionGuard = true;
  process.on("unhandledRejection", (reason) => {
    console.error("[runtime] unhandled_rejection", reason instanceof Error ? reason.stack || reason.message : reason);
  });
}

export const handle: Handle = async ({ event, resolve }) => {
  const pathname = event.url.pathname;
  if (pathname === "/" || pathname === "/settings" || pathname.startsWith("/settings/")) {
    return new Response("Open Molibot in the desktop app.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
  if (!storageRuntimeReady() && pathname.startsWith("/api/")
    && !["/api/desktop/storage-migration", "/api/desktop/health", "/api/desktop/handshake", "/api/desktop/bootstrap"].includes(pathname)) {
    return Response.json({ ok: false, code: "storage_migration_required", error: "Agent storage migration requires confirmation" }, { status: 503 });
  }
  return resolve(event);
};
