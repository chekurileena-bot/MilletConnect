"use client";

import React, { useState } from "react";
import { Send } from "lucide-react";
import type { WeightUnit } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export function CounterOfferForm({
  defaultPrice,
  defaultQuantity,
  weightUnit,
  allowValidityEdit = false,
  submitting,
  onSubmit,
}: {
  defaultPrice: string;
  defaultQuantity: string;
  weightUnit: WeightUnit;
  allowValidityEdit?: boolean;
  submitting: boolean;
  onSubmit: (payload: {
    offeredPricePerUnitInr: number;
    offeredQuantity: number;
    message: string;
    validityDays?: number;
  }) => Promise<void>;
}) {
  const [price, setPrice] = useState(defaultPrice);
  const [qty, setQty] = useState(defaultQuantity);
  const [message, setMessage] = useState("");
  const [validityDays, setValidityDays] = useState("7");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSubmit({
      offeredPricePerUnitInr: Number(price),
      offeredQuantity: Number(qty),
      message,
      ...(allowValidityEdit ? { validityDays: Number(validityDays) } : {}),
    });
    setMessage("");
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-millet-border bg-millet-cream/60 p-3.5"
    >
      <p className="text-xs font-semibold text-millet-ink">Submit Counteroffer</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label={`Counter Price (₹/${weightUnit})`}
          name="counterPrice"
          type="number"
          step="0.01"
          min="1"
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <Input
          label={`Quantity (${weightUnit})`}
          name="counterQty"
          type="number"
          step="0.01"
          min="0.1"
          required
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
        {allowValidityEdit && (
          <Input
            label="Validity (Days)"
            name="validityDays"
            type="number"
            min="1"
            max="30"
            value={validityDays}
            onChange={(e) => setValidityDays(e.target.value)}
          />
        )}
      </div>
      <Input
        label="Negotiation Note"
        name="counterMessage"
        placeholder="Explain price/delivery adjustment..."
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <Button type="submit" size="sm" variant="secondary" isLoading={submitting}>
        <Send className="h-3.5 w-3.5" aria-hidden="true" />
        Send Counteroffer
      </Button>
    </form>
  );
}
