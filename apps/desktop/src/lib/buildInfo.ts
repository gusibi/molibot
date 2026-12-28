export interface DesktopBuildInfo {
  buildId: string;
  gitSha: string;
  builtAt: string;
  mode: "dev" | "build";
}

export interface ServiceHealthIdentity {
  status?: string;
  buildId?: string | null;
  gitSha?: string | null;
  builtAt?: string | null;
  startedAt?: string | null;
  sourceStale?: boolean | null;
}

const UNKNOWN_BUILD: DesktopBuildInfo = {
  buildId: "unknown",
  gitSha: "unknown",
  builtAt: "",
  mode: "dev"
};

/** Build identity stamped into the Desktop bundle by `vite.config.ts`. */
export function desktopBuildInfo(): DesktopBuildInfo {
  return typeof __MOLIBOT_DESKTOP_BUILD__ === "undefined" ? UNKNOWN_BUILD : __MOLIBOT_DESKTOP_BUILD__;
}

/**
 * The running service needs a restart when its build differs from the Desktop
 * bundle that is talking to it, or when it reports that server source changed
 * after its own build. Unknown identities never raise a false alarm.
 */
export function isServiceBuildStale(
  desktop: Pick<DesktopBuildInfo, "buildId" | "gitSha">,
  health: ServiceHealthIdentity | null | undefined
): boolean {
  if (!health) return false;
  if (desktop.buildId === "unknown" && desktop.gitSha === "unknown") return false;
  // A service that predates build reporting cannot be running this bundle's
  // code — that is exactly the "old process survived an update" case.
  if (!health.buildId && !health.gitSha) return true;
  if (health.sourceStale === true) return true;
  if (desktop.gitSha !== "unknown" && health.gitSha && health.gitSha !== desktop.gitSha) return true;
  if (desktop.buildId !== "unknown" && health.buildId && health.buildId !== desktop.buildId) return true;
  return false;
}
