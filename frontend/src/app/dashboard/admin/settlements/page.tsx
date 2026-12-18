"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  Wallet,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getAdminNav } from "@/lib/role-nav";
import type {
  FarmerBankAccountItem,
  SettlementRecordItem,
  SettlementStatus,
} from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import {
  SettlementStatusBadge,
  SettlementStatusTimeline,
} from "@/components/payments/SettlementStatusBadge";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function AdminSettlementsPage() {
  return (
    <RoleGuard allowedRole="ADMIN">
      <AdminSettlementsContent />
    </RoleGuard>
  );
}

interface AdminBankAccountRow extends FarmerBankAccountItem {
  farmerProfile?: {
    id: string;
    farmOrFpoName: string;
    verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "RESUBMIT_REQUIRED";
    state: string;
    district: string;
  };
}

function AdminSettlementsContent() {
  const [activeTab, setActiveTab] = useState<"settlements" | "banks">("settlements");
  const [settlements, setSettlements] = useState<SettlementRecordItem[]>([]);
  const [bankAccounts, setBankAccounts] = useState<AdminBankAccountRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SettlementRecordItem | null>(null);
  const [payoutCaps, setPayoutCaps] = useState<{
    provider: string;
    enabled: boolean;
    reasonIfDisabled: string | null;
  } | null>(null);

  const [statusFilter, setStatusFilter] = useState<"" | SettlementStatus>("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "green" | "red"; message: string } | null>(null);

  // Governance input states
  const [adminNotes, setAdminNotes] = useState("");
  const [holdReason, setHoldReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [confirmExecute, setConfirmExecute] = useState(false);
  const [bankVerifyNotes, setBankVerifyNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "15" });
      if (statusFilter) qs.set("status", statusFilter);

      const [stlRes, bankRes] = await Promise.all([
        apiFetch<{
          settlements: SettlementRecordItem[];
          pagination: { page: number; totalPages: number };
          payoutCapabilities?: {
            provider: string;
            enabled: boolean;
            reasonIfDisabled: string | null;
          };
        }>(`/admin/settlements?${qs.toString()}`),
        apiFetch<{ bankAccounts: AdminBankAccountRow[] }>("/admin/bank-accounts"),
      ]);
      setSettlements(stlRes.data.settlements);
      setTotalPages(stlRes.data.pagination.totalPages);
      setPayoutCaps(stlRes.data.payoutCapabilities ?? null);
      setBankAccounts(bankRes.data.bankAccounts);

      if (!selectedId && stlRes.data.settlements.length > 0) {
        setSelectedId(stlRes.data.settlements[0].id);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load admin settlements console."
      );
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await apiFetch<{ settlement: SettlementRecordItem }>(`/admin/settlements/${id}`);
      setSelectedDetail(res.data.settlement);
      setConfirmExecute(false);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Failed to load settlement detail.",
      });
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setBanner(null);
    try {
      await fn();
      setBanner({ tone: "green", message: successMessage });
      await loadData();
      if (selectedId) await loadDetail(selectedId);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Operation failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleBankDecision(bankAccountId: string, decision: "VERIFIED" | "REJECTED") {
    const notes = bankVerifyNotes.trim() || `Admin ${decision.toLowerCase()} bank account`;
    await runAction(
      async () => {
        await apiFetch(`/admin/bank-accounts/${bankAccountId}/verify`, {
          method: "PATCH",
          body: JSON.stringify({ decision, verificationNotes: notes }),
        });
        setBankVerifyNotes("");
      },
      `Bank account marked ${decision}.`
    );
  }

  const pendingCount = settlements.filter((s) => s.settlementStatus === "PENDING").length;
  const approvedCount = settlements.filter((s) => s.settlementStatus === "APPROVED").length;
  const processingCount = settlements.filter((s) => s.settlementStatus === "PROCESSING").length;
  const pendingBankCount = bankAccounts.filter((b) => b.verificationStatus === "PENDING").length;

  return (
    <DashboardShell
      title="Admin Farmer Settlements & Bank Verification"
      subtitle="Verify farmer beneficiary accounts, review net INR earnings batches, govern holds/rejections, and execute reconciled payouts"
      navItems={getAdminNav("/dashboard/admin/settlements")}
      verificationStatus="VERIFIED"
    >
      <div className="space-y-6">
        {payoutCaps && !payoutCaps.enabled && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                External Payout Provider Disabled ({payoutCaps.provider} — Test Mode)
              </p>
              <p className="mt-0.5 text-amber-900">{payoutCaps.reasonIfDisabled}</p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={activeTab === "settlements" ? "primary" : "outline"}
              onClick={() => setActiveTab("settlements")}
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              Settlements ({settlements.length})
            </Button>
            <Button
              size="sm"
              variant={activeTab === "banks" ? "primary" : "outline"}
              onClick={() => setActiveTab("banks")}
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              Bank Verification ({pendingBankCount} pending)
            </Button>
          </div>

          <Button
            size="sm"
            variant="secondary"
            isLoading={busy}
            onClick={() =>
              runAction(async () => {
                await apiFetch("/admin/settlements/reconcile", {
                  method: "POST",
                  body: JSON.stringify({ batchSize: 20 }),
                });
              }, "Reconciliation scan completed for processing payouts.")
            }
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reconcile Processing Payouts
          </Button>
        </div>

        {banner && (
          <div
            role={banner.tone === "red" ? "alert" : "status"}
            className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
              banner.tone === "green"
                ? "border-millet-green/30 bg-millet-sage-soft text-millet-green-dark"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {banner.tone === "green" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{banner.message}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Pending Approval"
            value={pendingCount}
            hint="Requires Admin review"
            icon={ShieldAlert}
            accent
          />
          <StatCard
            label="Approved for Payout"
            value={approvedCount}
            hint="Requires explicit execution confirmation"
            icon={Wallet}
          />
          <StatCard
            label="Processing Payouts"
            value={processingCount}
            hint="Awaiting RazorpayX webhook / reconcile"
            icon={RefreshCw}
            accent
          />
          <StatCard
            label="Pending Bank Accounts"
            value={pendingBankCount}
            hint="Encrypted accounts needing KYC audit"
            icon={Building2}
          />
        </div>

        {loading && <LoadingState message="Loading settlements & beneficiary verification queue..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}

        {!loading && !error && activeTab === "banks" && (
          <Card>
            <CardHeader
              title="Farmer Beneficiary Bank Accounts (Masked)"
              description="Raw account numbers are never exposed. Verify against farmer KYC & cancelled cheque records."
            />
            <CardContent className="space-y-3 text-xs">
              <input
                type="text"
                placeholder="Verification notes (required/recommended before clicking Verify or Reject)..."
                value={bankVerifyNotes}
                onChange={(e) => setBankVerifyNotes(e.target.value)}
                className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs"
              />
              {bankAccounts.length === 0 ? (
                <EmptyState
                  title="No farmer bank accounts submitted"
                  description="Submitted beneficiary bank accounts appear here for verification."
                />
              ) : (
                bankAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-white p-3.5"
                  >
                    <div>
                      <p className="font-bold text-millet-ink">
                        {acc.farmerProfile?.farmOrFpoName || "Farmer"} — {acc.bankName}
                      </p>
                      <p className="font-mono text-millet-green-dark">
                        {acc.maskedAccountNumber} • IFSC: {acc.ifscCode} • Holder:{" "}
                        {acc.accountHolderName}
                      </p>
                      <p className="text-[11px] text-millet-muted">
                        Farmer KYC: {acc.farmerProfile?.verificationStatus || "UNKNOWN"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <VerificationBadge status={acc.verificationStatus} />
                      {acc.verificationStatus !== "VERIFIED" && (
                        <Button
                          size="sm"
                          isLoading={busy}
                          onClick={() => handleBankDecision(acc.id, "VERIFIED")}
                        >
                          Verify
                        </Button>
                      )}
                      {acc.verificationStatus !== "REJECTED" && (
                        <Button
                          size="sm"
                          variant="danger"
                          isLoading={busy}
                          onClick={() => handleBankDecision(acc.id, "REJECTED")}
                        >
                          Reject
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        {!loading && !error && activeTab === "settlements" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter settlement status"
                value={statusFilter}
                onChange={(e) => {
                  setPage(1);
                  setStatusFilter(e.target.value as "" | SettlementStatus);
                }}
                className="rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
              >
                <option value="">All Settlement Statuses</option>
                <option value="PENDING">Pending Approval</option>
                <option value="APPROVED">Approved</option>
                <option value="ON_HOLD">On Hold</option>
                <option value="PROCESSING">Processing</option>
                <option value="COMPLETED">Completed</option>
                <option value="FAILED">Failed</option>
                <option value="REJECTED">Rejected</option>
              </select>
              <Button size="sm" variant="ghost" onClick={loadData}>
                Refresh
              </Button>
            </div>

            {settlements.length === 0 ? (
              <EmptyState
                title="No settlements found"
                description="Farmer settlement batches appear here once created from eligible earnings."
              />
            ) : (
              <div className="grid gap-6 lg:grid-cols-12">
                <Card className="lg:col-span-5">
                  <CardHeader
                    title={`Settlement Queue (${settlements.length})`}
                    description={`Page ${page} of ${totalPages}`}
                  />
                  <CardContent className="space-y-2.5 text-xs">
                    {settlements.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        className={`w-full rounded-xl border p-3.5 text-left transition ${
                          selectedId === s.id
                            ? "border-millet-green bg-millet-sage-soft/50"
                            : "border-millet-border bg-white hover:bg-millet-cream/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-millet-ink">
                            {s.settlementNumber}
                          </span>
                          <SettlementStatusBadge status={s.settlementStatus} />
                        </div>
                        <p className="mt-1 font-bold text-millet-green-dark">
                          {formatINR(Number(s.netAmountPaise) / 100)} •{" "}
                          {s.farmerProfile?.farmOrFpoName}
                        </p>
                        <p className="mt-0.5 text-millet-muted">{formatISTDate(s.createdAt)}</p>
                      </button>
                    ))}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-7">
                  {selectedDetail ? (
                    <>
                      <CardHeader
                        title={`${selectedDetail.settlementNumber} Details`}
                        description={`Farmer: ${selectedDetail.farmerProfile?.farmOrFpoName} (${selectedDetail.farmerProfile?.verificationStatus})`}
                        action={<SettlementStatusBadge status={selectedDetail.settlementStatus} />}
                      />
                      <CardContent className="space-y-4 text-xs">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="rounded-lg bg-millet-cream p-3">
                            <span className="text-millet-muted">Gross Proceeds</span>
                            <p className="mt-0.5 text-sm font-bold tabular-nums">
                              {formatINR(Number(selectedDetail.grossAmountPaise) / 100)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-millet-cream p-3">
                            <span className="text-millet-muted">Fees & Deductions</span>
                            <p className="mt-0.5 text-sm font-bold tabular-nums">
                              {formatINR(
                                (Number(selectedDetail.platformFeePaise) +
                                  Number(selectedDetail.deductionsPaise)) /
                                  100
                              )}
                            </p>
                          </div>
                          <div className="rounded-lg bg-emerald-50/70 p-3">
                            <span className="text-millet-green-dark">Net Payable</span>
                            <p className="mt-0.5 text-sm font-bold tabular-nums text-millet-green-dark">
                              {formatINR(Number(selectedDetail.netAmountPaise) / 100)}
                            </p>
                          </div>
                        </div>

                        <div className="rounded-xl border border-millet-border bg-white p-3.5 space-y-1">
                          <p>
                            <strong>Beneficiary Bank:</strong>{" "}
                            {selectedDetail.bankAccount
                              ? `${selectedDetail.bankAccount.bankName} (${selectedDetail.bankAccount.maskedAccountNumber} / ${selectedDetail.bankAccount.ifscCode})`
                              : "None"}
                          </p>
                          <p>
                            <strong>Payout Reference / UTR:</strong>{" "}
                            <span className="font-mono">
                              {selectedDetail.payoutReference || "None"}{" "}
                              {selectedDetail.utrNumber ? `(UTR: ${selectedDetail.utrNumber})` : ""}
                            </span>
                          </p>
                          {selectedDetail.holdReason && (
                            <p className="text-amber-800">
                              <strong>Hold Reason:</strong> {selectedDetail.holdReason}
                            </p>
                          )}
                          {selectedDetail.failureReason && (
                            <p className="text-red-700">
                              <strong>Failure:</strong> {selectedDetail.failureReason}
                            </p>
                          )}
                        </div>

                        <SettlementStatusTimeline settlement={selectedDetail} />

                        {selectedDetail.settlementStatus === "PENDING" && (
                          <div className="space-y-2 rounded-xl border border-millet-border bg-millet-cream/40 p-3.5">
                            <input
                              type="text"
                              placeholder="Internal admin notes (optional)"
                              value={adminNotes}
                              onChange={(e) => setAdminNotes(e.target.value)}
                              className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs"
                            />
                            <Button
                              size="sm"
                              isLoading={busy}
                              onClick={() =>
                                runAction(
                                  async () => {
                                    await apiFetch(
                                      `/admin/settlements/${selectedDetail.id}/approve`,
                                      {
                                        method: "POST",
                                        body: JSON.stringify({
                                          ...(adminNotes.trim()
                                            ? { internalAdminNotes: adminNotes.trim() }
                                            : {}),
                                        }),
                                      }
                                    );
                                  },
                                  `Settlement ${selectedDetail.settlementNumber} approved.`
                                )
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve Settlement
                            </Button>
                          </div>
                        )}

                        {selectedDetail.settlementStatus === "ON_HOLD" && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                            <Button
                              size="sm"
                              isLoading={busy}
                              onClick={() =>
                                runAction(
                                  async () => {
                                    await apiFetch(
                                      `/admin/settlements/${selectedDetail.id}/release`,
                                      { method: "POST", body: JSON.stringify({}) }
                                    );
                                  },
                                  "Settlement released from hold back to PENDING review."
                                )
                              }
                            >
                              Release Hold to Review
                            </Button>
                          </div>
                        )}

                        {(selectedDetail.settlementStatus === "PENDING" ||
                          selectedDetail.settlementStatus === "APPROVED") && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              runAction(
                                async () => {
                                  await apiFetch(`/admin/settlements/${selectedDetail.id}/hold`, {
                                    method: "POST",
                                    body: JSON.stringify({ holdReason }),
                                  });
                                  setHoldReason("");
                                },
                                "Settlement placed on hold."
                              );
                            }}
                            className="flex flex-wrap gap-2"
                          >
                            <input
                              type="text"
                              required
                              minLength={5}
                              placeholder="Mandatory hold reason..."
                              value={holdReason}
                              onChange={(e) => setHoldReason(e.target.value)}
                              className="min-w-[200px] flex-1 rounded-lg border border-millet-border bg-white px-3 py-2 text-xs"
                            />
                            <Button type="submit" size="sm" variant="secondary" isLoading={busy}>
                              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Place On Hold
                            </Button>
                          </form>
                        )}

                        {(selectedDetail.settlementStatus === "APPROVED" ||
                          selectedDetail.settlementStatus === "FAILED") && (
                          <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                            <p className="font-semibold text-amber-950">
                              Execute Settlement Payout ({selectedDetail.payoutProvider})
                            </p>
                            <label className="flex cursor-pointer items-start gap-2">
                              <input
                                type="checkbox"
                                checked={confirmExecute}
                                onChange={(e) => setConfirmExecute(e.target.checked)}
                                className="mt-0.5"
                              />
                              <span>
                                I confirm dispatching{" "}
                                <strong>{formatINR(Number(selectedDetail.netAmountPaise) / 100)}</strong>{" "}
                                to masked account{" "}
                                <strong>{selectedDetail.bankAccount?.maskedAccountNumber}</strong>.
                              </span>
                            </label>
                            <Button
                              size="sm"
                              disabled={!confirmExecute || busy}
                              isLoading={busy}
                              onClick={() =>
                                runAction(
                                  async () => {
                                    await apiFetch(
                                      `/admin/settlements/${selectedDetail.id}/execute`,
                                      {
                                        method: "POST",
                                        body: JSON.stringify({ confirmExecution: true, mode: "IMPS" }),
                                      }
                                    );
                                  },
                                  `Payout execution dispatched for ${selectedDetail.settlementNumber}.`
                                )
                              }
                            >
                              Execute Payout
                            </Button>
                          </div>
                        )}

                        {selectedDetail.settlementStatus === "PROCESSING" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            isLoading={busy}
                            onClick={() =>
                              runAction(
                                async () => {
                                  await apiFetch(
                                    `/admin/settlements/${selectedDetail.id}/reconcile`,
                                    { method: "POST" }
                                  );
                                },
                                `Reconciled ${selectedDetail.settlementNumber}.`
                              )
                            }
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Reconcile Payout Status
                          </Button>
                        )}

                        {["PENDING", "APPROVED", "ON_HOLD", "FAILED"].includes(
                          selectedDetail.settlementStatus
                        ) && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              runAction(
                                async () => {
                                  await apiFetch(
                                    `/admin/settlements/${selectedDetail.id}/reject`,
                                    {
                                      method: "POST",
                                      body: JSON.stringify({ rejectedReason: rejectReason }),
                                    }
                                  );
                                  setRejectReason("");
                                },
                                "Settlement rejected and eligible earnings returned to farmer."
                              );
                            }}
                            className="space-y-2 rounded-xl border border-red-200/80 bg-red-50/40 p-3.5"
                          >
                            <p className="font-semibold text-red-900">Reject Settlement Batch</p>
                            <input
                              type="text"
                              required
                              minLength={5}
                              placeholder="Mandatory rejection reason..."
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs"
                            />
                            <Button type="submit" size="sm" variant="danger" isLoading={busy}>
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject Settlement
                            </Button>
                          </form>
                        )}

                        <div className="space-y-1.5 border-t border-millet-border pt-3">
                          <p className="font-semibold text-millet-ink">
                            Line Items ({selectedDetail.lineItems?.length ?? 0})
                          </p>
                          {(selectedDetail.lineItems ?? []).map((li) => (
                            <div
                              key={li.id}
                              className="flex items-center justify-between rounded-lg bg-millet-cream/60 px-2.5 py-1.5"
                            >
                              <span>
                                <Badge tone="cream">{li.lineType}</Badge> {li.description}
                              </span>
                              <span className="font-mono font-semibold tabular-nums">
                                {formatINR(Number(li.signedAmountPaise) / 100)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </>
                  ) : (
                    <CardContent className="p-8 text-center text-sm text-millet-muted">
                      Select a settlement batch to review line items and governance actions.
                    </CardContent>
                  )}
                </Card>
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
