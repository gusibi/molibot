import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { serviceBuildInfo } from "$lib/server/app/buildInfo.js";

export const GET: RequestHandler = async () => {
  const build = serviceBuildInfo();
  return json(
    {
      status: "ok",
      service: "molibot",
      ts: new Date().toISOString(),
      buildId: build.buildId,
      gitSha: build.gitSha,
      builtAt: build.builtAt,
      startedAt: build.startedAt,
      version: build.version,
      sourceStale: build.sourceStale
    },
    { headers: { "cache-control": "no-store" } }
  );
};
