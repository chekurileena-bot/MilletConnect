"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Sprout } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ROLE_DASHBOARD_PATH } from "@/lib/constants";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import type { AuthUser } from "@/types/auth";
import { AgriImage } from "@/components/ui/AgriImage";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading: authLoading, setSession } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(ROLE_DASHBOARD_PATH[user.role]);
    }
  }, [authLoading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<{ user: AuthUser; accessToken: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuthRefresh: true,
      });
      setSession(res.data.user, res.data.accessToken);
      router.push(ROLE_DASHBOARD_PATH[res.data.user.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-millet-cream lg:grid lg:grid-cols-12">
      {/* Left Agricultural Brand Panel */}
      <div className="relative hidden overflow-hidden bg-millet-green-dark lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div className="absolute inset-0">
          <AgriImage
            src={PLATFORM_IMAGES.farmersInspecting.src}
            alt={PLATFORM_IMAGES.farmersInspecting.alt}
            priority
            className="opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#164B35] via-[#164B35]/80 to-[#164B35]/70" />
        </div>
        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white backdrop-blur">
              <Sprout className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold text-white">MilletConnect</span>
          </Link>
        </div>
        <div className="relative z-10 space-y-4">
          <h2 className="text-2xl font-bold leading-snug text-white">
            Transparent agricultural commerce for India&apos;s dryland millet value chain.
          </h2>
          <ul className="space-y-2.5 text-sm text-[#E8F3E9]">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
              Admin-verified Farmer, Buyer &amp; Carrier KYC workspaces
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
              Lab-certified lots &amp; QR batch provenance
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
              INR (₹) bulk quotes &amp; tracked dispatch workflows
            </li>
          </ul>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex min-h-screen flex-col justify-center px-4 py-12 sm:px-6 lg:col-span-7 lg:px-12">
        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="text-center lg:text-left">
            <Link href="/" className="inline-flex items-center gap-2.5 lg:hidden">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-millet-green text-white">
                <Sprout className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="text-xl font-bold text-millet-ink">MilletConnect</span>
            </Link>
            <h1 className="mt-4 text-2xl font-bold text-millet-ink lg:mt-0">
              Sign in to your account
            </h1>
            <p className="mt-1 text-sm text-millet-muted">
              Access your Farmer, Buyer, Logistics, or Admin workspace
            </p>
          </div>

          <Card>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <Input
                label="Email Address"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@organization.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />

              <Input
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />

              <Button type="submit" className="w-full" isLoading={submitting}>
                Sign In
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-millet-muted">
              New to MilletConnect?{" "}
              <Link href="/register" className="font-semibold text-millet-green hover:underline">
                Create an account
              </Link>
            </p>
          </CardContent>
            </Card>
        </div>
      </div>
    </div>
  );
}
