import {
  EarningEligibilityStatus,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
  RefundStatus,
  SettlementLineItemType,
  SettlementStatus,
  VerificationStatus,
  WebhookProcessingStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { getFeePolicyMetadata } from "../settlements/earnings.service";
import { defaultPayoutAdapter } from "../settlements/payout.adapter";
import {
  parseOptionalEarningStatus,
  parseOptionalPaymentStatus,
  parseOptionalRefundStatus,
  parseOptionalSettlementStatus,
  type FinanceReportType,
  type ResolvedISTDateRange,
} from "./finance.schema";

const SETTLED_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.CAPTURED,
  PaymentStatus.PARTIALLY_REFUNDED,
  PaymentStatus.REFUNDED,
];

function paiseToInrString(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Escapes CSV cells securely and neutralizes spreadsheet formula injection
 * (=, +, -, @, \t, \r at leading position after optional whitespace).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export async function getFinancialOverview(range: ResolvedISTDateRange) {
  const createdRange = { gte: range.from, lte: range.to };

  const [
    paymentGroups,
    refundGroups,
    earningGroups,
    settlementGroups,
    outstandingEligibleAgg,
    capturedPaymentsPool,
    inFlightRefundsPool,
    adjustmentGroups,
    recordedFeeLineItemsAgg,
  ] = await Promise.all([
    prisma.payment.groupBy({
      by: ["paymentStatus"],
      where: { createdAt: createdRange },
      _sum: {
        expectedAmountPaise: true,
        capturedAmountPaise: true,
        refundedAmountPaise: true,
      },
      _count: { id: true },
    }),
    prisma.refund.groupBy({
      by: ["refundStatus"],
      where: { requestedAt: createdRange },
      _sum: { amountPaise: true },
      _count: { id: true },
    }),
    prisma.farmerEarning.groupBy({
      by: ["eligibilityStatus"],
      where: { createdAt: createdRange },
      _sum: {
        grossAmountPaise: true,
        refundDeductionPaise: true,
        platformFeePaise: true,
        otherDeductionsPaise: true,
        netPayablePaise: true,
      },
      _count: { id: true },
    }),
    prisma.farmerSettlement.groupBy({
      by: ["settlementStatus"],
      where: { createdAt: createdRange },
      _sum: {
        grossAmountPaise: true,
        platformFeePaise: true,
        deductionsPaise: true,
        netAmountPaise: true,
      },
      _count: { id: true },
    }),
    prisma.farmerEarning.aggregate({
      where: {
        eligibilityStatus: EarningEligibilityStatus.ELIGIBLE,
        settlementId: null,
      },
      _sum: { netPayablePaise: true },
      _count: { id: true },
    }),
    // Point-in-time authoritative refundable pool across all captured/partially-refunded payments
    prisma.payment.aggregate({
      where: {
        paymentStatus: { in: [PaymentStatus.CAPTURED, PaymentStatus.PARTIALLY_REFUNDED] },
      },
      _sum: { capturedAmountPaise: true, refundedAmountPaise: true },
    }),
    prisma.refund.aggregate({
      where: {
        refundStatus: {
          in: [
            RefundStatus.CREATED,
            RefundStatus.PENDING_APPROVAL,
            RefundStatus.APPROVED,
            RefundStatus.PROCESSING,
          ],
        },
      },
      _sum: { amountPaise: true },
    }),
    prisma.financialAdjustment.groupBy({
      by: ["isCredit"],
      where: { createdAt: createdRange },
      _sum: { amountPaise: true },
      _count: { id: true },
    }),
    prisma.settlementLineItem.aggregate({
      where: {
        lineType: SettlementLineItemType.PLATFORM_FEE,
        settlement: {
          settlementStatus: SettlementStatus.COMPLETED,
          completedAt: createdRange,
        },
      },
      _sum: { signedAmountPaise: true },
    }),
  ]);

  // 1. Payment Collection Aggregation (BigInt paise, excluding FAILED/PENDING from captured)
  let initiatedCount = 0;
  let initiatedPaise = 0n;
  let successfulPaymentsCount = 0;
  let capturedPaise = 0n;
  let failedPaise = 0n;
  let pendingPaise = 0n;
  let authorizedUncapturedPaise = 0n;
  const paymentStatusBreakdown: Record<string, { count: number; amountPaise: string }> = {};

  for (const g of paymentGroups) {
    const exp = g._sum.expectedAmountPaise ?? 0n;
    const cap = g._sum.capturedAmountPaise ?? 0n;
    const cnt = g._count.id;
    initiatedCount += cnt;
    initiatedPaise += exp;
    paymentStatusBreakdown[g.paymentStatus] = {
      count: cnt,
      amountPaise: (SETTLED_PAYMENT_STATUSES.includes(g.paymentStatus) ? cap : exp).toString(),
    };

    if (SETTLED_PAYMENT_STATUSES.includes(g.paymentStatus)) {
      successfulPaymentsCount += cnt;
      capturedPaise += cap;
    } else if (g.paymentStatus === PaymentStatus.FAILED) {
      failedPaise += exp;
    } else if (
      g.paymentStatus === PaymentStatus.PENDING ||
      g.paymentStatus === PaymentStatus.CREATED
    ) {
      pendingPaise += exp;
    } else if (g.paymentStatus === PaymentStatus.AUTHORIZED) {
      authorizedUncapturedPaise += exp;
    }
  }

  const paymentSuccessRatePercent =
    initiatedCount > 0
      ? Number(((successfulPaymentsCount / initiatedCount) * 100).toFixed(2))
      : 0;

  // 2. Refund Aggregation
  let refundRequestsCount = 0;
  let approvedRefundsCount = 0;
  let approvedRefundsPaise = 0n;
  let processingRefundsCount = 0;
  let processingRefundsPaise = 0n;
  let processedRefundsCount = 0;
  let processedRefundsPaise = 0n;
  let failedRefundsCount = 0;
  let failedRefundsPaise = 0n;
  let pendingRefundLiabilityPaise = 0n;
  const refundStatusBreakdown: Record<string, { count: number; amountPaise: string }> = {};

  for (const g of refundGroups) {
    const amt = g._sum.amountPaise ?? 0n;
    const cnt = g._count.id;
    refundRequestsCount += cnt;
    refundStatusBreakdown[g.refundStatus] = { count: cnt, amountPaise: amt.toString() };

    if (g.refundStatus === RefundStatus.APPROVED) {
      approvedRefundsCount += cnt;
      approvedRefundsPaise += amt;
      pendingRefundLiabilityPaise += amt;
    } else if (g.refundStatus === RefundStatus.PROCESSING) {
      processingRefundsCount += cnt;
      processingRefundsPaise += amt;
      pendingRefundLiabilityPaise += amt;
    } else if (g.refundStatus === RefundStatus.PENDING_APPROVAL || g.refundStatus === RefundStatus.CREATED) {
      pendingRefundLiabilityPaise += amt;
    } else if (g.refundStatus === RefundStatus.PROCESSED) {
      processedRefundsCount += cnt;
      processedRefundsPaise += amt;
    } else if (g.refundStatus === RefundStatus.FAILED) {
      failedRefundsCount += cnt;
      failedRefundsPaise += amt;
    }
  }

  const poolCaptured = capturedPaymentsPool._sum.capturedAmountPaise ?? 0n;
  const poolRefunded = capturedPaymentsPool._sum.refundedAmountPaise ?? 0n;
  const poolReserved = inFlightRefundsPool._sum.amountPaise ?? 0n;
  const remainingRefundableBalancePaise =
    poolCaptured > poolRefunded + poolReserved ? poolCaptured - poolRefunded - poolReserved : 0n;

  // 3. Farmer Earnings Aggregation
  let grossEarningsPaise = 0n;
  let totalEarningDeductionsPaise = 0n;
  let netEarningsPaise = 0n;
  let eligibleEarningsPaise = 0n;
  let blockedDisputePaise = 0n;
  let blockedRefundPaise = 0n;
  let reservedInSettlementPaise = 0n;
  let settledEarningsPaise = 0n;
  let recordedLedgerFeesPaise = 0n;

  for (const g of earningGroups) {
    const gross = g._sum.grossAmountPaise ?? 0n;
    const refDed = g._sum.refundDeductionPaise ?? 0n;
    const fee = g._sum.platformFeePaise ?? 0n;
    const otherDed = g._sum.otherDeductionsPaise ?? 0n;
    const net = g._sum.netPayablePaise ?? 0n;

    grossEarningsPaise += gross;
    totalEarningDeductionsPaise += refDed + fee + otherDed;
    netEarningsPaise += net;

    if (g.eligibilityStatus !== EarningEligibilityStatus.REVERSED) {
      recordedLedgerFeesPaise += fee;
    }

    if (g.eligibilityStatus === EarningEligibilityStatus.ELIGIBLE) eligibleEarningsPaise += net;
    else if (g.eligibilityStatus === EarningEligibilityStatus.BLOCKED_DISPUTE)
      blockedDisputePaise += net;
    else if (g.eligibilityStatus === EarningEligibilityStatus.BLOCKED_REFUND)
      blockedRefundPaise += net;
    else if (g.eligibilityStatus === EarningEligibilityStatus.RESERVED_IN_SETTLEMENT)
      reservedInSettlementPaise += net;
    else if (g.eligibilityStatus === EarningEligibilityStatus.SETTLED)
      settledEarningsPaise += net;
  }

  // 4. Settlements & Payouts Aggregation (FAILED / PROCESSING excluded from Paid to Farmers!)
  let settlementsCreatedCount = 0;
  let settlementsApprovedCount = 0;
  let settlementsProcessingCount = 0;
  let settlementsCompletedCount = 0;
  let settlementsFailedCount = 0;
  let totalPaidToFarmersPaise = 0n;
  const settlementStatusBreakdown: Record<string, { count: number; amountPaise: string }> = {};

  for (const g of settlementGroups) {
    const net = g._sum.netAmountPaise ?? 0n;
    const cnt = g._count.id;
    settlementsCreatedCount += cnt;
    settlementStatusBreakdown[g.settlementStatus] = { count: cnt, amountPaise: net.toString() };

    if (g.settlementStatus === SettlementStatus.APPROVED) settlementsApprovedCount += cnt;
    else if (g.settlementStatus === SettlementStatus.PROCESSING) settlementsProcessingCount += cnt;
    else if (g.settlementStatus === SettlementStatus.COMPLETED) {
      settlementsCompletedCount += cnt;
      totalPaidToFarmersPaise += net;
    } else if (g.settlementStatus === SettlementStatus.FAILED) {
      settlementsFailedCount += cnt;
    }
  }

  // 5. Platform Revenue & Adjustments (Explicitly distinct from buyer GMV and farmer proceeds)
  let adjCreditPaise = 0n;
  let adjDebitPaise = 0n;
  for (const a of adjustmentGroups) {
    if (a.isCredit) adjCreditPaise += a._sum.amountPaise ?? 0n;
    else adjDebitPaise += a._sum.amountPaise ?? 0n;
  }
  const completedSettlementFeeLineSum = -(recordedFeeLineItemsAgg._sum.signedAmountPaise ?? 0n);
  const platformFeesRecordedPaise =
    completedSettlementFeeLineSum > 0n ? completedSettlementFeeLineSum : recordedLedgerFeesPaise;
  const netPlatformAdjustmentsPaise = adjCreditPaise - adjDebitPaise;
  const netPlatformRevenueRecordedPaise = platformFeesRecordedPaise;

  const feePolicy = getFeePolicyMetadata();

  return {
    dateRange: range,
    currency: "INR" as const,
    reportingClassification: "OPERATIONAL_FINANCE_REPORT",
    feePolicy,
    payoutCapabilities: defaultPayoutAdapter.getProviderCapabilities(),
    paymentCollection: {
      initiatedCount,
      totalInitiatedPaise: initiatedPaise.toString(),
      totalCapturedPaise: capturedPaise.toString(),
      totalFailedPaise: failedPaise.toString(),
      totalPendingPaise: pendingPaise.toString(),
      totalAuthorizedUncapturedPaise: authorizedUncapturedPaise.toString(),
      successfulPaymentsCount,
      paymentSuccessRatePercent,
      statusBreakdown: paymentStatusBreakdown,
    },
    refunds: {
      totalRequestsCount: refundRequestsCount,
      approvedCount: approvedRefundsCount,
      approvedPaise: approvedRefundsPaise.toString(),
      processingCount: processingRefundsCount,
      processingPaise: processingRefundsPaise.toString(),
      processedCount: processedRefundsCount,
      processedPaise: processedRefundsPaise.toString(),
      failedCount: failedRefundsCount,
      failedPaise: failedRefundsPaise.toString(),
      pendingRefundLiabilityPaise: pendingRefundLiabilityPaise.toString(),
      remainingRefundableBalancePaise: remainingRefundableBalancePaise.toString(),
      statusBreakdown: refundStatusBreakdown,
    },
    farmerEarnings: {
      totalGrossPaise: grossEarningsPaise.toString(),
      totalDeductionsPaise: totalEarningDeductionsPaise.toString(),
      totalNetPaise: netEarningsPaise.toString(),
      eligiblePaise: eligibleEarningsPaise.toString(),
      blockedDisputePaise: blockedDisputePaise.toString(),
      blockedRefundPaise: blockedRefundPaise.toString(),
      reservedInSettlementPaise: reservedInSettlementPaise.toString(),
      settledPaise: settledEarningsPaise.toString(),
    },
    settlements: {
      createdCount: settlementsCreatedCount,
      approvedCount: settlementsApprovedCount,
      processingCount: settlementsProcessingCount,
      completedCount: settlementsCompletedCount,
      failedCount: settlementsFailedCount,
      totalActuallyPaidToFarmersPaise: totalPaidToFarmersPaise.toString(),
      outstandingEligibleSettlementPaise: (
        outstandingEligibleAgg._sum.netPayablePaise ?? 0n
      ).toString(),
      statusBreakdown: settlementStatusBreakdown,
    },
    platformRevenue: {
      platformFeesRecordedPaise: platformFeesRecordedPaise.toString(),
      platformAdjustmentsCreditPaise: adjCreditPaise.toString(),
      platformAdjustmentsDebitPaise: adjDebitPaise.toString(),
      netFinancialAdjustmentsPaise: netPlatformAdjustmentsPaise.toString(),
      refundRelatedOutflowPaise: processedRefundsPaise.toString(),
      netPlatformRevenueRecordedPaise: netPlatformRevenueRecordedPaise.toString(),
    },
  };
}

export async function getFinancialTrends(
  range: ResolvedISTDateRange,
  granularity?: "daily" | "monthly"
) {
  const effectiveGranularity =
    granularity ?? (range.preset === "12m" ? "monthly" : "daily");
  const truncUnit = effectiveGranularity === "monthly" ? "month" : "day";
  const formatMask = effectiveGranularity === "monthly" ? "YYYY-MM" : "YYYY-MM-DD";

  type BucketPaymentRow = {
    bucket: string;
    captured_paise: bigint;
    failed_paise: bigint;
    captured_count: bigint;
    failed_count: bigint;
  };
  type BucketRefundRow = { bucket: string; processed_paise: bigint; requested_paise: bigint };
  type BucketEarningRow = { bucket: string; net_paise: bigint; fee_paise: bigint };
  type BucketSettlementRow = { bucket: string; completed_paise: bigint };

  const [payRows, refRows, ernRows, stlRows] = await Promise.all([
    prisma.$queryRaw<BucketPaymentRow[]>`
      SELECT
        to_char(date_trunc(${truncUnit}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata'), ${formatMask}) AS bucket,
        COALESCE(SUM(CASE WHEN "paymentStatus" IN ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED') THEN "capturedAmountPaise" ELSE 0 END), 0)::bigint AS captured_paise,
        COALESCE(SUM(CASE WHEN "paymentStatus" = 'FAILED' THEN "expectedAmountPaise" ELSE 0 END), 0)::bigint AS failed_paise,
        COUNT(*) FILTER (WHERE "paymentStatus" IN ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED'))::bigint AS captured_count,
        COUNT(*) FILTER (WHERE "paymentStatus" = 'FAILED')::bigint AS failed_count
      FROM "Payment"
      WHERE "createdAt" >= ${range.from} AND "createdAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<BucketRefundRow[]>`
      SELECT
        to_char(date_trunc(${truncUnit}, "requestedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata'), ${formatMask}) AS bucket,
        COALESCE(SUM(CASE WHEN "refundStatus" = 'PROCESSED' THEN "amountPaise" ELSE 0 END), 0)::bigint AS processed_paise,
        COALESCE(SUM("amountPaise"), 0)::bigint AS requested_paise
      FROM "Refund"
      WHERE "requestedAt" >= ${range.from} AND "requestedAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<BucketEarningRow[]>`
      SELECT
        to_char(date_trunc(${truncUnit}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata'), ${formatMask}) AS bucket,
        COALESCE(SUM(CASE WHEN "eligibilityStatus" <> 'REVERSED' THEN "netPayablePaise" ELSE 0 END), 0)::bigint AS net_paise,
        COALESCE(SUM(CASE WHEN "eligibilityStatus" <> 'REVERSED' THEN "platformFeePaise" ELSE 0 END), 0)::bigint AS fee_paise
      FROM "FarmerEarning"
      WHERE "createdAt" >= ${range.from} AND "createdAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<BucketSettlementRow[]>`
      SELECT
        to_char(date_trunc(${truncUnit}, COALESCE("completedAt", "createdAt") AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata'), ${formatMask}) AS bucket,
        COALESCE(SUM(CASE WHEN "settlementStatus" = 'COMPLETED' THEN "netAmountPaise" ELSE 0 END), 0)::bigint AS completed_paise
      FROM "FarmerSettlement"
      WHERE "createdAt" >= ${range.from} AND "createdAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
  ]);

  const bucketMap = new Map<
    string,
    {
      bucket: string;
      capturedPaise: bigint;
      failedPaise: bigint;
      capturedCount: number;
      failedCount: number;
      refundProcessedPaise: bigint;
      refundRequestedPaise: bigint;
      farmerEarningsNetPaise: bigint;
      platformFeesRecordedPaise: bigint;
      settlementsCompletedPaise: bigint;
    }
  >();

  const getOrCreate = (bucket: string) => {
    let row = bucketMap.get(bucket);
    if (!row) {
      row = {
        bucket,
        capturedPaise: 0n,
        failedPaise: 0n,
        capturedCount: 0,
        failedCount: 0,
        refundProcessedPaise: 0n,
        refundRequestedPaise: 0n,
        farmerEarningsNetPaise: 0n,
        platformFeesRecordedPaise: 0n,
        settlementsCompletedPaise: 0n,
      };
      bucketMap.set(bucket, row);
    }
    return row;
  };

  for (const r of payRows) {
    const b = getOrCreate(r.bucket);
    b.capturedPaise = BigInt(r.captured_paise);
    b.failedPaise = BigInt(r.failed_paise);
    b.capturedCount = Number(r.captured_count);
    b.failedCount = Number(r.failed_count);
  }
  for (const r of refRows) {
    const b = getOrCreate(r.bucket);
    b.refundProcessedPaise = BigInt(r.processed_paise);
    b.refundRequestedPaise = BigInt(r.requested_paise);
  }
  for (const r of ernRows) {
    const b = getOrCreate(r.bucket);
    b.farmerEarningsNetPaise = BigInt(r.net_paise);
    b.platformFeesRecordedPaise = BigInt(r.fee_paise);
  }
  for (const r of stlRows) {
    const b = getOrCreate(r.bucket);
    b.settlementsCompletedPaise = BigInt(r.completed_paise);
  }

  const series = Array.from(bucketMap.values())
    .sort((a, b) => a.bucket.localeCompare(b.bucket))
    .map((b) => ({
      bucket: b.bucket,
      capturedPaise: b.capturedPaise.toString(),
      failedPaise: b.failedPaise.toString(),
      capturedCount: b.capturedCount,
      failedCount: b.failedCount,
      refundProcessedPaise: b.refundProcessedPaise.toString(),
      refundRequestedPaise: b.refundRequestedPaise.toString(),
      farmerEarningsNetPaise: b.farmerEarningsNetPaise.toString(),
      platformFeesRecordedPaise: b.platformFeesRecordedPaise.toString(),
      settlementsCompletedPaise: b.settlementsCompletedPaise.toString(),
    }));

  return {
    dateRange: range,
    granularity: effectiveGranularity,
    currency: "INR" as const,
    series,
  };
}

export async function runReadOnlyConsistencyChecks() {
  type MismatchRow = { ref_number: string };

  const [
    captureMismatch,
    refundMismatch,
    settlementLineMismatch,
    payoutTxnMismatch,
  ] = await Promise.all([
    // 1. Captured Payment.capturedAmountPaise vs SUM(PAYMENT_CAPTURED transactions)
    prisma.$queryRaw<MismatchRow[]>`
      SELECT p."paymentNumber" AS ref_number
      FROM "Payment" p
      LEFT JOIN (
        SELECT "paymentId", COALESCE(SUM("amountPaise"), 0) AS txn_sum
        FROM "PaymentTransaction"
        WHERE "transactionType" = 'PAYMENT_CAPTURED' AND "paymentId" IS NOT NULL
        GROUP BY "paymentId"
      ) t ON t."paymentId" = p.id
      WHERE p."paymentStatus" IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
        AND p."capturedAmountPaise" <> COALESCE(t.txn_sum, 0)
      LIMIT 20
    `,
    // 2. Payment.refundedAmountPaise vs SUM(PROCESSED Refund rows)
    prisma.$queryRaw<MismatchRow[]>`
      SELECT p."paymentNumber" AS ref_number
      FROM "Payment" p
      LEFT JOIN (
        SELECT "paymentId", COALESCE(SUM("amountPaise"), 0) AS rfd_sum
        FROM "Refund"
        WHERE "refundStatus" = 'PROCESSED'
        GROUP BY "paymentId"
      ) r ON r."paymentId" = p.id
      WHERE p."refundedAmountPaise" <> COALESCE(r.rfd_sum, 0)
      LIMIT 20
    `,
    // 3. FarmerSettlement.netAmountPaise vs SUM(SettlementLineItem.signedAmountPaise)
    prisma.$queryRaw<MismatchRow[]>`
      SELECT s."settlementNumber" AS ref_number
      FROM "FarmerSettlement" s
      LEFT JOIN (
        SELECT "settlementId", COALESCE(SUM("signedAmountPaise"), 0) AS li_sum
        FROM "SettlementLineItem"
        GROUP BY "settlementId"
      ) li ON li."settlementId" = s.id
      WHERE s."netAmountPaise" <> COALESCE(li.li_sum, 0)
      LIMIT 20
    `,
    // 4. COMPLETED FarmerSettlement.netAmountPaise vs SUM(SETTLEMENT_COMPLETED transactions)
    prisma.$queryRaw<MismatchRow[]>`
      SELECT s."settlementNumber" AS ref_number
      FROM "FarmerSettlement" s
      LEFT JOIN (
        SELECT "settlementId", COALESCE(SUM("amountPaise"), 0) AS txn_sum
        FROM "PaymentTransaction"
        WHERE "transactionType" = 'SETTLEMENT_COMPLETED' AND "settlementId" IS NOT NULL
        GROUP BY "settlementId"
      ) t ON t."settlementId" = s.id
      WHERE s."settlementStatus" = 'COMPLETED'
        AND s."netAmountPaise" <> COALESCE(t.txn_sum, 0)
      LIMIT 20
    `,
  ]);

  const buildCheck = (
    checkCode: string,
    label: string,
    rows: MismatchRow[],
    investigationPath: string
  ) => ({
    checkCode,
    label,
    status: rows.length === 0 ? ("MATCH" as const) : ("DISCREPANCY_DETECTED" as const),
    discrepancyCount: rows.length,
    affectedReferences: rows.map((r) => r.ref_number),
    investigationPath,
  });

  return [
    buildCheck(
      "PAYMENT_CAPTURE_LEDGER_CHECK",
      "Payment captured totals vs PAYMENT_CAPTURED ledger transactions",
      captureMismatch,
      "/dashboard/admin/reconciliation"
    ),
    buildCheck(
      "REFUND_TOTALS_SYNC_CHECK",
      "Payment refunded totals vs PROCESSED Refund entries",
      refundMismatch,
      "/dashboard/admin/refunds"
    ),
    buildCheck(
      "SETTLEMENT_LINE_ITEM_CHECK",
      "Settlement net payout totals vs itemized SettlementLineItem sums",
      settlementLineMismatch,
      "/dashboard/admin/settlements"
    ),
    buildCheck(
      "PAYOUT_COMPLETED_LEDGER_CHECK",
      "Completed payout amounts vs SETTLEMENT_COMPLETED transactions",
      payoutTxnMismatch,
      "/dashboard/admin/settlements"
    ),
  ];
}

export async function getFinancialExceptionsAndMonitoring() {
  const [
    pendingPayments,
    reconReviewPayments,
    webhookPermanentFailed,
    webhookRetryableFailed,
    refundsPendingApproval,
    refundsProcessing,
    refundsReviewOrFailed,
    settlementsPendingApproval,
    settlementsOnHold,
    payoutsProcessing,
    payoutsFailed,
    payoutsReconFailed,
    pendingBankAccounts,
    recentAdjustments,
    consistencyChecks,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: { paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED] } },
      include: { purchaseOrder: { select: { orderNumber: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.payment.findMany({
      where: {
        lastReconciliationResult: { in: ["NEEDS_REVIEW", "RECONCILIATION_ERROR"] },
      },
      include: { purchaseOrder: { select: { orderNumber: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.paymentWebhookEvent.findMany({
      where: { processingStatus: WebhookProcessingStatus.FAILED, isRetryable: false },
      orderBy: { receivedAt: "desc" },
      take: 20,
    }),
    prisma.paymentWebhookEvent.findMany({
      where: {
        processingStatus: WebhookProcessingStatus.FAILED,
        isRetryable: true,
        signatureVerified: true,
      },
      orderBy: { receivedAt: "desc" },
      take: 20,
    }),
    prisma.refund.findMany({
      where: { refundStatus: RefundStatus.PENDING_APPROVAL },
      include: { purchaseOrder: { select: { orderNumber: true } } },
      orderBy: { requestedAt: "asc" },
      take: 20,
    }),
    prisma.refund.findMany({
      where: { refundStatus: RefundStatus.PROCESSING },
      include: { purchaseOrder: { select: { orderNumber: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.refund.findMany({
      where: {
        OR: [
          { refundStatus: RefundStatus.FAILED },
          { lastReconciliationResult: { in: ["NEEDS_REVIEW", "RECONCILIATION_ERROR"] } },
        ],
      },
      include: { purchaseOrder: { select: { orderNumber: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.farmerSettlement.findMany({
      where: { settlementStatus: SettlementStatus.PENDING },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    prisma.farmerSettlement.findMany({
      where: { settlementStatus: SettlementStatus.ON_HOLD },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.farmerSettlement.findMany({
      where: { settlementStatus: SettlementStatus.PROCESSING },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.farmerSettlement.findMany({
      where: { settlementStatus: SettlementStatus.FAILED },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.farmerSettlement.findMany({
      where: {
        lastReconciliationResult: { in: ["NEEDS_REVIEW", "RECONCILIATION_ERROR"] },
      },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.farmerBankAccount.findMany({
      where: { verificationStatus: VerificationStatus.PENDING },
      include: { farmerProfile: { select: { farmOrFpoName: true } } },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    prisma.financialAdjustment.findMany({
      include: {
        farmerProfile: { select: { farmOrFpoName: true } },
        purchaseOrder: { select: { orderNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    runReadOnlyConsistencyChecks(),
  ]);

  type ExceptionRow = {
    category: string;
    referenceId: string;
    entityReference: string;
    status: string;
    amountPaise: string | null;
    updatedAt: Date;
    failureCategory: string;
    recommendedAction: string;
    managementPath: string;
  };

  const items: ExceptionRow[] = [];

  for (const p of pendingPayments) {
    items.push({
      category: "PAYMENT_PENDING_VERIFICATION",
      referenceId: p.paymentNumber,
      entityReference: p.purchaseOrder.orderNumber,
      status: p.paymentStatus,
      amountPaise: p.expectedAmountPaise.toString(),
      updatedAt: p.updatedAt,
      failureCategory: "AWAITING_CAPTURE_CONFIRMATION",
      recommendedAction: "Run Payment Reconciliation Batch",
      managementPath: "/dashboard/admin/reconciliation",
    });
  }
  for (const p of reconReviewPayments) {
    items.push({
      category: "PAYMENT_RECONCILIATION_REQUIRED",
      referenceId: p.paymentNumber,
      entityReference: p.purchaseOrder.orderNumber,
      status: p.paymentStatus,
      amountPaise: p.expectedAmountPaise.toString(),
      updatedAt: p.updatedAt,
      failureCategory: p.lastReconciliationResult ?? "RECONCILIATION_ERROR",
      recommendedAction: "Inspect mismatch in Payment Reconciliation console",
      managementPath: "/dashboard/admin/reconciliation",
    });
  }
  for (const w of webhookPermanentFailed) {
    items.push({
      category: "WEBHOOK_PROCESSING_FAILURE",
      referenceId: w.gatewayEventId,
      entityReference: w.eventType,
      status: w.processingStatus,
      amountPaise: null,
      updatedAt: w.receivedAt,
      failureCategory: "PERMANENT_WEBHOOK_ERROR",
      recommendedAction: "Inspect sanitized error message on Reconciliation Console",
      managementPath: "/dashboard/admin/reconciliation",
    });
  }
  for (const w of webhookRetryableFailed) {
    items.push({
      category: "WEBHOOK_AWAITING_RETRY",
      referenceId: w.gatewayEventId,
      entityReference: w.eventType,
      status: w.processingStatus,
      amountPaise: null,
      updatedAt: w.receivedAt,
      failureCategory: "TRANSIENT_WEBHOOK_FAILURE",
      recommendedAction: "Trigger Retry Failed Webhooks on Reconciliation Console",
      managementPath: "/dashboard/admin/reconciliation",
    });
  }
  for (const r of refundsPendingApproval) {
    items.push({
      category: "REFUND_AWAITING_APPROVAL",
      referenceId: r.refundNumber,
      entityReference: r.purchaseOrder.orderNumber,
      status: r.refundStatus,
      amountPaise: r.amountPaise.toString(),
      updatedAt: r.requestedAt,
      failureCategory: "PENDING_ADMIN_DECISION",
      recommendedAction: "Review and approve or reject refund request",
      managementPath: "/dashboard/admin/refunds",
    });
  }
  for (const r of refundsProcessing) {
    items.push({
      category: "REFUND_STUCK_PROCESSING",
      referenceId: r.refundNumber,
      entityReference: r.purchaseOrder.orderNumber,
      status: r.refundStatus,
      amountPaise: r.amountPaise.toString(),
      updatedAt: r.updatedAt,
      failureCategory: r.failureCode ?? "GATEWAY_PENDING_OR_TIMEOUT",
      recommendedAction: "Run Refund Reconciliation before retrying execution",
      managementPath: "/dashboard/admin/refunds",
    });
  }
  for (const r of refundsReviewOrFailed) {
    items.push({
      category: "REFUND_REQUIRES_REVIEW",
      referenceId: r.refundNumber,
      entityReference: r.purchaseOrder.orderNumber,
      status: r.refundStatus,
      amountPaise: r.amountPaise.toString(),
      updatedAt: r.updatedAt,
      failureCategory: r.lastReconciliationResult ?? r.failureCode ?? "GATEWAY_FAILED",
      recommendedAction: "Investigate failed/mismatched refund and retry or reject",
      managementPath: "/dashboard/admin/refunds",
    });
  }
  for (const s of settlementsPendingApproval) {
    items.push({
      category: "SETTLEMENT_AWAITING_APPROVAL",
      referenceId: s.settlementNumber,
      entityReference: s.farmerProfile.farmOrFpoName,
      status: s.settlementStatus,
      amountPaise: s.netAmountPaise.toString(),
      updatedAt: s.createdAt,
      failureCategory: "PENDING_ADMIN_APPROVAL",
      recommendedAction: "Review line items and approve or hold settlement",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const s of settlementsOnHold) {
    items.push({
      category: "SETTLEMENT_ON_HOLD",
      referenceId: s.settlementNumber,
      entityReference: s.farmerProfile.farmOrFpoName,
      status: s.settlementStatus,
      amountPaise: s.netAmountPaise.toString(),
      updatedAt: s.updatedAt,
      failureCategory: "ADMIN_HOLD",
      recommendedAction: "Verify dispute/compliance clearance and release hold",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const s of payoutsProcessing) {
    items.push({
      category: "PAYOUT_STUCK_PROCESSING",
      referenceId: s.settlementNumber,
      entityReference: s.farmerProfile.farmOrFpoName,
      status: s.settlementStatus,
      amountPaise: s.netAmountPaise.toString(),
      updatedAt: s.updatedAt,
      failureCategory: s.failureCode ?? "AWAITING_PROVIDER_CONFIRMATION",
      recommendedAction: "Reconcile payout status before any retry",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const s of payoutsFailed) {
    items.push({
      category: "PAYOUT_FAILED",
      referenceId: s.settlementNumber,
      entityReference: s.farmerProfile.farmOrFpoName,
      status: s.settlementStatus,
      amountPaise: s.netAmountPaise.toString(),
      updatedAt: s.updatedAt,
      failureCategory: s.failureCode ?? "PAYOUT_GATEWAY_FAILURE",
      recommendedAction: "Check bank verification and retry with persisted idempotency key",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const s of payoutsReconFailed) {
    items.push({
      category: "PAYOUT_RECONCILIATION_FAILURE",
      referenceId: s.settlementNumber,
      entityReference: s.farmerProfile.farmOrFpoName,
      status: s.settlementStatus,
      amountPaise: s.netAmountPaise.toString(),
      updatedAt: s.updatedAt,
      failureCategory: s.lastReconciliationResult ?? "RECONCILIATION_ERROR",
      recommendedAction: "Review gateway payout discrepancy on Settlements Console",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const b of pendingBankAccounts) {
    items.push({
      category: "BANK_ACCOUNT_PENDING_VERIFICATION",
      referenceId: `XXXXXX${b.accountNumberLast4}`,
      entityReference: b.farmerProfile.farmOrFpoName,
      status: b.verificationStatus,
      amountPaise: null,
      updatedAt: b.createdAt,
      failureCategory: "BANK_KYC_REVIEW_REQUIRED",
      recommendedAction: "Verify bank IFSC & cancelled cheque on Settlements Console",
      managementPath: "/dashboard/admin/settlements",
    });
  }
  for (const adj of recentAdjustments) {
    items.push({
      category: "FINANCIAL_ADJUSTMENT_LOG",
      referenceId: adj.adjustmentNumber,
      entityReference: adj.purchaseOrder?.orderNumber ?? adj.farmerProfile.farmOrFpoName,
      status: adj.approvedAt ? "APPROVED" : "PENDING",
      amountPaise: adj.amountPaise.toString(),
      updatedAt: adj.createdAt,
      failureCategory: adj.isCredit ? "CREDIT_ADJUSTMENT" : "DEBIT_ADJUSTMENT",
      recommendedAction: "Audit adjustment reason against settlement ledger",
      managementPath: "/dashboard/admin/settlements",
    });
  }

  return {
    counts: {
      pendingPayments: pendingPayments.length,
      reconReviewPayments: reconReviewPayments.length,
      webhookPermanentFailed: webhookPermanentFailed.length,
      webhookRetryableFailed: webhookRetryableFailed.length,
      refundsPendingApproval: refundsPendingApproval.length,
      refundsProcessing: refundsProcessing.length,
      refundsReviewOrFailed: refundsReviewOrFailed.length,
      settlementsPendingApproval: settlementsPendingApproval.length,
      settlementsOnHold: settlementsOnHold.length,
      payoutsProcessing: payoutsProcessing.length,
      payoutsFailed: payoutsFailed.length,
      payoutsReconFailed: payoutsReconFailed.length,
      pendingBankAccounts: pendingBankAccounts.length,
      recentAdjustments: recentAdjustments.length,
    },
    consistencyChecks,
    exceptions: items,
  };
}

export async function listFinancePayments(
  range: ResolvedISTDateRange,
  statusRaw?: string,
  page = 1,
  limit = 20
) {
  const status = parseOptionalPaymentStatus(statusRaw);
  const where: Prisma.PaymentWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
    ...(status ? { paymentStatus: status } : {}),
  };
  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      include: {
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            buyerProfile: { select: { organizationName: true } },
            farmerProfile: { select: { farmOrFpoName: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    payments: rows.map((p) => ({
      id: p.id,
      paymentNumber: p.paymentNumber,
      orderId: p.purchaseOrder.id,
      orderNumber: p.purchaseOrder.orderNumber,
      buyerOrganizationName: p.purchaseOrder.buyerProfile.organizationName,
      farmerOrFpoName: p.purchaseOrder.farmerProfile.farmOrFpoName,
      expectedAmountPaise: p.expectedAmountPaise.toString(),
      capturedAmountPaise: p.capturedAmountPaise.toString(),
      refundedAmountPaise: p.refundedAmountPaise.toString(),
      currency: p.currency,
      paymentStatus: p.paymentStatus,
      paymentMethod: p.paymentMethod,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function listFinanceRefunds(
  range: ResolvedISTDateRange,
  statusRaw?: string,
  page = 1,
  limit = 20
) {
  const status = parseOptionalRefundStatus(statusRaw);
  const where: Prisma.RefundWhereInput = {
    requestedAt: { gte: range.from, lte: range.to },
    ...(status ? { refundStatus: status } : {}),
  };
  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.refund.count({ where }),
    prisma.refund.findMany({
      where,
      include: {
        payment: { select: { paymentNumber: true } },
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            buyerProfile: { select: { organizationName: true } },
          },
        },
      },
      orderBy: { requestedAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    refunds: rows.map((r) => ({
      id: r.id,
      refundNumber: r.refundNumber,
      paymentNumber: r.payment.paymentNumber,
      orderId: r.purchaseOrder.id,
      orderNumber: r.purchaseOrder.orderNumber,
      buyerOrganizationName: r.purchaseOrder.buyerProfile.organizationName,
      amountPaise: r.amountPaise.toString(),
      currency: r.currency,
      refundStatus: r.refundStatus,
      gatewayRefundId: r.gatewayRefundId,
      reason: r.reason,
      requestedAt: r.requestedAt,
      processedAt: r.processedAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function listFinanceEarnings(
  range: ResolvedISTDateRange,
  statusRaw?: string,
  page = 1,
  limit = 20
) {
  const eligibilityStatus = parseOptionalEarningStatus(statusRaw);
  const where: Prisma.FarmerEarningWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
    ...(eligibilityStatus ? { eligibilityStatus } : {}),
  };
  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.farmerEarning.count({ where }),
    prisma.farmerEarning.findMany({
      where,
      include: {
        farmerProfile: { select: { farmOrFpoName: true } },
        purchaseOrder: { select: { id: true, orderNumber: true } },
        settlement: { select: { id: true, settlementNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    earnings: rows.map((e) => ({
      id: e.id,
      earningNumber: e.earningNumber,
      entryType: e.entryType,
      farmerOrFpoName: e.farmerProfile.farmOrFpoName,
      orderId: e.purchaseOrder.id,
      orderNumber: e.purchaseOrder.orderNumber,
      grossAmountPaise: e.grossAmountPaise.toString(),
      refundDeductionPaise: e.refundDeductionPaise.toString(),
      platformFeePaise: e.platformFeePaise.toString(),
      otherDeductionsPaise: e.otherDeductionsPaise.toString(),
      netPayablePaise: e.netPayablePaise.toString(),
      feePolicyStatus: e.feePolicyStatus,
      currency: e.currency,
      eligibilityStatus: e.eligibilityStatus,
      settlementNumber: e.settlement?.settlementNumber ?? null,
      createdAt: e.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function listFinanceSettlements(
  range: ResolvedISTDateRange,
  statusRaw?: string,
  page = 1,
  limit = 20
) {
  const settlementStatus = parseOptionalSettlementStatus(statusRaw);
  const where: Prisma.FarmerSettlementWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
    ...(settlementStatus ? { settlementStatus } : {}),
  };
  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.farmerSettlement.count({ where }),
    prisma.farmerSettlement.findMany({
      where,
      include: {
        farmerProfile: { select: { farmOrFpoName: true } },
        bankAccount: { select: { bankName: true, ifscCode: true, accountNumberLast4: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    settlements: rows.map((s) => ({
      id: s.id,
      settlementNumber: s.settlementNumber,
      farmerOrFpoName: s.farmerProfile.farmOrFpoName,
      maskedBank: s.bankAccount
        ? `${s.bankAccount.bankName} (XXXXXX${s.bankAccount.accountNumberLast4} / ${s.bankAccount.ifscCode})`
        : null,
      grossAmountPaise: s.grossAmountPaise.toString(),
      platformFeePaise: s.platformFeePaise.toString(),
      deductionsPaise: s.deductionsPaise.toString(),
      netAmountPaise: s.netAmountPaise.toString(),
      currency: s.currency,
      settlementStatus: s.settlementStatus,
      payoutReference: s.payoutReference,
      utrNumber: s.utrNumber,
      createdAt: s.createdAt,
      completedAt: s.completedAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function listFinanceTransactions(
  range: ResolvedISTDateRange,
  transactionType?: PaymentTransactionType,
  page = 1,
  limit = 20
) {
  const where: Prisma.PaymentTransactionWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
    ...(transactionType ? { transactionType } : {}),
  };
  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.paymentTransaction.count({ where }),
    prisma.paymentTransaction.findMany({
      where,
      include: {
        payment: { select: { paymentNumber: true } },
        refund: { select: { refundNumber: true } },
        settlement: { select: { settlementNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    transactions: rows.map((t) => ({
      id: t.id,
      transactionNumber: t.transactionNumber,
      transactionType: t.transactionType,
      referenceNumber:
        t.settlement?.settlementNumber ??
        t.refund?.refundNumber ??
        t.payment?.paymentNumber ??
        "—",
      amountPaise: t.amountPaise.toString(),
      currency: t.currency,
      gatewayRef: t.gatewayRef,
      remarks: t.remarks,
      createdAt: t.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function exportFinancialCsvReport(
  adminUserId: string,
  range: ResolvedISTDateRange,
  reportType: FinanceReportType,
  statusRaw?: string,
  limit = 500
) {
  const generatedAtIST = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date());
  const dateWindow = `${range.fromDateIST} to ${range.toDateIST} (Asia/Kolkata)`;
  const boundedLimit = Math.min(1000, Math.max(1, limit));

  let csv = "";
  let rowCount = 0;

  if (reportType === "payments") {
    const res = await listFinancePayments(range, statusRaw, 1, boundedLimit);
    rowCount = res.payments.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "PaymentNumber",
        "OrderNumber",
        "BuyerOrganization",
        "FarmerOrFPO",
        "Status",
        "ExpectedPaise",
        "ExpectedINR",
        "CapturedPaise",
        "CapturedINR",
        "RefundedPaise",
        "RefundedINR",
        "Method",
        "PaidAtUTC",
        "CreatedAtUTC",
      ],
      res.payments.map((p) => [
        "OPERATIONAL_PAYMENT_COLLECTION_REPORT",
        dateWindow,
        generatedAtIST,
        p.currency,
        p.paymentNumber,
        p.orderNumber,
        p.buyerOrganizationName,
        p.farmerOrFpoName,
        p.paymentStatus,
        p.expectedAmountPaise,
        paiseToInrString(BigInt(p.expectedAmountPaise)),
        p.capturedAmountPaise,
        paiseToInrString(BigInt(p.capturedAmountPaise)),
        p.refundedAmountPaise,
        paiseToInrString(BigInt(p.refundedAmountPaise)),
        p.paymentMethod ?? "",
        p.paidAt?.toISOString() ?? "",
        p.createdAt.toISOString(),
      ])
    );
  } else if (reportType === "refunds") {
    const res = await listFinanceRefunds(range, statusRaw, 1, boundedLimit);
    rowCount = res.refunds.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "RefundNumber",
        "PaymentNumber",
        "OrderNumber",
        "BuyerOrganization",
        "Status",
        "AmountPaise",
        "AmountINR",
        "GatewayRefundID",
        "Reason",
        "RequestedAtUTC",
        "ProcessedAtUTC",
      ],
      res.refunds.map((r) => [
        "OPERATIONAL_REFUND_REPORT",
        dateWindow,
        generatedAtIST,
        r.currency,
        r.refundNumber,
        r.paymentNumber,
        r.orderNumber,
        r.buyerOrganizationName,
        r.refundStatus,
        r.amountPaise,
        paiseToInrString(BigInt(r.amountPaise)),
        r.gatewayRefundId ?? "",
        r.reason,
        r.requestedAt.toISOString(),
        r.processedAt?.toISOString() ?? "",
      ])
    );
  } else if (reportType === "earnings") {
    const res = await listFinanceEarnings(range, statusRaw, 1, boundedLimit);
    rowCount = res.earnings.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "EarningNumber",
        "EntryType",
        "FarmerOrFPO",
        "OrderNumber",
        "EligibilityStatus",
        "FeePolicyStatus",
        "GrossPaise",
        "RefundDeductionPaise",
        "PlatformFeePaise",
        "OtherDeductionsPaise",
        "NetPayablePaise",
        "NetPayableINR",
        "SettlementNumber",
        "CreatedAtUTC",
      ],
      res.earnings.map((e) => [
        "OPERATIONAL_FARMER_EARNINGS_REPORT",
        dateWindow,
        generatedAtIST,
        e.currency,
        e.earningNumber,
        e.entryType,
        e.farmerOrFpoName,
        e.orderNumber,
        e.eligibilityStatus,
        e.feePolicyStatus,
        e.grossAmountPaise,
        e.refundDeductionPaise,
        e.platformFeePaise,
        e.otherDeductionsPaise,
        e.netPayablePaise,
        paiseToInrString(BigInt(e.netPayablePaise)),
        e.settlementNumber ?? "",
        e.createdAt.toISOString(),
      ])
    );
  } else if (reportType === "settlements") {
    const res = await listFinanceSettlements(range, statusRaw, 1, boundedLimit);
    rowCount = res.settlements.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "SettlementNumber",
        "FarmerOrFPO",
        "MaskedBeneficiary",
        "Status",
        "GrossPaise",
        "PlatformFeePaise",
        "DeductionsPaise",
        "NetAmountPaise",
        "NetAmountINR",
        "PayoutReference",
        "UTR",
        "CreatedAtUTC",
        "CompletedAtUTC",
      ],
      res.settlements.map((s) => [
        "OPERATIONAL_SETTLEMENT_REPORT",
        dateWindow,
        generatedAtIST,
        s.currency,
        s.settlementNumber,
        s.farmerOrFpoName,
        s.maskedBank ?? "",
        s.settlementStatus,
        s.grossAmountPaise,
        s.platformFeePaise,
        s.deductionsPaise,
        s.netAmountPaise,
        paiseToInrString(BigInt(s.netAmountPaise)),
        s.payoutReference ?? "",
        s.utrNumber ?? "",
        s.createdAt.toISOString(),
        s.completedAt?.toISOString() ?? "",
      ])
    );
  } else if (reportType === "platform_fees") {
    const res = await listFinanceEarnings(range, statusRaw, 1, boundedLimit);
    const feePolicy = getFeePolicyMetadata();
    rowCount = res.earnings.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "FeePolicyStatus",
        "ConfiguredFeeBPS",
        "EarningNumber",
        "OrderNumber",
        "EligibilityStatus",
        "GrossPaise",
        "RecordedPlatformFeePaise",
        "RecordedPlatformFeeINR",
      ],
      res.earnings.map((e) => [
        "OPERATIONAL_PLATFORM_FEE_REPORT",
        dateWindow,
        generatedAtIST,
        e.currency,
        feePolicy.feePolicyStatus,
        feePolicy.platformFeeBps,
        e.earningNumber,
        e.orderNumber,
        e.eligibilityStatus,
        e.grossAmountPaise,
        e.platformFeePaise,
        paiseToInrString(BigInt(e.platformFeePaise)),
      ])
    );
  } else {
    const ex = await getFinancialExceptionsAndMonitoring();
    const boundedEx = ex.exceptions.slice(0, boundedLimit);
    rowCount = boundedEx.length;
    csv = buildCsvDocument(
      [
        "ReportType",
        "DateRangeIST",
        "GeneratedAtIST",
        "Currency",
        "ExceptionCategory",
        "ReferenceID",
        "EntityReference",
        "Status",
        "AmountPaise",
        "FailureCategory",
        "RecommendedAction",
        "UpdatedAtUTC",
      ],
      boundedEx.map((item) => [
        "OPERATIONAL_FINANCIAL_EXCEPTIONS_REPORT",
        dateWindow,
        generatedAtIST,
        "INR",
        item.category,
        item.referenceId,
        item.entityReference,
        item.status,
        item.amountPaise ?? "",
        item.failureCategory,
        item.recommendedAction,
        item.updatedAt.toISOString(),
      ])
    );
  }

  await prisma.auditLog.create({
    data: {
      actorId: adminUserId,
      action: "FINANCE_CSV_REPORT_EXPORTED",
      resource: "FinanceReport",
      metadata: {
        reportType,
        fromDateIST: range.fromDateIST,
        toDateIST: range.toDateIST,
        statusFilter: statusRaw ?? null,
        rowCount,
      },
    },
  });

  return {
    filename: `milletconnect-${reportType}-${range.fromDateIST}-to-${range.toDateIST}.csv`,
    csv,
    rowCount,
    dateRange: range,
  };
}
