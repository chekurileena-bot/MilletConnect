"use client";

import React, { useState } from "react";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/Button";

export function FavouriteButton({
  listingId,
  initialFavourited = false,
  onToggle,
}: {
  listingId: string;
  initialFavourited?: boolean;
  onToggle?: (isFavourited: boolean) => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [favourited, setFavourited] = useState(initialFavourited);
  const [busy, setBusy] = useState(false);

  async function handleToggle() {
    if (!user) {
      router.push("/login");
      return;
    }
    if (user.role !== "BUYER") {
      return;
    }

    setBusy(true);
    try {
      if (favourited) {
        await apiFetch(`/buyer/favourites/${listingId}`, { method: "DELETE" });
        setFavourited(false);
        onToggle?.(false);
      } else {
        await apiFetch("/buyer/favourites", {
          method: "POST",
          body: JSON.stringify({ cropListingId: listingId }),
        });
        setFavourited(true);
        onToggle?.(true);
      }
    } finally {
      setBusy(false);
    }
  }

  if (user && user.role !== "BUYER") {
    return null;
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={favourited ? "secondary" : "outline"}
      isLoading={busy}
      onClick={handleToggle}
      aria-pressed={favourited}
      aria-label={favourited ? "Remove from favourites" : "Save to favourites"}
    >
      <Heart
        className={`h-3.5 w-3.5 ${favourited ? "fill-millet-green text-millet-green" : ""}`}
        aria-hidden="true"
      />
      {favourited ? "Shortlisted" : "Shortlist"}
    </Button>
  );
}
