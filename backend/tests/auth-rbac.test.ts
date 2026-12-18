import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import { MilletType, UserRole, VerificationStatus } from "@prisma/client";

// Populate ephemeral test env variables before importing app/env modules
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
  "admin-1": {
    id: "admin-1",
    email: "admin@milletconnect.in",
    fullName: "Ananya Deshmukh",
    role: UserRole.ADMIN,
    isActive: true,
    farmerProfile: null,
    buyerProfile: null,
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
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return mockUsers[where.id] ?? null;
        return null;
      }),
      count: vi.fn(async () => 4),
    },
    farmerProfile: {
      findUnique: vi.fn(async () => ({
        farmOrFpoName: "Deccan Dryland Millet FPO",
        verificationStatus: VerificationStatus.VERIFIED,
      })),
      count: vi.fn(async () => 0),
    },
    buyerProfile: {
      findUnique: vi.fn(async () => ({
        organizationName: "Satvik Harvest Foods Pvt Ltd",
        verificationStatus: VerificationStatus.VERIFIED,
      })),
      count: vi.fn(async () => 0),
    },
    logisticsProfile: {
      findUnique: vi.fn(async () => ({
        id: "lp-1",
        companyName: "Sahyadri AgriFreight Solutions",
        verificationStatus: VerificationStatus.VERIFIED,
      })),
      count: vi.fn(async () => 0),
    },
    shipment: {
      findMany: vi.fn(async () => []),
    },
    milletVariety: {
      findMany: vi.fn(async () => [
        { code: MilletType.RAGI, commonName: "Ragi", englishName: "Finger Millet" },
        { code: MilletType.JOWAR, commonName: "Jowar", englishName: "Sorghum" },
        { code: MilletType.BAJRA, commonName: "Bajra", englishName: "Pearl Millet" },
        { code: MilletType.FOXTAIL, commonName: "Foxtail Millet", englishName: "Kangni / Thinai" },
        { code: MilletType.LITTLE, commonName: "Little Millet", englishName: "Kutki / Samai" },
        { code: MilletType.KODO, commonName: "Kodo Millet", englishName: "Kodra / Varagu" },
      ]),
      count: vi.fn(async () => 6),
    },
    cropListing: {
      count: vi.fn(async () => 0),
    },
    quotationRequest: {
      count: vi.fn(async () => 0),
    },
    purchaseOrder: {
      findMany: vi.fn(async () => []),
    },
    $disconnect: vi.fn(),
  },
}));

describe("Phase 1 Auth, Password Hashing, Validation & Backend RBAC", () => {
  let app: ReturnType<typeof import("../src/app").createApp>;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let verifyAccessToken: typeof import("../src/utils/jwt").verifyAccessToken;
  let hashPassword: typeof import("../src/utils/password").hashPassword;
  let verifyPassword: typeof import("../src/utils/password").verifyPassword;

  beforeAll(async () => {
    const appMod = await import("../src/app");
    const jwtMod = await import("../src/utils/jwt");
    const pwdMod = await import("../src/utils/password");
    app = appMod.createApp();
    signAccessToken = jwtMod.signAccessToken;
    verifyAccessToken = jwtMod.verifyAccessToken;
    hashPassword = pwdMod.hashPassword;
    verifyPassword = pwdMod.verifyPassword;
  });

  it("hashes and verifies passwords securely with bcrypt", async () => {
    const plain = "MilletPass@2026";
    const hash = await hashPassword(plain);
    expect(hash).not.toBe(plain);
    expect(await verifyPassword(plain, hash)).toBe(true);
    expect(await verifyPassword("WrongPassword@1", hash)).toBe(false);
  });

  it("signs and verifies JWT access tokens and rejects tampered tokens", () => {
    const token = signAccessToken({
      sub: "farmer-1",
      email: "farmer@milletconnect.in",
      role: UserRole.FARMER,
    });
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe("farmer-1");
    expect(decoded.role).toBe(UserRole.FARMER);

    expect(() => verifyAccessToken(`${token}tamper`)).toThrow();
  });

  it("returns regional India defaults on health and millet varieties endpoints", async () => {
    const healthRes = await request(app).get("/api/v1/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.currency).toBe("INR");
    expect(healthRes.body.timezone).toBe("Asia/Kolkata");

    const milletsRes = await request(app).get("/api/v1/millets/varieties");
    expect(milletsRes.status).toBe(200);
    expect(milletsRes.body.data.varieties).toHaveLength(6);
    expect(milletsRes.body.data.regional.weightUnits.map((u: { code: string }) => u.code)).toEqual([
      "KG",
      "QUINTAL",
      "TONNE",
    ]);
  });

  it("blocks unauthenticated requests to protected dashboards (401)", async () => {
    const res = await request(app).get("/api/v1/dashboard/farmer");
    expect(res.status).toBe(401);
  });

  it("blocks ADMIN self-registration via public register endpoint (400)", async () => {
    const res = await request(app).post("/api/v1/auth/register").send({
      role: "ADMIN",
      fullName: "Sneaky Admin",
      email: "sneaky@milletconnect.in",
      password: "Password@123",
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("enforces strict RBAC across Farmer, Buyer, Admin, and Logistics Partner dashboards", async () => {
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
    const adminToken = signAccessToken({
      sub: "admin-1",
      email: "admin@milletconnect.in",
      role: UserRole.ADMIN,
    });
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      email: "logistics@milletconnect.in",
      role: UserRole.LOGISTICS_PARTNER,
    });

    // Farmer allowed on farmer, forbidden on others
    expect((await request(app).get("/api/v1/dashboard/farmer").set("Authorization", `Bearer ${farmerToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/dashboard/buyer").set("Authorization", `Bearer ${farmerToken}`)).status).toBe(403);
    expect((await request(app).get("/api/v1/dashboard/admin").set("Authorization", `Bearer ${farmerToken}`)).status).toBe(403);
    expect((await request(app).get("/api/v1/dashboard/logistics").set("Authorization", `Bearer ${farmerToken}`)).status).toBe(403);

    // Buyer allowed on buyer, forbidden on farmer/admin/logistics
    expect((await request(app).get("/api/v1/dashboard/buyer").set("Authorization", `Bearer ${buyerToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/dashboard/farmer").set("Authorization", `Bearer ${buyerToken}`)).status).toBe(403);

    // Admin allowed on admin, forbidden on farmer/buyer/logistics
    expect((await request(app).get("/api/v1/dashboard/admin").set("Authorization", `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/dashboard/buyer").set("Authorization", `Bearer ${adminToken}`)).status).toBe(403);

    // Logistics allowed on logistics, forbidden on admin
    expect((await request(app).get("/api/v1/dashboard/logistics").set("Authorization", `Bearer ${logisticsToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/dashboard/admin").set("Authorization", `Bearer ${logisticsToken}`)).status).toBe(403);
  });
});
