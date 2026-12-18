"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ROLE_DASHBOARD_PATH } from "@/lib/constants";
import { LoadingState } from "@/components/ui/StateViews";

export default function DashboardIndexPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace("/login");
    } else {
      router.replace(ROLE_DASHBOARD_PATH[user.role]);
    }
  }, [user, isLoading, router]);

  return (
    <div className="mx-auto max-w-4xl p-6">
      <LoadingState message="Routing to your role workspace..." />
    </div>
  );
}
