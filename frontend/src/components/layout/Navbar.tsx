"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Menu, Sprout, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { ROLE_DASHBOARD_PATH } from "@/lib/constants";
import { Button } from "@/components/ui/Button";

const NAV_LINKS = [
  { label: "Home", href: "/" },
  { label: "Marketplace", href: "/marketplace" },
  { label: "About Us", href: "/#about" },
  { label: "How It Works", href: "/#how-it-works" },
  { label: "Contact", href: "/#contact" },
];

export function Navbar() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-millet-border bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-millet-green"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-millet-green text-white shadow-sm">
            <Sprout className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <span className="block text-base font-bold tracking-tight text-millet-ink">
              MilletConnect
            </span>
            <span className="block text-[11px] font-medium text-millet-muted">
              Indian Agri-Trade Value Chain
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className={`text-sm font-medium transition-colors hover:text-millet-green ${
                item.href === "/marketplace" ? "font-semibold text-millet-green" : "text-millet-ink/80"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <span className="hidden rounded-full border border-millet-border bg-millet-cream px-2.5 py-1 text-[11px] font-medium text-millet-muted xl:inline-flex">
            India • ₹ INR
          </span>
          {user ? (
            <>
              <Link href={ROLE_DASHBOARD_PATH[user.role]}>
                <Button size="sm">Open Dashboard</Button>
              </Link>
              <Button variant="outline" size="sm" onClick={logout}>
                Sign Out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Login
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm">Get Started</Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="rounded-lg border border-millet-border p-2 text-millet-ink hover:bg-millet-cream md:hidden"
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-millet-border bg-white px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`rounded-lg px-2 py-1.5 text-sm font-medium ${
                  item.href === "/marketplace"
                    ? "bg-millet-sage-soft font-semibold text-millet-green"
                    : "text-millet-ink hover:bg-millet-cream"
                }`}
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-1 flex flex-col gap-2 border-t border-millet-border pt-3">
              {user ? (
                <>
                  <Link href={ROLE_DASHBOARD_PATH[user.role]} onClick={() => setMobileOpen(false)}>
                    <Button className="w-full">Open Dashboard</Button>
                  </Link>
                  <Button variant="outline" className="w-full" onClick={logout}>
                    Sign Out
                  </Button>
                </>
              ) : (
                <>
                  <Link href="/login" onClick={() => setMobileOpen(false)}>
                    <Button variant="outline" className="w-full">
                      Login
                    </Button>
                  </Link>
                  <Link href="/register" onClick={() => setMobileOpen(false)}>
                    <Button className="w-full">Get Started</Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
