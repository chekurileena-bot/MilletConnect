"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { ROLE_DASHBOARD_PATH, ROLE_LABELS } from "@/lib/constants";
import type { UserRole } from "@/types/auth";
import { LoadingState } from "@/components/ui/StateViews";
import { Button } from "@/components/ui/Button";

export function RoleGuard({
  allowedRole,
  children,
}: {
  allowedRole: UserRole;
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    }
  }, [isLoading, user, router]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <LoadingState message="Verifying your session and role permissions..." />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (user.role !== allowedRole) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-lg items-center justify-center p-6">
        <div className="w-full rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-bold text-millet-ink">Access Restricted</h1>
          <p className="mt-2 text-sm text-millet-muted">
            You are signed in as <strong className="text-millet-ink">{ROLE_LABELS[user.role]}</strong>. This workspace is restricted to{" "}
            <strong className="text-millet-ink">{ROLE_LABELS[allowedRole]}</strong> accounts.
          </p>
          <div className="mt-6">
            <Link href={ROLE_DASHBOARD_PATH[user.role]}>
              <Button>Go to My Dashboard</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
