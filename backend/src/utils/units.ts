import { WeightUnit } from "@prisma/client";

const UNIT_FACTOR_TO_KG: Record<WeightUnit, number> = {
  KG: 1,
  QUINTAL: 100,
  TONNE: 1000,
};

export function toKilograms(amount: number, unit: WeightUnit): number {
  return amount * UNIT_FACTOR_TO_KG[unit];
}

export function fromKilograms(kg: number, targetUnit: WeightUnit): number {
  return Number((kg / UNIT_FACTOR_TO_KG[targetUnit]).toFixed(2));
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);
}
