import net from "node:net";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { defaultRazorpayAdapter } from "../payments/razorpay.adapter";
import { defaultPayoutAdapter } from "../settlements/payout.adapter";
import { defaultStorageProvider } from "../storage/storage.provider";
import { metricsCollector } from "./metrics.service";

export type DependencyStatus = "UP" | "DEGRADED" | "DISABLED" | "DOWN";

export interface DependencyCheckResult {
  name: string;
  critical: boolean;
  status: DependencyStatus;
  detail: string;
  latencyMs?: number;
}

async function pingTcpPort(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => finish(true));
    socket.on("timeout", () => finish(false));
    socket.on("error", () => finish(false));
    socket.connect(port, host);
  });
}

export async function getLivenessStatus() {
  return {
    status: "alive" as const,
    service: "MilletConnect API",
    appEnv: env.APP_ENV,
    timezone: env.DEFAULT_TIMEZONE,
    currency: env.DEFAULT_CURRENCY,
    uptimeSeconds: metricsCollector.snapshot().uptimeSeconds,
    timestamp: new Date().toISOString(),
  };
}

export async function checkAllDependencies(): Promise<{
  overallStatus: "ready" | "degraded" | "unhealthy";
  httpStatus: 200 | 503;
  dependencies: DependencyCheckResult[];
}> {
  const deps: DependencyCheckResult[] = [];

  // 1. Critical: PostgreSQL connectivity
  const dbStart = Date.now();
  let dbHealthy = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbHealthy = true;
    deps.push({
      name: "postgresql",
      critical: true,
      status: "UP",
      detail: "Connected and responsive",
      latencyMs: Date.now() - dbStart,
    });
  } catch {
    deps.push({
      name: "postgresql",
      critical: true,
      status: "DOWN",
      detail: "Database connectivity check failed",
      latencyMs: Date.now() - dbStart,
    });
  }

  // 2. Critical: Storage Provider configuration status (no secrets/internal paths exposed)
  const storageSummary = defaultStorageProvider.getStatusSummary();
  deps.push({
    name: "storage",
    critical: true,
    status: storageSummary.configured ? "UP" : "DOWN",
    detail: `Provider=${storageSummary.provider}, PublicAccessBlocked=${storageSummary.publicAccessBlocked}`,
  });

  // 3. Optional / Conditional: Malware AV Daemon (critical in staging/prod, optional in local)
  const clamHost = (env.CLAMAV_HOST ?? "").trim();
  const avRequired = env.APP_ENV === "staging" || env.APP_ENV === "production";
  if (!clamHost) {
    deps.push({
      name: "malwareScanner",
      critical: avRequired,
      status: avRequired ? "DOWN" : "DISABLED",
      detail: avRequired
        ? "ClamAV host missing in staging/production (fail-closed uploads)"
        : "Signature-heuristic mode (optional ClamAV daemon unconfigured locally)",
    });
  } else {
    const ok = await pingTcpPort(clamHost, env.CLAMAV_PORT);
    deps.push({
      name: "malwareScanner",
      critical: avRequired,
      status: ok ? "UP" : "DOWN",
      detail: ok ? "ClamAV daemon reachable" : "ClamAV daemon unreachable",
    });
  }

  // 4. Optional / Test Mode Gateway: Razorpay Payments (never fails readiness when TEST keys unconfigured)
  deps.push({
    name: "razorpayTestGateway",
    critical: false,
    status: defaultRazorpayAdapter.isConfigured() ? "UP" : "DISABLED",
    detail: defaultRazorpayAdapter.isConfigured()
      ? "Razorpay TEST mode credentials configured"
      : "Unconfigured placeholder keys (TEST mode payments disabled locally)",
  });

  // 5. Optional / Disabled Payouts: RazorpayX
  const payoutCaps = defaultPayoutAdapter.getProviderCapabilities();
  deps.push({
    name: "razorpayXTestPayouts",
    critical: false,
    status: payoutCaps.enabled ? "UP" : "DISABLED",
    detail: payoutCaps.enabled ? "RazorpayX test payouts enabled" : "PAYOUTS_ENABLED=false",
  });

  const criticalDown = deps.some((d) => d.critical && d.status === "DOWN");
  const anyNonCriticalDownOrDegraded = deps.some((d) => !d.critical && d.status === "DEGRADED");

  if (!dbHealthy || criticalDown) {
    return { overallStatus: "unhealthy", httpStatus: 503, dependencies: deps };
  }
  if (anyNonCriticalDownOrDegraded) {
    return { overallStatus: "degraded", httpStatus: 200, dependencies: deps };
  }
  return { overallStatus: "ready", httpStatus: 200, dependencies: deps };
}

export async function getReadinessStatus() {
  const check = await checkAllDependencies();
  return {
    status: check.overallStatus,
    httpStatus: check.httpStatus,
    service: "MilletConnect API",
    appEnv: env.APP_ENV,
    timezone: env.DEFAULT_TIMEZONE,
    currency: env.DEFAULT_CURRENCY,
    dependencies: check.dependencies,
    timestamp: new Date().toISOString(),
  };
}
