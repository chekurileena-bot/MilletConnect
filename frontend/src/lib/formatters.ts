import type { WeightUnit } from "@/types/auth";
import { WEIGHT_UNITS } from "./constants";

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPaiseINR(paise: string | bigint | null | undefined): string {
  if (paise === null || paise === undefined) return "₹0.00";
  const val = typeof paise === "bigint" ? paise : BigInt(paise);
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  const formattedWhole = new Intl.NumberFormat("en-IN").format(whole);
  return `${negative ? "-" : ""}₹${formattedWhole}.${frac}`;
}

export function formatWeightFromKg(kg: number, unit: WeightUnit): string {
  const unitInfo = WEIGHT_UNITS.find((u) => u.code === unit) ?? WEIGHT_UNITS[0];
  const converted = kg / unitInfo.kgFactor;
  return `${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(converted)} ${unitInfo.shortLabel}`;
}

export function formatISTDate(isoDate: string | Date): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
