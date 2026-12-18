"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  Handshake,
  IndianRupee,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  apiFetch,
  ApiClientError,
  getAccessToken,
  refreshAuthSession,
} from "@/lib/api";
import { formatISTDate, formatPaiseINR } from "@/lib/formatters";
import { getAdminNav } from "@/lib/role-nav";
import type {
  FinanceDatePreset,
  FinanceReportType,
  FinancialAnalyticsOverview,
  FinancialExceptionsData,
  FinancialTrendsData,
} from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { FinanceCharts } from "@/components/finance/FinanceCharts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

type LedgerTab = "payments" | "refunds" | "earnings" | "settlements" | "transactions";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

interface FinanceListResponse {
  payments?: Array<{
    id: string;
    paymentNumber: string;
    orderNumber: string;
    buyerOrganizationName: string;
    farmerOrFpoName: string;
    expectedAmountPaise: string;
    capturedAmountPaise: string;
    refundedAmountPaise: string;
    paymentStatus: string;
    paymentMethod: string | null;
    createdAt: string;
  }>;
  refunds?: Array<{
    id: string;
    refundNumber: string;
    paymentNumber: string;
    orderNumber: string;
    buyerOrganizationName: string;
    amountPaise: string;
    refundStatus: string;
    reason: string;
    requestedAt: string;
  }>;
  earnings?: Array<{
    id: string;
    orderNumber: string;
    farmerOrFpoName: string;
    grossAmountPaise: string;
    platformFeePaise: string;
    refundDeductionPaise: string;
    otherDeductionsPaise: string;
    netPayablePaise: string;
    eligibilityStatus: string;
    createdAt: string;
  }>;
  settlements?: Array<{
    id: string;
    settlementNumber: string;
    farmerOrFpoName: string;
    maskedBank: string | null;
    grossAmountPaise: string;
    platformFeePaise: string;
    deductionsPaise: string;
    netAmountPaise: string;
    settlementStatus: string;
    utrNumber: string | null;
    createdAt: string;
  }>;
  transactions?: Array<{
    id: string;
    transactionNumber: string;
    transactionType: string;
    referenceNumber: string;
    amountPaise: string;
    gatewayRef: string | null;
    remarks: string | null;
    createdAt: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export default function AdminFinancePage() {
  return (
    <RoleGuard allowedRole="ADMIN">
      <AdminFinanceContent />
    </RoleGuard>
  );
}

function AdminFinanceContent() {
  const [preset, setPreset] = useState<FinanceDatePreset>("current_month");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [granularity, setGranularity] = useState<"daily" | "monthly">("daily");
  const [statusFilter, setStatusFilter] = useState("");
  const [activeTab, setActiveTab] = useState<LedgerTab>("payments");
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState<FinancialAnalyticsOverview | null>(null);
  const [trends, setTrends] = useState<FinancialTrendsData | null>(null);
  const [exceptions, setExceptions] = useState<FinancialExceptionsData | null>(null);
  const [ledgerData, setLedgerData] = useState<FinanceListResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [tabLoading, setTabLoading] = useState(false);
  const [exportingType, setExportingType] = useState<FinanceReportType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const buildDateQuery = useCallback(() => {
    const params = new URLSearchParams();
    params.set("preset", preset);
    if (preset === "custom") {
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
    }
    return params;
  }, [preset, fromDate, toDate]);

  const loadAnalytics = useCallback(async () => {
    if (preset === "custom" && (!fromDate || !toDate)) {
      setError("Please select both From Date and To Date for custom range.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const dateQuery = buildDateQuery();
      const trendsQuery = new URLSearchParams(dateQuery);
      trendsQuery.set("granularity", granularity);

      const [ovRes, trRes, exRes] = await Promise.all([
        apiFetch<FinancialAnalyticsOverview>(
          `/admin/finance/overview?${dateQuery.toString()}`
        ),
        apiFetch<FinancialTrendsData>(
          `/admin/finance/trends?${trendsQuery.toString()}`
        ),
        apiFetch<FinancialExceptionsData>("/admin/finance/exceptions"),
      ]);

      setOverview(ovRes.data);
      setTrends(trRes.data);
      setExceptions(exRes.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load financial analytics."
      );
    } finally {
      setLoading(false);
    }
  }, [buildDateQuery, fromDate, granularity, preset, toDate]);

  const loadLedgerTab = useCallback(async () => {
    if (preset === "custom" && (!fromDate || !toDate)) return;

    setTabLoading(true);
    try {
      const params = buildDateQuery();
      params.set("page", String(page));
      params.set("limit", "10");
      if (statusFilter.trim() && activeTab !== "transactions") {
        params.set("status", statusFilter.trim());
      }
      const res = await apiFetch<FinanceListResponse>(
        `/admin/finance/${activeTab}?${params.toString()}`
      );
      setLedgerData(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : `Failed to load ${activeTab} ledger.`
      );
    } finally {
      setTabLoading(false);
    }
  }, [activeTab, buildDateQuery, fromDate, page, preset, statusFilter, toDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    void loadLedgerTab();
  }, [loadLedgerTab]);

  const handleDownloadCsv = async (reportType: FinanceReportType) => {
    setExportingType(reportType);
    setBannerMessage(null);
    setError(null);
    try {
      let token = getAccessToken();
      if (!token) {
        const refreshed = await refreshAuthSession();
        token = refreshed?.accessToken ?? null;
      }
      if (!token) {
        throw new Error("Authentication session expired. Please log in again.");
      }

      const params = buildDateQuery();
      params.set("reportType", reportType);
      params.set("limit", "500");
      if (statusFilter.trim()) {
        params.set("status", statusFilter.trim());
      }

      const res = await fetch(
        `${API_BASE_URL}/admin/finance/reports?${params.toString()}`,
        {
          method: "GET",
          credentials: "include",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!res.ok) {
        throw new Error(`CSV export failed (HTTP ${res.status})`);
      }

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename =
        match?.[1] ?? `milletconnect-${reportType}-report.csv`;

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      setBannerMessage(`Exported ${filename} (audit logged).`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to export financial CSV report."
      );
    } finally {
      setExportingType(null);
    }
  };

  return (
    <DashboardShell
      navItems={getAdminNav("/dashboard/admin/finance")}
      title="Financial Analytics & Operations"
      subtitle="Audit-grade monitoring across buyer payments, refunds, farmer earnings, payouts, and platform fees (INR · Asia/Kolkata)"
    >
      <div className="space-y-6">
        {/* Top Controls Bar */}
        <Card>
          <CardContent className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
              <div>
                <label
                  htmlFor="finance-preset"
                  className="mb-1 block text-xs font-medium text-[#24352C]"
                >
                  Period (Asia/Kolkata)
                </label>
                <select
                  id="finance-preset"
                  value={preset}
                  onChange={(e) => {
                    const next = e.target.value as FinanceDatePreset;
                    setPreset(next);
                    setPage(1);
                    if (next === "12m") setGranularity("monthly");
                    else setGranularity("daily");
                  }}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="current_month">Current Month (IST)</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="90d">Last 90 Days</option>
                  <option value="12m">Last 12 Months</option>
                  <option value="custom">Custom Range</option>
                </select>
              </div>

              {preset === "custom" && (
                <>
                  <div>
                    <label
                      htmlFor="finance-from"
                      className="mb-1 block text-xs font-medium text-[#24352C]"
                    >
                      From Date
                    </label>
                    <input
                      id="finance-from"
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="rounded-lg border border-millet-border bg-white px-3 py-1.5 text-sm text-millet-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="finance-to"
                      className="mb-1 block text-xs font-medium text-[#24352C]"
                    >
                      To Date
                    </label>
                    <input
                      id="finance-to"
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      className="rounded-lg border border-millet-border bg-white px-3 py-1.5 text-sm text-millet-ink"
                    />
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="finance-granularity"
                  className="mb-1 block text-xs font-medium text-[#24352C]"
                >
                  Trend Grouping
                </label>
                <select
                  id="finance-granularity"
                  value={granularity}
                  onChange={(e) =>
                    setGranularity(e.target.value as "daily" | "monthly")
                  }
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="daily">Daily (IST)</option>
                  <option value="monthly">Monthly (IST)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="finance-status-filter"
                  className="mb-1 block text-xs font-medium text-[#24352C]"
                >
                  Ledger Status Filter
                </label>
                <input
                  id="finance-status-filter"
                  type="text"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value.toUpperCase());
                    setPage(1);
                  }}
                  placeholder="e.g. CAPTURED, ELIGIBLE"
                  className="w-44 rounded-lg border border-millet-border bg-white px-3 py-1.5 text-sm text-millet-ink"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadAnalytics();
                  void loadLedgerTab();
                }}
              >
                <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Refresh
              </Button>
              {overview && (
                <Badge tone="cream">
                  {overview.dateRange.fromDateIST} to {overview.dateRange.toDateIST} IST
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>

        {bannerMessage && (
          <div className="flex items-center justify-between rounded-xl border border-millet-green/30 bg-[#E8F3E9] px-4 py-3 text-sm text-[#164B35]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {bannerMessage}
            </span>
          </div>
        )}

        {error && <ErrorState message={error} onRetry={() => void loadAnalytics()} />}

        {loading && !overview ? (
          <LoadingState message="Calculating authoritative financial ledgers and consistency checks..." />
        ) : (
          overview && (
            <>
              {/* Policy & Gateway Transparency Banner */}
              <Card className="border-millet-accent/35 bg-[#FAF8F0]">
                <CardContent className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="gold">
                        Fee Policy: {overview.feePolicy.feePolicyStatus}
                      </Badge>
                      <Badge tone="cream">
                        Configured Fee: {overview.feePolicy.platformFeeBps} bps
                      </Badge>
                      <Badge tone="neutral">
                        Payout Mode: {overview.payoutCapabilities.mode} (
                        {overview.payoutCapabilities.payoutsEnabled
                          ? "Enabled"
                          : "Disabled"}
                        )
                      </Badge>
                    </div>
                    <p className="text-xs text-[#24352C]">{overview.feePolicy.note}</p>
                    <p className="text-[11px] text-[#718078]">
                      GST on Fee: {overview.feePolicy.gstOnFeeStatus} · Section 194-O
                      TDS: {overview.feePolicy.tds194OStatus} · Buyer collections, farmer
                      proceeds, and platform revenue remain strictly separated.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/dashboard/admin/reconciliation">
                      <Button variant="outline" size="sm">
                        Webhook Recon
                      </Button>
                    </Link>
                    <Link href="/dashboard/admin/refunds">
                      <Button variant="outline" size="sm">
                        Refund Console
                      </Button>
                    </Link>
                    <Link href="/dashboard/admin/settlements">
                      <Button variant="outline" size="sm">
                        Settlements Console
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>

              {/* Section 1: Payment Collection KPIs */}
              <section aria-label="Payment collection metrics" className="space-y-3">
                <h2 className="text-base font-semibold text-[#164B35]">
                  1. Buyer Payment Collections (Authoritative Payment Table)
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard
                    label="Captured Collections"
                    value={formatPaiseINR(overview.paymentCollection.totalCapturedPaise)}
                    hint={`${overview.paymentCollection.successfulPaymentsCount} settled · ${overview.paymentCollection.paymentSuccessRatePercent}% success rate`}
                    icon={CreditCard}
                  />
                  <StatCard
                    label="Total Initiated"
                    value={formatPaiseINR(overview.paymentCollection.totalInitiatedPaise)}
                    hint={`${overview.paymentCollection.initiatedCount} payment records`}
                    icon={IndianRupee}
                  />
                  <StatCard
                    label="Pending & Authorized"
                    value={formatPaiseINR(
                      BigInt(overview.paymentCollection.totalPendingPaise) +
                        BigInt(
                          overview.paymentCollection.totalAuthorizedUncapturedPaise
                        )
                    )}
                    hint={`Authorized uncaptured: ${formatPaiseINR(overview.paymentCollection.totalAuthorizedUncapturedPaise)}`}
                    icon={TrendingUp}
                    accent
                  />
                  <StatCard
                    label="Failed Payments"
                    value={formatPaiseINR(overview.paymentCollection.totalFailedPaise)}
                    hint="Excluded from captured totals"
                    icon={AlertTriangle}
                  />
                </div>
              </section>

              {/* Section 2: Refunds */}
              <section aria-label="Refund metrics" className="space-y-3">
                <h2 className="text-base font-semibold text-[#164B35]">
                  2. Refunds & Refundable Balance
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard
                    label="Processed Refunds"
                    value={formatPaiseINR(overview.refunds.processedPaise)}
                    hint={`${overview.refunds.processedCount} completed · ${overview.refunds.totalRequestsCount} requests`}
                    icon={RotateCcw}
                  />
                  <StatCard
                    label="Pending Refund Liability"
                    value={formatPaiseINR(overview.refunds.pendingRefundLiabilityPaise)}
                    hint={`Approved: ${overview.refunds.approvedCount} · Processing: ${overview.refunds.processingCount}`}
                    icon={AlertTriangle}
                    accent
                  />
                  <StatCard
                    label="Remaining Refundable Pool"
                    value={formatPaiseINR(
                      overview.refunds.remainingRefundableBalancePaise
                    )}
                    hint="Authoritative captured net of processed & in-flight"
                    icon={Wallet}
                  />
                  <StatCard
                    label="Failed Refunds"
                    value={formatPaiseINR(overview.refunds.failedPaise)}
                    hint={`${overview.refunds.failedCount} failed requests`}
                    icon={ShieldAlert}
                  />
                </div>
              </section>

              {/* Section 3 & 4: Farmer Earnings & Settlements */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section aria-label="Farmer earnings metrics" className="space-y-3">
                  <h2 className="text-base font-semibold text-[#164B35]">
                    3. Farmer Earnings Ledger
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <StatCard
                      label="Net Farmer Earnings"
                      value={formatPaiseINR(overview.farmerEarnings.totalNetPaise)}
                      hint={`Gross: ${formatPaiseINR(overview.farmerEarnings.totalGrossPaise)} · Ded: ${formatPaiseINR(overview.farmerEarnings.totalDeductionsPaise)}`}
                      icon={Wallet}
                    />
                    <StatCard
                      label="Eligible Unsettled"
                      value={formatPaiseINR(overview.farmerEarnings.eligiblePaise)}
                      hint={`Reserved: ${formatPaiseINR(overview.farmerEarnings.reservedInSettlementPaise)}`}
                      icon={Handshake}
                      accent
                    />
                    <StatCard
                      label="Blocked by Disputes / Refunds"
                      value={formatPaiseINR(
                        BigInt(overview.farmerEarnings.blockedDisputePaise) +
                          BigInt(overview.farmerEarnings.blockedRefundPaise)
                      )}
                      hint={`Disputes: ${formatPaiseINR(overview.farmerEarnings.blockedDisputePaise)} · Refunds: ${formatPaiseINR(overview.farmerEarnings.blockedRefundPaise)}`}
                      icon={ShieldAlert}
                    />
                    <StatCard
                      label="Settled Earnings"
                      value={formatPaiseINR(overview.farmerEarnings.settledPaise)}
                      hint="Marked SETTLED after payout completion"
                      icon={CheckCircle2}
                    />
                  </div>
                </section>

                <section aria-label="Settlement and platform fee metrics" className="space-y-3">
                  <h2 className="text-base font-semibold text-[#164B35]">
                    4. Settlements Paid & Platform Fees Recorded
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <StatCard
                      label="Actually Paid to Farmers"
                      value={formatPaiseINR(
                        overview.settlements.totalActuallyPaidToFarmersPaise
                      )}
                      hint={`${overview.settlements.completedCount} completed · ${overview.settlements.createdCount} total`}
                      icon={CheckCircle2}
                    />
                    <StatCard
                      label="Outstanding Eligible Payouts"
                      value={formatPaiseINR(
                        overview.settlements.outstandingEligibleSettlementPaise
                      )}
                      hint={`Processing: ${overview.settlements.processingCount} · Failed: ${overview.settlements.failedCount}`}
                      icon={Handshake}
                      accent
                    />
                    <StatCard
                      label="Platform Fees Recorded"
                      value={formatPaiseINR(
                        overview.platformRevenue.platformFeesRecordedPaise
                      )}
                      hint={`Rate: ${overview.feePolicy.platformFeeBps} bps (${overview.feePolicy.feePolicyStatus})`}
                      icon={IndianRupee}
                    />
                    <StatCard
                      label="Net Recorded Adjustments"
                      value={formatPaiseINR(
                        overview.platformRevenue.netFinancialAdjustmentsPaise
                      )}
                      hint={`Credit: ${formatPaiseINR(overview.platformRevenue.platformAdjustmentsCreditPaise)} · Debit: ${formatPaiseINR(overview.platformRevenue.platformAdjustmentsDebitPaise)}`}
                      icon={TrendingUp}
                    />
                  </div>
                </section>
              </div>

              {/* Interactive Charts */}
              {trends && (
                <FinanceCharts
                  overview={overview}
                  series={trends.series}
                  granularity={trends.granularity}
                />
              )}

              {/* Read-Only Consistency Checks & Exception Monitoring */}
              {exceptions && (
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
                  <Card>
                    <CardHeader
                      title="Read-Only Consistency Checks"
                      description="Automated discrepancy detection across ledgers (read-only; never auto-mutates balances)"
                    />
                    <CardContent className="space-y-3">
                      {exceptions.consistencyChecks.map((chk) => (
                        <div
                          key={chk.checkCode}
                          className="rounded-lg border border-millet-border bg-[#FAF8F0] p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-[#24352C]">
                              {chk.label}
                            </p>
                            <Badge
                              tone={chk.status === "MATCH" ? "green" : "red"}
                            >
                              {chk.status}
                            </Badge>
                          </div>
                          {chk.discrepancyCount > 0 && (
                            <p className="mt-1.5 text-xs text-red-700">
                              Discrepancies ({chk.discrepancyCount}):{" "}
                              {chk.affectedReferences.join(", ")}
                            </p>
                          )}
                          <Link
                            href={chk.investigationPath}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#276749] hover:underline"
                          >
                            Investigate
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      ))}
                    </CardContent>
                  </Card>

                  <Card className="xl:col-span-2">
                    <CardHeader
                      title={`Financial Exception & Operations Queue (${exceptions.exceptions.length})`}
                      description="Pending webhooks, failed payouts, review-flagged reconciliations, bank verifications & refunds"
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          isLoading={exportingType === "exceptions"}
                          onClick={() => void handleDownloadCsv("exceptions")}
                        >
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                          Exceptions CSV
                        </Button>
                      }
                    />
                    <CardContent>
                      {exceptions.exceptions.length === 0 ? (
                        <EmptyState
                          icon={<CheckCircle2 className="h-6 w-6" />}
                          title="All clear — zero open financial exceptions"
                          description="No failed webhooks, stuck payouts, pending bank verifications, or discrepancy flags detected."
                        />
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[640px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2 font-medium">Category</th>
                                <th className="px-3 py-2 font-medium">Reference</th>
                                <th className="px-3 py-2 font-medium">Status</th>
                                <th className="px-3 py-2 font-medium">Amount</th>
                                <th className="px-3 py-2 font-medium">Recommended Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {exceptions.exceptions.slice(0, 15).map((ex, idx) => (
                                <tr
                                  key={`${ex.category}-${ex.referenceId}-${idx}`}
                                  className="hover:bg-[#FAF8F0]"
                                >
                                  <td className="px-3 py-2 font-medium text-[#24352C]">
                                    {ex.category}
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="font-mono text-[#164B35]">
                                      {ex.referenceId}
                                    </div>
                                    <div className="text-[11px] text-[#718078]">
                                      {ex.entityReference}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge
                                      tone={
                                        ex.status.includes("FAILED")
                                          ? "red"
                                          : "amber"
                                      }
                                    >
                                      {ex.status}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2 tabular-nums">
                                    {ex.amountPaise
                                      ? formatPaiseINR(ex.amountPaise)
                                      : "—"}
                                  </td>
                                  <td className="px-3 py-2">
                                    <p className="text-[#24352C]">
                                      {ex.recommendedAction}
                                    </p>
                                    <Link
                                      href={ex.managementPath}
                                      className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#276749] hover:underline"
                                    >
                                      Open Queue <ArrowRight className="h-3 w-3" />
                                    </Link>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* CSV Exports Bar */}
              <Card>
                <CardHeader
                  title="CSV Financial Report Exports (INR & Asia/Kolkata · Audited)"
                  description="Bounded to 500 rows per export using your active date & status filters. All exports record an immutable AuditLog entry."
                />
                <CardContent className="flex flex-wrap gap-2.5">
                  {(
                    [
                      ["payments", "Payments Report CSV"],
                      ["refunds", "Refunds Report CSV"],
                      ["earnings", "Farmer Earnings CSV"],
                      ["settlements", "Settlements Report CSV"],
                      ["platform_fees", "Platform Fees CSV"],
                      ["exceptions", "Financial Exceptions CSV"],
                    ] as const
                  ).map(([type, label]) => (
                    <Button
                      key={type}
                      variant="secondary"
                      size="sm"
                      isLoading={exportingType === type}
                      onClick={() => void handleDownloadCsv(type)}
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      {label}
                    </Button>
                  ))}
                </CardContent>
              </Card>

              {/* Tabbed Paginated Financial Ledgers */}
              <Card>
                <CardHeader
                  title="Financial Ledgers"
                  description={
                    ledgerData
                      ? `Page ${ledgerData.pagination.page} of ${ledgerData.pagination.totalPages} (${ledgerData.pagination.total} records)`
                      : "Browse Payments, Refunds, Farmer Earnings, Settlements & Transactions"
                  }
                  action={
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["payments", "Payments"],
                          ["refunds", "Refunds"],
                          ["earnings", "Farmer Earnings"],
                          ["settlements", "Settlements"],
                          ["transactions", "Ledger Transactions"],
                        ] as const
                      ).map(([tabKey, tabLabel]) => (
                        <Button
                          key={tabKey}
                          variant={activeTab === tabKey ? "primary" : "outline"}
                          size="sm"
                          onClick={() => {
                            setActiveTab(tabKey);
                            setPage(1);
                          }}
                        >
                          {tabLabel}
                        </Button>
                      ))}
                    </div>
                  }
                />

                <CardContent>
                  {tabLoading || !ledgerData ? (
                    <LoadingState message={`Loading ${activeTab} ledger...`} />
                  ) : (
                    <>
                      <div className="overflow-x-auto">
                        {activeTab === "payments" && (
                          <table className="w-full min-w-[720px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2">Payment #</th>
                                <th className="px-3 py-2">Order #</th>
                                <th className="px-3 py-2">Buyer / Farmer</th>
                                <th className="px-3 py-2">Expected</th>
                                <th className="px-3 py-2">Captured</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Created (IST)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {ledgerData.payments?.map((p) => (
                                <tr key={p.id}>
                                  <td className="px-3 py-2 font-mono font-medium">
                                    {p.paymentNumber}
                                  </td>
                                  <td className="px-3 py-2">{p.orderNumber}</td>
                                  <td className="px-3 py-2">
                                    <div>{p.buyerOrganizationName}</div>
                                    <div className="text-[11px] text-[#718078]">
                                      {p.farmerOrFpoName}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2 tabular-nums">
                                    {formatPaiseINR(p.expectedAmountPaise)}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums font-medium text-[#164B35]">
                                    {formatPaiseINR(p.capturedAmountPaise)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone={p.paymentStatus === "CAPTURED" ? "green" : p.paymentStatus === "FAILED" ? "red" : "amber"}>
                                      {p.paymentStatus}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2">
                                    {formatISTDate(p.createdAt)}
                                  </td>
                                </tr>
                              ))}
                              {(!ledgerData.payments ||
                                ledgerData.payments.length === 0) && (
                                <tr>
                                  <td
                                    colSpan={7}
                                    className="px-3 py-6 text-center text-[#718078]"
                                  >
                                    No payment records match the active filters.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {activeTab === "refunds" && (
                          <table className="w-full min-w-[680px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2">Refund #</th>
                                <th className="px-3 py-2">Payment / Order</th>
                                <th className="px-3 py-2">Buyer</th>
                                <th className="px-3 py-2">Amount</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Requested (IST)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {ledgerData.refunds?.map((r) => (
                                <tr key={r.id}>
                                  <td className="px-3 py-2 font-mono font-medium">
                                    {r.refundNumber}
                                  </td>
                                  <td className="px-3 py-2">
                                    {r.paymentNumber} · {r.orderNumber}
                                  </td>
                                  <td className="px-3 py-2">
                                    {r.buyerOrganizationName}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums font-medium">
                                    {formatPaiseINR(r.amountPaise)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone={r.refundStatus === "PROCESSED" ? "green" : r.refundStatus === "FAILED" ? "red" : "amber"}>
                                      {r.refundStatus}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2">
                                    {formatISTDate(r.requestedAt)}
                                  </td>
                                </tr>
                              ))}
                              {(!ledgerData.refunds ||
                                ledgerData.refunds.length === 0) && (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="px-3 py-6 text-center text-[#718078]"
                                  >
                                    No refund records match the active filters.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {activeTab === "earnings" && (
                          <table className="w-full min-w-[720px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2">Order #</th>
                                <th className="px-3 py-2">Farmer / FPO</th>
                                <th className="px-3 py-2">Gross</th>
                                <th className="px-3 py-2">Fee</th>
                                <th className="px-3 py-2">Deductions</th>
                                <th className="px-3 py-2">Net Payable</th>
                                <th className="px-3 py-2">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {ledgerData.earnings?.map((e) => (
                                <tr key={e.id}>
                                  <td className="px-3 py-2 font-mono font-medium">
                                    {e.orderNumber}
                                  </td>
                                  <td className="px-3 py-2">{e.farmerOrFpoName}</td>
                                  <td className="px-3 py-2 tabular-nums">
                                    {formatPaiseINR(e.grossAmountPaise)}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums">
                                    {formatPaiseINR(e.platformFeePaise)}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums">
                                    {formatPaiseINR(
                                      BigInt(e.refundDeductionPaise) +
                                        BigInt(e.otherDeductionsPaise)
                                    )}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums font-medium text-[#164B35]">
                                    {formatPaiseINR(e.netPayablePaise)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone={e.eligibilityStatus === "SETTLED" || e.eligibilityStatus === "ELIGIBLE" ? "green" : e.eligibilityStatus.includes("BLOCKED") ? "red" : "amber"}>
                                      {e.eligibilityStatus}
                                    </Badge>
                                  </td>
                                </tr>
                              ))}
                              {(!ledgerData.earnings ||
                                ledgerData.earnings.length === 0) && (
                                <tr>
                                  <td
                                    colSpan={7}
                                    className="px-3 py-6 text-center text-[#718078]"
                                  >
                                    No farmer earning records match the active filters.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {activeTab === "settlements" && (
                          <table className="w-full min-w-[740px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2">Settlement #</th>
                                <th className="px-3 py-2">Farmer / FPO</th>
                                <th className="px-3 py-2">Masked Bank</th>
                                <th className="px-3 py-2">Net Payout</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">UTR / Created (IST)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {ledgerData.settlements?.map((s) => (
                                <tr key={s.id}>
                                  <td className="px-3 py-2 font-mono font-medium">
                                    {s.settlementNumber}
                                  </td>
                                  <td className="px-3 py-2">{s.farmerOrFpoName}</td>
                                  <td className="px-3 py-2">
                                    {s.maskedBank ?? "—"}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums font-medium text-[#164B35]">
                                    {formatPaiseINR(s.netAmountPaise)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone={s.settlementStatus === "COMPLETED" ? "green" : s.settlementStatus === "FAILED" ? "red" : "amber"}>
                                      {s.settlementStatus}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div>{s.utrNumber ?? "Pending UTR"}</div>
                                    <div className="text-[11px] text-[#718078]">
                                      {formatISTDate(s.createdAt)}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                              {(!ledgerData.settlements ||
                                ledgerData.settlements.length === 0) && (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="px-3 py-6 text-center text-[#718078]"
                                  >
                                    No settlement records match the active filters.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}

                        {activeTab === "transactions" && (
                          <table className="w-full min-w-[720px] text-left text-xs">
                            <thead className="border-b border-millet-border bg-[#FAF8F0] text-[#718078]">
                              <tr>
                                <th className="px-3 py-2">Txn #</th>
                                <th className="px-3 py-2">Type</th>
                                <th className="px-3 py-2">Source Ref</th>
                                <th className="px-3 py-2">Amount</th>
                                <th className="px-3 py-2">Gateway Ref / Remarks</th>
                                <th className="px-3 py-2">Created (IST)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-millet-border">
                              {ledgerData.transactions?.map((t) => (
                                <tr key={t.id}>
                                  <td className="px-3 py-2 font-mono font-medium">
                                    {t.transactionNumber}
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone="cream">{t.transactionType}</Badge>
                                  </td>
                                  <td className="px-3 py-2 font-mono">
                                    {t.referenceNumber}
                                  </td>
                                  <td className="px-3 py-2 tabular-nums font-medium">
                                    {formatPaiseINR(t.amountPaise)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <div>{t.gatewayRef ?? "—"}</div>
                                    <div className="text-[11px] text-[#718078]">
                                      {t.remarks ?? ""}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2">
                                    {formatISTDate(t.createdAt)}
                                  </td>
                                </tr>
                              ))}
                              {(!ledgerData.transactions ||
                                ledgerData.transactions.length === 0) && (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="px-3 py-6 text-center text-[#718078]"
                                  >
                                    No transaction ledger entries in the active range.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {ledgerData.pagination.totalPages > 1 && (
                        <div className="mt-4 flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                          >
                            Previous
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={page >= ledgerData.pagination.totalPages}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </>
          )
        )}
      </div>
    </DashboardShell>
  );
}
