import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function Pagination({
  page,
  totalPages,
  totalCount,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1 && totalCount === 0) return null;

  return (
    <nav
      aria-label="Marketplace pagination"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-white px-4 py-3 text-xs"
    >
      <span className="text-millet-muted">
        Page <strong className="text-millet-ink">{page}</strong> of{" "}
        <strong className="text-millet-ink">{totalPages}</strong> ({totalCount} listing
        {totalCount === 1 ? "" : "s"})
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Previous
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
