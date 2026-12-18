export interface HttpMetricInput {
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
}

class MetricsCollector {
  private startedAt = new Date();
  private totalRequests = 0;
  private status2xx = 0;
  private status4xx = 0;
  private status5xx = 0;
  private auth401Count = 0;
  private auth403Count = 0;
  private rateLimit429Count = 0;
  private totalLatencyMs = 0;
  private maxLatencyMs = 0;
  private dbErrors = 0;
  private storageErrors = 0;
  private malwareScanBlocks = 0;
  private webhookFailures = 0;

  recordHttp(input: HttpMetricInput) {
    this.totalRequests += 1;
    this.totalLatencyMs += input.durationMs;
    if (input.durationMs > this.maxLatencyMs) {
      this.maxLatencyMs = input.durationMs;
    }

    if (input.statusCode >= 500) {
      this.status5xx += 1;
    } else if (input.statusCode >= 400) {
      this.status4xx += 1;
      if (input.statusCode === 401) this.auth401Count += 1;
      if (input.statusCode === 403) this.auth403Count += 1;
      if (input.statusCode === 429) this.rateLimit429Count += 1;
    } else {
      this.status2xx += 1;
    }
  }

  incrementDbError() {
    this.dbErrors += 1;
  }

  incrementStorageError() {
    this.storageErrors += 1;
  }

  incrementMalwareBlock() {
    this.malwareScanBlocks += 1;
  }

  incrementWebhookFailure() {
    this.webhookFailures += 1;
  }

  snapshot() {
    const avgLatencyMs =
      this.totalRequests > 0
        ? Math.round((this.totalLatencyMs / this.totalRequests) * 100) / 100
        : 0;
    const error5xxRatePercent =
      this.totalRequests > 0
        ? Math.round((this.status5xx / this.totalRequests) * 10000) / 100
        : 0;

    return {
      startedAt: this.startedAt.toISOString(),
      uptimeSeconds: Math.floor((Date.now() - this.startedAt.getTime()) / 1000),
      http: {
        totalRequests: this.totalRequests,
        status2xx: this.status2xx,
        status4xx: this.status4xx,
        status5xx: this.status5xx,
        error5xxRatePercent,
        auth401Count: this.auth401Count,
        auth403Count: this.auth403Count,
        rateLimit429Count: this.rateLimit429Count,
        avgLatencyMs,
        maxLatencyMs: Math.round(this.maxLatencyMs * 100) / 100,
      },
      subsystems: {
        dbErrors: this.dbErrors,
        storageErrors: this.storageErrors,
        malwareScanBlocks: this.malwareScanBlocks,
        webhookFailures: this.webhookFailures,
      },
    };
  }

  resetForTesting() {
    this.startedAt = new Date();
    this.totalRequests = 0;
    this.status2xx = 0;
    this.status4xx = 0;
    this.status5xx = 0;
    this.auth401Count = 0;
    this.auth403Count = 0;
    this.rateLimit429Count = 0;
    this.totalLatencyMs = 0;
    this.maxLatencyMs = 0;
    this.dbErrors = 0;
    this.storageErrors = 0;
    this.malwareScanBlocks = 0;
    this.webhookFailures = 0;
  }
}

export const metricsCollector = new MetricsCollector();

export function recordHttpMetric(input: HttpMetricInput) {
  metricsCollector.recordHttp(input);
}
