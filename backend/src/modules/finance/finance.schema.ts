import {
  EarningEligibilityStatus,
  PaymentStatus,
  PaymentTransactionType,
  RefundStatus,
  SettlementStatus,
} from "@prisma/client";
import { z } from "zod";
import { AppError } from "../../utils/appError";

export const DATE_PRESETS = [
  "current_month",
  "7d",
  "30d",
  "90d",
  "12m",
  "custom",
] as const;

export type DatePreset = (typeof DATE_PRESETS)[number];

export const dateRangeFilterSchema = z.object({
  preset: z.enum(DATE_PRESETS).default("current_month"),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "fromDate must be YYYY-MM-DD")
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "toDate must be YYYY-MM-DD")
    .optional(),
});

export const trendsQuerySchema = dateRangeFilterSchema.extend({
  granularity: z.enum(["daily", "monthly"]).optional(),
});

export const paginatedFinanceQuerySchema = dateRangeFilterSchema.extend({
  status: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const transactionsQuerySchema = dateRangeFilterSchema.extend({
  transactionType: z.nativeEnum(PaymentTransactionType).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const REPORT_TYPES = [
  "payments",
  "refunds",
  "earnings",
  "settlements",
  "platform_fees",
  "exceptions",
] as const;

export type FinanceReportType = (typeof REPORT_TYPES)[number];

export const exportReportQuerySchema = dateRangeFilterSchema.extend({
  reportType: z.enum(REPORT_TYPES),
  status: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

export interface ResolvedISTDateRange {
  preset: DatePreset;
  from: Date;
  to: Date;
  fromDateIST: string;
  toDateIST: string;
  timezone: "Asia/Kolkata";
}

function formatISTYmd(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function parseISTStartOfDay(ymd: string): Date {
  const dt = new Date(`${ymd}T00:00:00.000+05:30`);
  if (Number.isNaN(dt.getTime())) {
    throw new AppError(`Invalid date: ${ymd}`, 400, "INVALID_DATE_RANGE");
  }
  return dt;
}

function parseISTEndOfDay(ymd: string): Date {
  const dt = new Date(`${ymd}T23:59:59.999+05:30`);
  if (Number.isNaN(dt.getTime())) {
    throw new AppError(`Invalid date: ${ymd}`, 400, "INVALID_DATE_RANGE");
  }
  return dt;
}

/**
 * Resolves explicit Asia/Kolkata date boundaries into exact UTC instants for PostgreSQL queries.
 * Prevents unbounded ranges (> 366 days).
 */
export function resolveISTDateRange(input: {
  preset?: DatePreset;
  fromDate?: string;
  toDate?: string;
}): ResolvedISTDateRange {
  const preset = input.preset ?? "current_month";
  const now = new Date();
  const todayIST = formatISTYmd(now);

  let fromDateIST: string;
  let toDateIST: string = todayIST;

  if (preset === "custom") {
    if (!input.fromDate || !input.toDate) {
      throw new AppError(
        "Both fromDate and toDate (YYYY-MM-DD) are required for custom range",
        400,
        "INVALID_DATE_RANGE"
      );
    }
    fromDateIST = input.fromDate;
    toDateIST = input.toDate;
  } else if (preset === "current_month") {
    fromDateIST = `${todayIST.slice(0, 7)}-01`;
  } else {
    const daysBack =
      preset === "7d" ? 6 : preset === "30d" ? 29 : preset === "90d" ? 89 : 364;
    const anchor = parseISTStartOfDay(todayIST);
    anchor.setUTCDate(anchor.getUTCDate() - daysBack);
    fromDateIST = formatISTYmd(anchor);
  }

  const from = parseISTStartOfDay(fromDateIST);
  const to = parseISTEndOfDay(toDateIST);

  if (from > to) {
    throw new AppError("fromDate cannot be after toDate", 400, "INVALID_DATE_RANGE");
  }

  const spanDays = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
  if (spanDays > 366) {
    throw new AppError(
      "Date range cannot exceed 366 days for analytics performance bounds",
      400,
      "DATE_RANGE_TOO_LARGE"
    );
  }

  return {
    preset,
    from,
    to,
    fromDateIST,
    toDateIST,
    timezone: "Asia/Kolkata",
  };
}

export function parseOptionalPaymentStatus(s?: string): PaymentStatus | undefined {
  if (!s) return undefined;
  const parsed = z.nativeEnum(PaymentStatus).safeParse(s);
  if (!parsed.success) throw new AppError(`Invalid PaymentStatus filter: ${s}`, 400, "INVALID_STATUS_FILTER");
  return parsed.data;
}

export function parseOptionalRefundStatus(s?: string): RefundStatus | undefined {
  if (!s) return undefined;
  const parsed = z.nativeEnum(RefundStatus).safeParse(s);
  if (!parsed.success) throw new AppError(`Invalid RefundStatus filter: ${s}`, 400, "INVALID_STATUS_FILTER");
  return parsed.data;
}

export function parseOptionalEarningStatus(s?: string): EarningEligibilityStatus | undefined {
  if (!s) return undefined;
  const parsed = z.nativeEnum(EarningEligibilityStatus).safeParse(s);
  if (!parsed.success) throw new AppError(`Invalid EarningEligibilityStatus filter: ${s}`, 400, "INVALID_STATUS_FILTER");
  return parsed.data;
}

export function parseOptionalSettlementStatus(s?: string): SettlementStatus | undefined {
  if (!s) return undefined;
  const parsed = z.nativeEnum(SettlementStatus).safeParse(s);
  if (!parsed.success) throw new AppError(`Invalid SettlementStatus filter: ${s}`, 400, "INVALID_STATUS_FILTER");
  return parsed.data;
}
