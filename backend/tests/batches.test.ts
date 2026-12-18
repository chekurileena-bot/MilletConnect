import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { BatchStatus, InventoryAdjustmentType, MilletType } from "@prisma/client";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

describe("Milestone 3: Batch Codes, QR & Overselling Prevention Math", () => {
  let generateBatchCode: typeof import("../src/modules/batches/batches.service").generateBatchCode;
  let computeNextInventoryState: typeof import("../src/modules/batches/batches.service").computeNextInventoryState;
  let generateBatchQrDataUrl: typeof import("../src/modules/batches/batches.service").generateBatchQrDataUrl;

  beforeAll(async () => {
    const mod = await import("../src/modules/batches/batches.service");
    generateBatchCode = mod.generateBatchCode;
    computeNextInventoryState = mod.computeNextInventoryState;
    generateBatchQrDataUrl = mod.generateBatchQrDataUrl;
  });

  it("generates unique formatted batch codes and valid QR data URLs", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateBatchCode(MilletType.RAGI);
      expect(code).toMatch(/^MC-RAGI-\d{4}-[A-F0-9]{6}$/);
      codes.add(code);
    }
    expect(codes.size).toBe(20);

    const qr = await generateBatchQrDataUrl("MC-RAGI-2026-ABCDEF");
    expect(qr.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("prevents overselling, tracks low stock, and transitions status accurately", () => {
    const baseState = {
      availableQtyKg: 500,
      reservedQtyKg: 0,
      soldQtyKg: 0,
      damagedQtyKg: 0,
      lowStockThresholdKg: 100,
      currentStatus: BatchStatus.AVAILABLE,
    };

    // Reserve 420 kg -> leaves 80 kg available (LOW_STOCK)
    const afterReserve = computeNextInventoryState(baseState, {
      adjustmentType: InventoryAdjustmentType.RESERVE,
      quantityKg: 420,
      fromReserved: false,
      reason: "Buyer bulk allocation",
    });
    expect(afterReserve.nextAvailableKg).toBe(80);
    expect(afterReserve.nextReservedKg).toBe(420);
    expect(afterReserve.isLowStock).toBe(true);
    expect(afterReserve.nextStatus).toBe(BatchStatus.LOW_STOCK);

    // Attempt to reserve 100 kg when only 80 kg available -> throws INSUFFICIENT_STOCK
    expect(() =>
      computeNextInventoryState(
        {
          ...baseState,
          availableQtyKg: afterReserve.nextAvailableKg,
          reservedQtyKg: afterReserve.nextReservedKg,
          currentStatus: afterReserve.nextStatus,
        },
        {
          adjustmentType: InventoryAdjustmentType.RESERVE,
          quantityKg: 100,
          fromReserved: false,
          reason: "Oversell attempt",
        }
      )
    ).toThrow(/Insufficient available stock/);

    // Mark 420 kg reserved as sold, and mark remaining 80 kg damaged -> DEPLETED
    const afterSell = computeNextInventoryState(
      {
        ...baseState,
        availableQtyKg: 80,
        reservedQtyKg: 420,
        currentStatus: BatchStatus.LOW_STOCK,
      },
      {
        adjustmentType: InventoryAdjustmentType.MARK_SOLD,
        quantityKg: 420,
        fromReserved: true,
        reason: "Dispatched order",
      }
    );
    expect(afterSell.nextReservedKg).toBe(0);
    expect(afterSell.nextSoldKg).toBe(420);

    const afterDamage = computeNextInventoryState(
      {
        ...baseState,
        availableQtyKg: 80,
        reservedQtyKg: 0,
        soldQtyKg: 420,
        currentStatus: afterSell.nextStatus,
      },
      {
        adjustmentType: InventoryAdjustmentType.MARK_DAMAGED,
        quantityKg: 80,
        fromReserved: false,
        reason: "Moisture spoilage",
      }
    );
    expect(afterDamage.nextAvailableKg).toBe(0);
    expect(afterDamage.nextDamagedKg).toBe(80);
    expect(afterDamage.nextStatus).toBe(BatchStatus.DEPLETED);
  });
});
