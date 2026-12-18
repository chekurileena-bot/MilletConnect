"use client";

import React from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function MarketplaceSearchBar({
  value,
  onChange,
  onSearch,
  placeholder = "Search by millet variety, crop title, FPO name, district, state, batch code, or grade...",
}: {
  value: string;
  onChange: (nextValue: string) => void;
  onSearch: () => void;
  placeholder?: string;
}) {
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSearch();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-millet-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search marketplace"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border border-millet-border bg-white py-2.5 pl-10 pr-4 text-sm text-millet-ink shadow-sm focus:border-millet-green focus:outline-none focus:ring-2 focus:ring-millet-green/30"
        />
      </div>
      <Button type="submit" size="md">
        Search Millets
      </Button>
    </form>
  );
}
