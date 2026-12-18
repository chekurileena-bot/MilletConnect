"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getFarmerNav } from "@/lib/role-nav";
import type { FarmerEarningsWorkspaceData, SettlementRecordItem } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import {
  EarningStatusBadge,
  SettlementStatusBadge,
  SettlementStatusTimeline,
} from "@/components/payments/SettlementStatusBadge";
import { VerificationBadge, Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function FarmerEarningsPage() {
  return (
    <RoleGuard allowedRole="FARMER">
      <FarmerEarningsContent />
    </RoleGuard>
  );
}

function FarmerEarningsContent() {
  const [data, setData] = useState<FarmerEarningsWorkspaceData | null>(null);
  const [selectedSettlement, setSelectedSettlement] = useState<SettlementRecordItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "green" | "red"; message: string } | null>(null);

  // Settlement creation state
  const [selectedEarningIds, setSelectedEarningIds] = useState<string[]>([]);
  const [selectedBankId, setSelectedBankId] = useState("");

  // Bank onboarding form state
  const [showBankForm, setShowBankForm] = useState(false);
  const [accountHolderName, setAccountHolderName] = useState("");
  const [bankName, setBankName] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FarmerEarningsWorkspaceData>("/settlements/earnings/workspace");
      setData(res.data);
      const firstVerifiedBank = res.data.bankAccounts.find(
        (b) => b.verificationStatus === "VERIFIED"
      );
      if (firstVerifiedBank && !selectedBankId) {
        setSelectedBankId(firstVerifiedBank.id);
      }
      const eligibleIds = res.data.earnings
        .filter((e) => e.eligibilityStatus === "ELIGIBLE" && !e.settlementId)
        .map((e) => e.id);
      setSelectedEarningIds((prev) => prev.filter((id) => eligibleIds.includes(id)));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load farmer earnings workspace."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBankId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleInspectSettlement(id: string) {
    try {
      const res = await apiFetch<{ settlement: SettlementRecordItem }>(`/settlements/${id}`);
      setSelectedSettlement(res.data.settlement);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Failed to load settlement details.",
      });
    }
  }

  async function handleAddBankAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch("/settlements/bank-accounts", {
        method: "POST",
        body: JSON.stringify({
          accountHolderName,
          bankName,
          ifscCode: ifscCode.toUpperCase(),
          accountNumber,
          confirmAccountNumber,
          consentAccepted,
        }),
      });
      setAccountHolderName("");
      setBankName("");
      setIfscCode("");
      setAccountNumber("");
      setConfirmAccountNumber("");
      setConsentAccepted(false);
      setShowBankForm(false);
      setBanner({
        tone: "green",
        message: "Bank account encrypted securely and submitted for Admin verification.",
      });
      await loadWorkspace();
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Failed to submit bank account.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSettlement() {
    if (!selectedBankId || selectedEarningIds.length === 0) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch("/settlements", {
        method: "POST",
        body: JSON.stringify({
          bankAccountId: selectedBankId,
          earningIds: selectedEarningIds,
        }),
      });
      setSelectedEarningIds([]);
      setBanner({
        tone: "green",
        message: "Settlement request submitted for Admin review and approval.",
      });
      await loadWorkspace();
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Failed to create settlement.",
      });
    } finally {
      setBusy(false);
    }
  }

  function toggleEarningSelection(id: string) {
    setSelectedEarningIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  const verifiedBanks = (data?.bankAccounts ?? []).filter(
    (b) => b.verificationStatus === "VERIFIED"
  );
  const eligibleEarnings = (data?.earnings ?? []).filter(
    (e) => e.eligibilityStatus === "ELIGIBLE" && !e.settlementId
  );

  return (
    <DashboardShell
      title="Farmer Earnings & Settlement Ledger"
      subtitle="Track verified order proceeds, bank beneficiary verification, itemized deductions, and payout settlements"
      navItems={getFarmerNav("/dashboard/farmer/earnings")}
      verificationStatus={data?.farmerProfile.verificationStatus}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {data && (
            <p className="text-xs text-millet-muted">
              Fee Policy:{" "}
              <strong className="text-millet-ink">{data.feePolicy.feePolicyStatus}</strong> (
              {data.feePolicy.note})
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setShowBankForm((v) => !v)}>
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              {showBankForm ? "Close Bank Form" : "Add Bank Account"}
            </Button>
            <Button size="sm" variant="ghost" onClick={loadWorkspace}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Sync Earnings
            </Button>
          </div>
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

        {showBankForm && (
          <Card>
            <CardHeader
              title="Encrypted Beneficiary Bank Account Onboarding"
              description="Account numbers are encrypted at rest with AES-256-GCM and stored strictly for Admin-verified INR settlements."
            />
            <CardContent>
              <form onSubmit={handleAddBankAccount} className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Account Holder Name*"
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Bank Name (e.g. State Bank of India)*"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="11-char IFSC (e.g. SBIN0001234)*"
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm uppercase"
                />
                <input
                  type="password"
                  required
                  placeholder="Account Number (9–18 digits)*"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm"
                />
                <input
                  type="password"
                  required
                  placeholder="Confirm Account Number*"
                  value={confirmAccountNumber}
                  onChange={(e) => setConfirmAccountNumber(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm"
                />
                <label className="flex cursor-pointer items-start gap-2 text-xs text-millet-ink sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I explicitly consent to MilletConnect storing my encrypted beneficiary bank
                    account and masked reference for INR settlement payouts.
                  </span>
                </label>
                <div className="sm:col-span-2">
                  <Button type="submit" size="sm" isLoading={busy} disabled={!consentAccepted}>
                    Submit Encrypted Bank Account
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {loading && <LoadingState message="Synchronizing earnings ledger and settlements..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadWorkspace} />}

        {!loading && !error && data && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Gross Earnings"
                value={formatINR(Number(data.metrics.totalGrossPaise) / 100)}
                hint={`Net payable: ${formatINR(Number(data.metrics.totalNetPayablePaise) / 100)}`}
                icon={Banknote}
              />
              <StatCard
                label="Total Deductions"
                value={formatINR(Number(data.metrics.totalDeductionsPaise) / 100)}
                hint="Refunds, fees & approved adjustments"
                icon={CreditCard}
              />
              <StatCard
                label="Available for Settlement"
                value={formatINR(Number(data.metrics.availableForSettlementPaise) / 100)}
                hint="Delivered, captured & dispute-free"
                icon={Wallet}
                accent
              />
              <StatCard
                label="Completed Payouts"
                value={formatINR(Number(data.metrics.completedSettlementPaise) / 100)}
                hint={`Pending: ${formatINR(Number(data.metrics.pendingSettlementPaise) / 100)} • Processing: ${formatINR(Number(data.metrics.processingSettlementPaise) / 100)}`}
                icon={ShieldCheck}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3 text-xs">
              <div className="rounded-xl border border-millet-border bg-white p-3.5">
                <p className="text-millet-muted">Blocked / Pending Delivery</p>
                <p className="mt-1 text-base font-bold tabular-nums text-millet-ink">
                  {formatINR(Number(data.metrics.blockedOrPendingEligibilityPaise) / 100)}
                </p>
              </div>
              <div className="rounded-xl border border-millet-border bg-white p-3.5">
                <p className="text-millet-muted">Processing Payouts</p>
                <p className="mt-1 text-base font-bold tabular-nums text-amber-700">
                  {formatINR(Number(data.metrics.processingSettlementPaise) / 100)}
                </p>
              </div>
              <div className="rounded-xl border border-millet-border bg-white p-3.5">
                <p className="text-millet-muted">Failed Settlement Payouts</p>
                <p className="mt-1 text-base font-bold tabular-nums text-red-700">
                  {formatINR(Number(data.metrics.failedSettlementPaise) / 100)}
                </p>
              </div>
            </div>

            {/* Masked Beneficiary Bank Accounts */}
            <Card>
              <CardHeader
                title={`Beneficiary Bank Accounts (${data.bankAccounts.length})`}
                description="Masked display only — payouts require Admin-verified bank accounts."
              />
              <CardContent>
                {data.bankAccounts.length === 0 ? (
                  <EmptyState
                    title="No bank accounts added"
                    description="Add a bank account using the button above so Admin can verify it for payouts."
                  />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.bankAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="rounded-xl border border-millet-border bg-millet-cream/50 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-millet-ink">{acc.bankName}</span>
                          <VerificationBadge status={acc.verificationStatus} />
                        </div>
                        <p className="mt-1 font-mono font-semibold text-millet-green-dark">
                          {acc.maskedAccountNumber} • IFSC: {acc.ifscCode}
                        </p>
                        <p className="mt-0.5 text-millet-muted">Holder: {acc.accountHolderName}</p>
                        {acc.verificationNotes && (
                          <p className="mt-1 text-[11px] text-millet-muted">
                            Admin Note: {acc.verificationNotes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Request Settlement from Eligible Earnings */}
            {eligibleEarnings.length > 0 && (
              <Card className="border-millet-green/30 bg-millet-sage-soft/40">
                <CardHeader
                  title="Create Settlement Request"
                  description="Batch eligible earnings to send to your Admin-verified bank account."
                />
                <CardContent className="space-y-3 text-xs">
                  {verifiedBanks.length === 0 ? (
                    <p className="font-medium text-amber-800">
                      An Admin-verified bank account is required before submitting a settlement
                      request.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <select
                        aria-label="Select verified bank account"
                        value={selectedBankId}
                        onChange={(e) => setSelectedBankId(e.target.value)}
                        className="rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
                      >
                        {verifiedBanks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} ({b.maskedAccountNumber} / {b.ifscCode})
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={selectedEarningIds.length === 0 || !selectedBankId || busy}
                        isLoading={busy}
                        onClick={handleCreateSettlement}
                      >
                        Request Settlement ({selectedEarningIds.length} selected)
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Earnings Ledger Table */}
            <Card>
              <CardHeader
                title={`Immutable Earnings Ledger (${data.earnings.length})`}
                description="Order-level net proceeds become ELIGIBLE only after delivery, capture confirmation, and dispute/refund clearance."
              />
              <CardContent>
                {data.earnings.length === 0 ? (
                  <EmptyState
                    title="No earnings entries recorded yet"
                    description="Authoritative order earnings appear here once a buyer payment is captured."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-millet-border text-[11px] uppercase text-millet-muted">
                          <th className="py-2 pr-3">Select</th>
                          <th className="py-2 pr-3">Earning #</th>
                          <th className="py-2 pr-3">Order</th>
                          <th className="py-2 pr-3">Gross</th>
                          <th className="py-2 pr-3">Deductions</th>
                          <th className="py-2 pr-3">Net Payable</th>
                          <th className="py-2 pr-3">Eligibility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-millet-border/60">
                        {data.earnings.map((e) => {
                          const canSelect = e.eligibilityStatus === "ELIGIBLE" && !e.settlementId;
                          const deductions =
                            BigInt(e.refundDeductionPaise) +
                            BigInt(e.platformFeePaise) +
                            BigInt(e.otherDeductionsPaise);
                          return (
                            <tr key={e.id}>
                              <td className="py-2.5 pr-3">
                                <input
                                  type="checkbox"
                                  disabled={!canSelect}
                                  checked={selectedEarningIds.includes(e.id)}
                                  onChange={() => toggleEarningSelection(e.id)}
                                  aria-label={`Select earning ${e.earningNumber}`}
                                />
                              </td>
                              <td className="py-2.5 pr-3 font-mono font-semibold text-millet-ink">
                                {e.earningNumber}
                              </td>
                              <td className="py-2.5 pr-3 font-medium">
                                {e.purchaseOrder?.orderNumber || e.purchaseOrderId}
                              </td>
                              <td className="py-2.5 pr-3 tabular-nums">
                                {formatINR(Number(e.grossAmountPaise) / 100)}
                              </td>
                              <td className="py-2.5 pr-3 tabular-nums text-millet-muted">
                                {formatINR(Number(deductions) / 100)}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold tabular-nums text-millet-green-dark">
                                {formatINR(Number(e.netPayablePaise) / 100)}
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="space-y-0.5">
                                  <EarningStatusBadge status={e.eligibilityStatus} />
                                  {e.eligibilityReason && (
                                    <p className="max-w-xs text-[10px] text-millet-muted">
                                      {e.eligibilityReason}
                                    </p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Settlement History */}
            <Card>
              <CardHeader
                title={`Settlement History (${data.settlements.length})`}
                description="Inspect settlement batch status, masked destination account, and UTR tracking"
              />
              <CardContent className="space-y-3 text-xs">
                {data.settlements.length === 0 ? (
                  <EmptyState
                    title="No settlements requested yet"
                    description="Select eligible earnings above to submit your first settlement request."
                  />
                ) : (
                  data.settlements.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl border border-millet-border bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-millet-ink">
                            {s.settlementNumber}
                          </span>{" "}
                          <span className="font-bold text-millet-green-dark">
                            ({formatINR(Number(s.netAmountPaise) / 100)})
                          </span>
                          <p className="text-[11px] text-millet-muted">
                            Created {formatISTDate(s.createdAt)} • Bank:{" "}
                            {s.bankAccount
                              ? `${s.bankAccount.bankName} ${s.bankAccount.maskedAccountNumber}`
                              : "—"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <SettlementStatusBadge status={s.settlementStatus} />
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleInspectSettlement(s.id)}
                          >
                            View Breakdown
                          </Button>
                        </div>
                      </div>
                      {s.utrNumber && (
                        <p className="mt-1 font-mono text-[11px] text-millet-green-dark">
                          UTR Reference: {s.utrNumber}
                        </p>
                      )}
                      {s.holdReason && (
                        <p className="mt-1 text-amber-800">Hold Reason: {s.holdReason}</p>
                      )}
                      {s.rejectedReason && (
                        <p className="mt-1 text-red-700">Rejection Reason: {s.rejectedReason}</p>
                      )}
                      <SettlementStatusTimeline settlement={s} />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {selectedSettlement && (
              <Card className="border-millet-green/30">
                <CardHeader
                  title={`${selectedSettlement.settlementNumber} Line Items & Audit`}
                  description={`Gross ${formatINR(Number(selectedSettlement.grossAmountPaise) / 100)} → Net ${formatINR(Number(selectedSettlement.netAmountPaise) / 100)}`}
                  action={
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedSettlement(null)}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Close
                    </Button>
                  }
                />
                <CardContent className="space-y-3 text-xs">
                  {(selectedSettlement.lineItems ?? []).map((li) => (
                    <div
                      key={li.id}
                      className="flex items-center justify-between rounded-lg bg-millet-cream/60 px-3 py-2"
                    >
                      <div>
                        <Badge tone="cream">{li.lineType}</Badge>{" "}
                        <span className="ml-1.5 text-millet-ink">{li.description}</span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatINR(Number(li.signedAmountPaise) / 100)}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
}
