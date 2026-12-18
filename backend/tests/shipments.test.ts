import crypto from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import {
  OrderStatus,
  ShipmentDocumentType,
  ShipmentExceptionStatus,
  ShipmentStatus,
  UserRole,
  VerificationStatus,
  WeightUnit,
} from "@prisma/client";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

const mockUsers: Record<
  string,
  {
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    isActive: boolean;
    farmerProfile: { verificationStatus: VerificationStatus } | null;
    buyerProfile: { verificationStatus: VerificationStatus } | null;
    logisticsProfile: { verificationStatus: VerificationStatus } | null;
  }
> = {
  "farmer-1": {
    id: "farmer-1",
    email: "farmer@milletconnect.in",
    fullName: "Basavaraj Gowda",
    role: UserRole.FARMER,
    isActive: true,
    farmerProfile: { verificationStatus: VerificationStatus.VERIFIED },
    buyerProfile: null,
    logisticsProfile: null,
  },
  "buyer-1": {
    id: "buyer-1",
    email: "buyer@milletconnect.in",
    fullName: "Meera Nair",
    role: UserRole.BUYER,
    isActive: true,
    farmerProfile: null,
    buyerProfile: { verificationStatus: VerificationStatus.VERIFIED },
    logisticsProfile: null,
  },
  "logistics-1": {
    id: "logistics-1",
    email: "logistics@milletconnect.in",
    fullName: "Rajesh Kulkarni",
    role: UserRole.LOGISTICS_PARTNER,
    isActive: true,
    farmerProfile: null,
    buyerProfile: null,
    logisticsProfile: { verificationStatus: VerificationStatus.VERIFIED },
  },
};

vi.mock("../src/config/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id) return mockUsers[where.id] ?? null;
        return null;
      }),
    },
    shipment: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findUnique: vi.fn(async () => null),
    },
    $disconnect: vi.fn(),
  },
}));

describe("Phase 6 Milestone 2 Shipment Schemas, Allocation Math, Privacy & RBAC", () => {
  let createShipmentSchema: typeof import("../src/modules/shipments/shipments.schema").createShipmentSchema;
  let listShipmentsQuerySchema: typeof import("../src/modules/shipments/shipments.schema").listShipmentsQuerySchema;
  let assignShipmentSchema: typeof import("../src/modules/shipments/shipments.schema").assignShipmentSchema;
  let schedulePickupSchema: typeof import("../src/modules/shipments/shipments.schema").schedulePickupSchema;
  let submitDeliveryProofSchema: typeof import("../src/modules/shipments/shipments.schema").submitDeliveryProofSchema;
  let resolveShipmentExceptionSchema: typeof import("../src/modules/shipments/shipments.schema").resolveShipmentExceptionSchema;
  let computeRemainingGrams: typeof import("../src/modules/shipments/shipments.service").computeRemainingGrams;
  let isStateCoveredByPartner: typeof import("../src/modules/shipments/shipments.service").isStateCoveredByPartner;
  let ALLOWED_TRACKING_TRANSITIONS: typeof import("../src/modules/shipments/shipments.service").ALLOWED_TRACKING_TRANSITIONS;
  let ALLOWED_EXCEPTION_TRANSITIONS: typeof import("../src/modules/shipments/shipments.service").ALLOWED_EXCEPTION_TRANSITIONS;
  let ROLE_ALLOWED_SHIPMENT_DOC_TYPES: typeof import("../src/modules/shipments/shipments.service").ROLE_ALLOWED_SHIPMENT_DOC_TYPES;
  let computeShipmentDelayState: typeof import("../src/modules/shipments/shipments.service").computeShipmentDelayState;
  let ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT: typeof import("../src/modules/shipments/shipments.service").ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT;
  let INACTIVE_ALLOCATION_STATUSES: typeof import("../src/modules/shipments/shipments.service").INACTIVE_ALLOCATION_STATUSES;
  let sanitizeShipmentForRole: typeof import("../src/modules/shipments/shipments.service").sanitizeShipmentForRole;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    const schemaMod = await import("../src/modules/shipments/shipments.schema");
    const serviceMod = await import("../src/modules/shipments/shipments.service");
    const jwtMod = await import("../src/utils/jwt");
    const appMod = await import("../src/app");

    createShipmentSchema = schemaMod.createShipmentSchema;
    listShipmentsQuerySchema = schemaMod.listShipmentsQuerySchema;
    assignShipmentSchema = schemaMod.assignShipmentSchema;
    schedulePickupSchema = schemaMod.schedulePickupSchema;
    submitDeliveryProofSchema = schemaMod.submitDeliveryProofSchema;
    resolveShipmentExceptionSchema = schemaMod.resolveShipmentExceptionSchema;
    computeRemainingGrams = serviceMod.computeRemainingGrams;
    isStateCoveredByPartner = serviceMod.isStateCoveredByPartner;
    ALLOWED_TRACKING_TRANSITIONS = serviceMod.ALLOWED_TRACKING_TRANSITIONS;
    ALLOWED_EXCEPTION_TRANSITIONS = serviceMod.ALLOWED_EXCEPTION_TRANSITIONS;
    ROLE_ALLOWED_SHIPMENT_DOC_TYPES = serviceMod.ROLE_ALLOWED_SHIPMENT_DOC_TYPES;
    computeShipmentDelayState = serviceMod.computeShipmentDelayState;
    ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT = serviceMod.ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT;
    INACTIVE_ALLOCATION_STATUSES = serviceMod.INACTIVE_ALLOCATION_STATUSES;
    sanitizeShipmentForRole = serviceMod.sanitizeShipmentForRole;
    signAccessToken = jwtMod.signAccessToken;
    app = appMod.createApp();
  });

  it("validates shipment payloads and rejects missing items, duplicates, zero qty, and reversed dates", () => {
    const valid = createShipmentSchema.safeParse({
      orderId: "11111111-1111-4111-8111-111111111111",
      items: [
        {
          orderItemId: "22222222-2222-4222-8222-222222222222",
          quantity: 2.5,
          weightUnit: WeightUnit.QUINTAL,
        },
      ],
      estimatedPickupAt: new Date(Date.now() + 86400000).toISOString(),
      estimatedDeliveryAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    });
    expect(valid.success).toBe(true);

    // Missing items
    expect(
      createShipmentSchema.safeParse({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [],
      }).success
    ).toBe(false);

    // Zero or negative quantity
    expect(
      createShipmentSchema.safeParse({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [{ orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 0 }],
      }).success
    ).toBe(false);

    // Duplicate orderItemId
    expect(
      createShipmentSchema.safeParse({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [
          { orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
          { orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
        ],
      }).success
    ).toBe(false);

    // Delivery earlier than pickup
    expect(
      createShipmentSchema.safeParse({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [{ orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
        estimatedPickupAt: new Date(Date.now() + 3 * 86400000).toISOString(),
        estimatedDeliveryAt: new Date(Date.now() + 86400000).toISOString(),
      }).success
    ).toBe(false);
  });

  it("computes remaining grams precisely and enforces eligible order and allocation statuses", () => {
    expect(computeRemainingGrams(500, 200)).toBe(300000);
    expect(computeRemainingGrams(500.125, 200.125)).toBe(300000);
    expect(computeRemainingGrams(100, 150)).toBe(0);

    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).toContain(OrderStatus.CONFIRMED);
    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).toContain(OrderStatus.PROCESSING);
    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).toContain(OrderStatus.READY_FOR_DISPATCH);
    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).not.toContain(OrderStatus.PENDING_CONFIRMATION);
    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).not.toContain(OrderStatus.CANCELLED);
    expect(ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT).not.toContain(OrderStatus.DISPUTED);

    expect(INACTIVE_ALLOCATION_STATUSES).toEqual([
      ShipmentStatus.CANCELLED,
      ShipmentStatus.RETURNED,
    ]);
  });

  it("masks farmer dispatch address from buyers when not dispatched from a public warehouse", () => {
    const sample = {
      originWarehouseId: null,
      dispatchAddress: "Private Plot 7, Pavagada Village",
      deliveryAddress: "Buyer Dock 12, Bengaluru",
    } as Parameters<typeof sanitizeShipmentForRole>[0];

    expect(sanitizeShipmentForRole(sample, UserRole.BUYER).dispatchAddress).toBeNull();
    expect(sanitizeShipmentForRole(sample, UserRole.FARMER).dispatchAddress).toBe(
      "Private Plot 7, Pavagada Village"
    );
    expect(sanitizeShipmentForRole(sample, UserRole.ADMIN).dispatchAddress).toBe(
      "Private Plot 7, Pavagada Village"
    );
  });

  it("enforces authentication and role authorization on shipment endpoints", async () => {
    const unauth = await request(app).get("/api/v1/shipments");
    expect(unauth.status).toBe(401);

    const buyerToken = signAccessToken({
      sub: "buyer-1",
      email: "buyer@milletconnect.in",
      role: UserRole.BUYER,
    });
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      email: "logistics@milletconnect.in",
      role: UserRole.LOGISTICS_PARTNER,
    });

    const buyerCreate = await request(app)
      .post("/api/v1/shipments")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [{ orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
      });
    expect(buyerCreate.status).toBe(403);

    const logisticsCreate = await request(app)
      .post("/api/v1/shipments")
      .set("Authorization", `Bearer ${logisticsToken}`)
      .send({
        orderId: "11111111-1111-4111-8111-111111111111",
        items: [{ orderItemId: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
      });
    expect(logisticsCreate.status).toBe(403);

    const invalidUuid = await request(app)
      .get("/api/v1/shipments/not-a-uuid")
      .set("Authorization", `Bearer ${buyerToken}`);
    expect(invalidUuid.status).toBe(400);

    // Non-admin roles rejected on admin partner listing & shipment assignment
    const farmerToken = signAccessToken({
      sub: "farmer-1",
      email: "farmer@milletconnect.in",
      role: UserRole.FARMER,
    });
    for (const token of [farmerToken, buyerToken, logisticsToken]) {
      const partnersRes = await request(app)
        .get("/api/v1/shipments/partners")
        .set("Authorization", `Bearer ${token}`);
      expect(partnersRes.status).toBe(403);

      const assignRes = await request(app)
        .patch("/api/v1/shipments/11111111-1111-4111-8111-111111111111/assignment")
        .set("Authorization", `Bearer ${token}`)
        .send({ logisticsProfileId: "22222222-2222-4222-8222-222222222222" });
      expect(assignRes.status).toBe(403);
    }
  });

  it("validates partner assignment payloads, service-state matching, and role privacy filtering", () => {
    expect(
      assignShipmentSchema.safeParse({
        logisticsProfileId: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(true);
    expect(assignShipmentSchema.safeParse({ reason: "No ID provided" }).success).toBe(false);

    expect(isStateCoveredByPartner(["Karnataka", "Maharashtra"], "karnataka")).toBe(true);
    expect(isStateCoveredByPartner(["Karnataka", "Maharashtra"], "Rajasthan")).toBe(false);
    expect(isStateCoveredByPartner(["Pan-India"], "Rajasthan")).toBe(true);

    const sampleShipment = {
      originWarehouseId: null,
      dispatchAddress: "Private Plot 7",
      deliveryAddress: "Buyer Dock 12",
      logisticsProfileId: "lp-active",
      logisticsProfile: {
        id: "lp-active",
        userId: "logistics-1",
        companyName: "Sahyadri AgriFreight Solutions",
        fleetSize: 18,
        serviceStates: ["Karnataka"],
        vehicleTypes: ["Mini Pickup Van"],
      },
      assignments: [
        { id: "a1", logisticsProfileId: "lp-old", isActive: false, reason: "Delay" },
        { id: "a2", logisticsProfileId: "lp-active", isActive: true, reason: "Reassigned" },
      ],
    } as unknown as Parameters<typeof sanitizeShipmentForRole>[0];

    const buyerView = sanitizeShipmentForRole(sampleShipment, UserRole.BUYER);
    expect(buyerView.assignments).toEqual([]);
    expect((buyerView.logisticsProfile as { userId?: string })?.userId).toBeUndefined();

    const farmerView = sanitizeShipmentForRole(sampleShipment, UserRole.FARMER);
    expect(farmerView.assignments).toEqual([]);
    expect((farmerView.logisticsProfile as { userId?: string })?.userId).toBeUndefined();

    const partnerView = sanitizeShipmentForRole(sampleShipment, UserRole.LOGISTICS_PARTNER);
    expect(partnerView.assignments).toHaveLength(1);
    expect(partnerView.assignments[0].id).toBe("a2");
    expect(partnerView.assignments[0].reason).toBeNull();
  });

  it("enforces bounded pagination parameters on shipment listing queries", async () => {
    const defaults = listShipmentsQuerySchema.parse({});
    expect(defaults.page).toBe(1);
    expect(defaults.limit).toBe(50);

    expect(listShipmentsQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(listShipmentsQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(listShipmentsQuerySchema.safeParse({ page: "2", limit: "25" }).success).toBe(true);
  });

  it("enforces pickup time validation, Milestone 4 transitions, delay exclusions, and tracking RBAC", async () => {
    // Rejects past pickup schedule
    expect(
      schedulePickupSchema.safeParse({
        estimatedPickupAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      }).success
    ).toBe(false);
    expect(
      schedulePickupSchema.safeParse({
        estimatedPickupAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      }).success
    ).toBe(true);

    // Explicit allowed tracking transition rules
    expect(ALLOWED_TRACKING_TRANSITIONS.PICKED_UP).toEqual([
      ShipmentStatus.AT_ORIGIN_WAREHOUSE,
      ShipmentStatus.IN_TRANSIT,
    ]);
    expect(ALLOWED_TRACKING_TRANSITIONS.PICKED_UP).not.toContain(ShipmentStatus.OUT_FOR_DELIVERY);
    expect(ALLOWED_TRACKING_TRANSITIONS.IN_TRANSIT).toContain(ShipmentStatus.OUT_FOR_DELIVERY);

    // Delay exclusions: DELIVERED, CANCELLED, RETURNED never marked delayed
    const pastEta = new Date(Date.now() - 86400000);
    expect(
      computeShipmentDelayState({
        status: ShipmentStatus.IN_TRANSIT,
        estimatedDeliveryAt: pastEta,
      })
    ).toBe(true);
    expect(
      computeShipmentDelayState({
        status: ShipmentStatus.DELIVERED,
        estimatedDeliveryAt: pastEta,
        explicitDelayFlag: true,
      })
    ).toBe(false);
    expect(
      computeShipmentDelayState({
        status: ShipmentStatus.CANCELLED,
        estimatedDeliveryAt: pastEta,
        explicitDelayFlag: true,
      })
    ).toBe(false);
    expect(
      computeShipmentDelayState({
        status: ShipmentStatus.RETURNED,
        estimatedDeliveryAt: pastEta,
      })
    ).toBe(false);

    // Farmer and Buyer forbidden on Milestone 4 tracking endpoints
    const farmerToken = signAccessToken({
      sub: "farmer-1",
      email: "farmer@milletconnect.in",
      role: UserRole.FARMER,
    });
    const buyerToken = signAccessToken({
      sub: "buyer-1",
      email: "buyer@milletconnect.in",
      role: UserRole.BUYER,
    });
    const sid = "11111111-1111-4111-8111-111111111111";
    for (const token of [farmerToken, buyerToken]) {
      const r1 = await request(app)
        .patch(`/api/v1/shipments/${sid}/pickup-schedule`)
        .set("Authorization", `Bearer ${token}`)
        .send({ estimatedPickupAt: new Date(Date.now() + 3600 * 1000).toISOString() });
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .patch(`/api/v1/shipments/${sid}/pickup-confirm`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(r2.status).toBe(403);

      const r3 = await request(app)
        .patch(`/api/v1/shipments/${sid}/tracking-status`)
        .set("Authorization", `Bearer ${token}`)
        .send({ status: "IN_TRANSIT", location: "Hubli" });
      expect(r3.status).toBe(403);

      const r4 = await request(app)
        .post(`/api/v1/shipments/${sid}/tracking-events`)
        .set("Authorization", `Bearer ${token}`)
        .send({ location: "Hubli", description: "Transit scan" });
      expect(r4.status).toBe(403);

      const r5 = await request(app)
        .patch(`/api/v1/shipments/${sid}/estimated-delivery`)
        .set("Authorization", `Bearer ${token}`)
        .send({ estimatedDeliveryAt: new Date(Date.now() + 3 * 86400000).toISOString() });
      expect(r5.status).toBe(403);
    }
  });

  it("validates Milestone 5 proofs, exception rules, document permissions, and Admin/Carrier RBAC", async () => {
    // Delivery proof requires positive qty and receiverName
    expect(
      submitDeliveryProofSchema.safeParse({
        receiverName: "Anand Kumar",
        deliveredQuantityKg: 500,
      }).success
    ).toBe(true);
    expect(
      submitDeliveryProofSchema.safeParse({
        receiverName: "A",
        deliveredQuantityKg: 0,
      }).success
    ).toBe(false);

    // Resolving or closing exception requires resolutionNotes >= 5 chars
    expect(
      resolveShipmentExceptionSchema.safeParse({
        status: ShipmentExceptionStatus.RESOLVED,
        resolutionNotes: "No",
      }).success
    ).toBe(false);
    expect(
      resolveShipmentExceptionSchema.safeParse({
        status: ShipmentExceptionStatus.RESOLVED,
        resolutionNotes: "Approved replacement batch dispatch",
      }).success
    ).toBe(true);

    expect(ALLOWED_EXCEPTION_TRANSITIONS.OPEN).toContain(ShipmentExceptionStatus.RESOLVED);
    expect(ALLOWED_EXCEPTION_TRANSITIONS.CLOSED).toEqual([]);
    expect(ROLE_ALLOWED_SHIPMENT_DOC_TYPES.BUYER).toContain(ShipmentDocumentType.DELIVERY_PROOF);
    expect(ROLE_ALLOWED_SHIPMENT_DOC_TYPES.BUYER).not.toContain(ShipmentDocumentType.RETURN_RECEIPT);

    const farmerToken = signAccessToken({
      sub: "farmer-1",
      email: "farmer@milletconnect.in",
      role: UserRole.FARMER,
    });
    const buyerToken = signAccessToken({
      sub: "buyer-1",
      email: "buyer@milletconnect.in",
      role: UserRole.BUYER,
    });
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      email: "logistics@milletconnect.in",
      role: UserRole.LOGISTICS_PARTNER,
    });
    const sid = "11111111-1111-4111-8111-111111111111";
    const eid = "22222222-2222-4222-8222-222222222222";

    // Farmer & Buyer forbidden on proofs, delivery failure, exceptions create, return initiation, return adjustment
    for (const token of [farmerToken, buyerToken]) {
      expect(
        (
          await request(app)
            .patch(`/api/v1/shipments/${sid}/delivery-failure`)
            .set("Authorization", `Bearer ${token}`)
            .send({ failureReason: "Gate locked at buyer dock" })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/api/v1/shipments/${sid}/exceptions`)
            .set("Authorization", `Bearer ${token}`)
            .send({ exceptionType: "DELAY", title: "Blocked", description: "Highway blocked" })
        ).status
      ).toBe(403);
    }

    // Non-admin roles (including Logistics Partner) forbidden on Admin-only endpoints
    for (const token of [farmerToken, buyerToken, logisticsToken]) {
      expect(
        (
          await request(app)
            .get("/api/v1/shipments/exceptions")
            .set("Authorization", `Bearer ${token}`)
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/shipments/${sid}/exceptions/${eid}`)
            .set("Authorization", `Bearer ${token}`)
            .send({ status: "RESOLVED", resolutionNotes: "Resolved by unauthorized user" })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/api/v1/shipments/${sid}/return-initiation`)
            .set("Authorization", `Bearer ${token}`)
            .send({ returnReason: "Damaged sacks", returnQuantityKg: 100 })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/api/v1/shipments/${sid}/return-inventory-adjustment`)
            .set("Authorization", `Bearer ${token}`)
            .send({ batchId: eid, quantityKg: 100, reason: "Unauthorized stock restore" })
        ).status
      ).toBe(403);
    }
  });
});
