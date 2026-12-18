"use client";

import React, { useState } from "react";
import { BarChart3 } from "lucide-react";
import { formatPaiseINR } from "@/lib/formatters";
import type {
  FinancialAnalyticsOverview,
  FinancialTrendBucket,
} from "@/types/auth";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/StateViews";

interface FinanceChartsProps {
  overview: FinancialAnalyticsOverview;
  series: FinancialTrendBucket[];
  granularity: "daily" | "monthly";
}

function toSafeInrNumber(paise: string): number {
  return Number(paise) / 100;
}

function formatCompactINR(inr: number): string {
  if (inr === 0) return "₹0";
  if (inr >= 100000) return `₹${(inr / 100000).toFixed(1)}L`;
  if (inr >= 1000) return `₹${(inr / 1000).toFixed(1)}k`;
  return `₹${Math.round(inr)}`;
}

export function FinanceCharts({
  overview,
  series,
  granularity,
}: FinanceChartsProps) {
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);

  const paymentValues = series.map((s) => ({
    bucket: s.bucket,
    captured: toSafeInrNumber(s.capturedPaise),
    failed: toSafeInrNumber(s.failedPaise),
    capturedPaise: s.capturedPaise,
    failedPaise: s.failedPaise,
    capturedCount: s.capturedCount,
    failedCount: s.failedCount,
  }));

  const settlementValues = series.map((s) => ({
    bucket: s.bucket,
    earnings: toSafeInrNumber(s.farmerEarningsNetPaise),
    settled: toSafeInrNumber(s.settlementsCompletedPaise),
    refunds: toSafeInrNumber(s.refundProcessedPaise),
    fees: toSafeInrNumber(s.platformFeesRecordedPaise),
    earningsPaise: s.farmerEarningsNetPaise,
    settledPaise: s.settlementsCompletedPaise,
    refundsPaise: s.refundProcessedPaise,
    feesPaise: s.platformFeesRecordedPaise,
  }));

  const maxPayVal = Math.max(
    100,
    ...paymentValues.flatMap((v) => [v.captured, v.failed])
  );
  const maxFlowVal = Math.max(
    100,
    ...settlementValues.flatMap((v) => [v.earnings, v.settled, v.refunds, v.fees])
  );

  const visiblePaySeries = paymentValues.slice(-14);
  const visibleFlowSeries = settlementValues.slice(-14);
  const activePayHover = visiblePaySeries.find((b) => b.bucket === hoveredBucket);
  const activeFlowHover = visibleFlowSeries.find((b) => b.bucket === hoveredBucket);

  const paymentStatusRows = Object.entries(overview.paymentCollection.statusBreakdown);
  const totalPayCount = Math.max(1, overview.paymentCollection.initiatedCount);

  const settlementStatusRows = Object.entries(overview.settlements.statusBreakdown);
  const totalSettleCount = Math.max(1, overview.settlements.createdCount);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Chart 1: Captured Payments vs Failed Attempts */}
        <Card>
          <CardHeader
            title={`Collections vs Failed Attempts (${granularity === "monthly" ? "Monthly" : "Daily"} IST)`}
            description="Zero-baseline comparison of authoritative captured collections and failed attempts"
            action={
              <div className="flex items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#276749]" />
                  Captured
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#C05621]" />
                  Failed
                </span>
              </div>
            }
          />
          <CardContent>
            {visiblePaySeries.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title="No payment activity in range"
                description="Select another Asia/Kolkata date range or complete buyer checkouts to view payment trends."
              />
            ) : (
              <div className="space-y-3">
                <div className="min-h-[28px] rounded-md border border-[#E8F3E9] bg-[#FAF8F0] px-3 py-1.5 text-xs text-[#24352C]">
                  {activePayHover ? (
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{activePayHover.bucket}</strong>
                      <span>
                        Captured: {formatPaiseINR(activePayHover.capturedPaise)} ({activePayHover.capturedCount}) · Failed:{" "}
                        {formatPaiseINR(activePayHover.failedPaise)} ({activePayHover.failedCount})
                      </span>
                    </span>
                  ) : (
                    <span className="text-[#718078]">Hover or tap any bar group to inspect exact IST day/month INR totals.</span>
                  )}
                </div>

                <svg
                  viewBox="0 0 640 210"
                  className="h-52 w-full"
                  role="img"
                  aria-label="Payment collections and failed attempts chart"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = 175 - ratio * 145;
                    const labelVal = maxPayVal * ratio;
                    return (
                      <g key={ratio}>
                        <line x1="56" x2="625" y1={y} y2={y} stroke="#E2E8E4" strokeDasharray={ratio === 0 ? undefined : "3 3"} />
                        <text x="50" y={y + 3} textAnchor="end" fontSize="10" fill="#718078">
                          {formatCompactINR(labelVal)}
                        </text>
                      </g>
                    );
                  })}

                  {visiblePaySeries.map((pt, idx) => {
                    const groupWidth = (625 - 64) / visiblePaySeries.length;
                    const barW = Math.min(18, Math.max(6, groupWidth * 0.34));
                    const centerX = 64 + idx * groupWidth + groupWidth / 2;
                    const capH = Math.max(pt.captured > 0 ? 3 : 0, (pt.captured / maxPayVal) * 145);
                    const failH = Math.max(pt.failed > 0 ? 3 : 0, (pt.failed / maxPayVal) * 145);

                    return (
                      <g
                        key={pt.bucket}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredBucket(pt.bucket)}
                        onMouseLeave={() => setHoveredBucket(null)}
                        onClick={() => setHoveredBucket(pt.bucket)}
                      >
                        <rect
                          x={centerX - barW - 1.5}
                          y={175 - capH}
                          width={barW}
                          height={capH}
                          rx="2"
                          fill="#276749"
                        />
                        <rect
                          x={centerX + 1.5}
                          y={175 - failH}
                          width={barW}
                          height={failH}
                          rx="2"
                          fill="#C05621"
                        />
                        <text x={centerX} y="195" textAnchor="middle" fontSize="9.5" fill="#4A5A51">
                          {pt.bucket.length > 7 ? pt.bucket.slice(5) : pt.bucket}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Chart 2: Farmer Earnings vs Settlements, Refunds & Recorded Fees */}
        <Card>
          <CardHeader
            title="Earnings, Settlements, Refunds & Fees"
            description="Separate tracking of farmer net earnings, completed payouts, processed refunds, and platform fees"
            action={
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#276749]" />
                  Earnings
                </span>
                <span className="inline-flex items-center gap-1 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#164B35]" />
                  Paid Settlements
                </span>
                <span className="inline-flex items-center gap-1 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#D9A441]" />
                  Refunds
                </span>
                <span className="inline-flex items-center gap-1 text-[#24352C]">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#6B8F7B]" />
                  Fees
                </span>
              </div>
            }
          />
          <CardContent>
            {visibleFlowSeries.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title="No ledger trends in range"
                description="Earnings, completed payouts, and processed refunds appear here when ledger entries occur."
              />
            ) : (
              <div className="space-y-3">
                <div className="min-h-[28px] rounded-md border border-[#E8F3E9] bg-[#FAF8F0] px-3 py-1.5 text-xs text-[#24352C]">
                  {activeFlowHover ? (
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{activeFlowHover.bucket}</strong>
                      <span>
                        Earnings: {formatPaiseINR(activeFlowHover.earningsPaise)} · Paid: {formatPaiseINR(activeFlowHover.settledPaise)} · Refunds:{" "}
                        {formatPaiseINR(activeFlowHover.refundsPaise)} · Fees: {formatPaiseINR(activeFlowHover.feesPaise)}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[#718078]">Hover or tap any bucket to compare farmer proceeds, payouts, refunds, and recorded fees.</span>
                  )}
                </div>

                <svg
                  viewBox="0 0 640 210"
                  className="h-52 w-full"
                  role="img"
                  aria-label="Farmer earnings, completed settlements, refunds, and fees chart"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = 175 - ratio * 145;
                    const labelVal = maxFlowVal * ratio;
                    return (
                      <g key={ratio}>
                        <line x1="56" x2="625" y1={y} y2={y} stroke="#E2E8E4" strokeDasharray={ratio === 0 ? undefined : "3 3"} />
                        <text x="50" y={y + 3} textAnchor="end" fontSize="10" fill="#718078">
                          {formatCompactINR(labelVal)}
                        </text>
                      </g>
                    );
                  })}

                  {visibleFlowSeries.map((pt, idx) => {
                    const groupWidth = (625 - 64) / visibleFlowSeries.length;
                    const barW = Math.min(10, Math.max(4, groupWidth * 0.18));
                    const startX = 64 + idx * groupWidth + (groupWidth - barW * 4 - 4) / 2;

                    const eH = Math.max(pt.earnings > 0 ? 3 : 0, (pt.earnings / maxFlowVal) * 145);
                    const sH = Math.max(pt.settled > 0 ? 3 : 0, (pt.settled / maxFlowVal) * 145);
                    const rH = Math.max(pt.refunds > 0 ? 3 : 0, (pt.refunds / maxFlowVal) * 145);
                    const fH = Math.max(pt.fees > 0 ? 3 : 0, (pt.fees / maxFlowVal) * 145);

                    return (
                      <g
                        key={pt.bucket}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredBucket(pt.bucket)}
                        onMouseLeave={() => setHoveredBucket(null)}
                        onClick={() => setHoveredBucket(pt.bucket)}
                      >
                        <rect x={startX} y={175 - eH} width={barW} height={eH} rx="1.5" fill="#276749" />
                        <rect x={startX + barW + 1} y={175 - sH} width={barW} height={sH} rx="1.5" fill="#164B35" />
                        <rect x={startX + (barW + 1) * 2} y={175 - rH} width={barW} height={rH} rx="1.5" fill="#D9A441" />
                        <rect x={startX + (barW + 1) * 3} y={175 - fH} width={barW} height={fH} rx="1.5" fill="#6B8F7B" />
                        <text
                          x={64 + idx * groupWidth + groupWidth / 2}
                          y="195"
                          textAnchor="middle"
                          fontSize="9.5"
                          fill="#4A5A51"
                        >
                          {pt.bucket.length > 7 ? pt.bucket.slice(5) : pt.bucket}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Status Distributions */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title="Payment Status Distribution" />
          <CardContent>
            {paymentStatusRows.length === 0 ? (
              <p className="text-xs text-[#718078]">No payment records in selected period.</p>
            ) : (
              <div className="space-y-2.5">
                {paymentStatusRows.map(([status, stat]) => {
                  const pct = Math.round((stat.count / totalPayCount) * 100);
                  return (
                    <div key={status} className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-[#24352C]">
                        <span className="font-medium">{status}</span>
                        <span>
                          {stat.count} ({pct}%) · {formatPaiseINR(stat.amountPaise)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8F3E9]">
                        <div
                          className={`h-full rounded-full ${
                            status === "FAILED"
                              ? "bg-[#C05621]"
                              : status === "CAPTURED"
                                ? "bg-[#276749]"
                                : "bg-[#D9A441]"
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Settlement Status Distribution" />
          <CardContent>
            {settlementStatusRows.length === 0 ? (
              <p className="text-xs text-[#718078]">No settlement records in selected period.</p>
            ) : (
              <div className="space-y-2.5">
                {settlementStatusRows.map(([status, stat]) => {
                  const pct = Math.round((stat.count / totalSettleCount) * 100);
                  return (
                    <div key={status} className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-[#24352C]">
                        <span className="font-medium">{status}</span>
                        <span>
                          {stat.count} ({pct}%) · {formatPaiseINR(stat.amountPaise)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8F3E9]">
                        <div
                          className={`h-full rounded-full ${
                            status === "COMPLETED"
                              ? "bg-[#164B35]"
                              : status === "FAILED"
                                ? "bg-[#C05621]"
                                : "bg-[#276749]"
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
