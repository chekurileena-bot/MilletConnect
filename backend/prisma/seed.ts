import "dotenv/config";
import { PrismaClient, UserRole, VerificationStatus, MilletType, BuyerCategory, WeightUnit } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const defaultPassword = process.env.SEED_DEFAULT_PASSWORD || "MilletDev@2026!";
  const passwordHash = await bcrypt.hash(defaultPassword, 12);

  console.log("Seeding initial millet varieties...");
  const varieties = [
    {
      code: MilletType.RAGI,
      commonName: "Ragi",
      englishName: "Finger Millet",
      botanicalName: "Eleusine coracana",
      majorStates: ["Karnataka", "Tamil Nadu", "Uttarakhand", "Andhra Pradesh"],
      climateProfile: "Drought-hardy rainfed upland crop thriving in semi-arid red loams.",
    },
    {
      code: MilletType.JOWAR,
      commonName: "Jowar",
      englishName: "Sorghum",
      botanicalName: "Sorghum bicolor",
      majorStates: ["Maharashtra", "Karnataka", "Rajasthan", "Madhya Pradesh"],
      climateProfile: "Heat-tolerant Kharif and Rabi dryland cereal with low water footprint.",
    },
    {
      code: MilletType.BAJRA,
      commonName: "Bajra",
      englishName: "Pearl Millet",
      botanicalName: "Pennisetum glaucum",
      majorStates: ["Rajasthan", "Uttar Pradesh", "Haryana", "Gujarat"],
      climateProfile: "Extreme arid and sandy-soil resilient millet ideal for low-rainfall zones.",
    },
    {
      code: MilletType.FOXTAIL,
      commonName: "Foxtail Millet",
      englishName: "Kangni / Thinai",
      botanicalName: "Setaria italica",
      majorStates: ["Andhra Pradesh", "Karnataka", "Telangana", "Tamil Nadu"],
      climateProfile: "Short-duration dryland millet maturing in 75-90 days with minimal irrigation.",
    },
    {
      code: MilletType.LITTLE,
      commonName: "Little Millet",
      englishName: "Kutki / Samai",
      botanicalName: "Panicum sumatrense",
      majorStates: ["Madhya Pradesh", "Odisha", "Jharkhand", "Tamil Nadu"],
      climateProfile: "Resilient to both drought and waterlogging in tribal & rainfed belts.",
    },
    {
      code: MilletType.KODO,
      commonName: "Kodo Millet",
      englishName: "Kodra / Varagu",
      botanicalName: "Paspalum scrobiculatum",
      majorStates: ["Madhya Pradesh", "Chhattisgarh", "Tamil Nadu", "Maharashtra"],
      climateProfile: "Hardy gravel-soil dryland millet well suited for low-input farming.",
    },
  ];

  for (const variety of varieties) {
    await prisma.milletVariety.upsert({
      where: { code: variety.code },
      update: variety,
      create: variety,
    });
  }

  console.log("Seeding sample role accounts (Farmer, Buyer, Admin, Logistics Partner)...");

  // 1. Admin
  await prisma.user.upsert({
    where: { email: "admin@milletconnect.in" },
    update: {},
    create: {
      email: "admin@milletconnect.in",
      phone: "+919800000001",
      passwordHash,
      fullName: "Ananya Deshmukh",
      role: UserRole.ADMIN,
      country: "IN",
      currency: "INR",
      timezone: "Asia/Kolkata",
      preferredWeightUnit: WeightUnit.TONNE,
    },
  });

  // 2. Farmer / FPO
  await prisma.user.upsert({
    where: { email: "farmer@milletconnect.in" },
    update: {},
    create: {
      email: "farmer@milletconnect.in",
      phone: "+919800000002",
      passwordHash,
      fullName: "Basavaraj Gowda",
      role: UserRole.FARMER,
      country: "IN",
      currency: "INR",
      timezone: "Asia/Kolkata",
      preferredWeightUnit: WeightUnit.QUINTAL,
      farmerProfile: {
        create: {
          farmOrFpoName: "Deccan Dryland Millet FPO",
          isFpo: true,
          state: "Karnataka",
          district: "Tumakuru",
          village: "Pavagada",
          landAreaAcres: 145.5,
          primaryMillets: [MilletType.RAGI, MilletType.FOXTAIL, MilletType.JOWAR],
          verificationStatus: VerificationStatus.VERIFIED,
          verifiedAt: new Date(),
        },
      },
    },
  });

  // 3. Buyer (D2C Health-Food Brand)
  await prisma.user.upsert({
    where: { email: "buyer@milletconnect.in" },
    update: {},
    create: {
      email: "buyer@milletconnect.in",
      phone: "+919800000003",
      passwordHash,
      fullName: "Meera Nair",
      role: UserRole.BUYER,
      country: "IN",
      currency: "INR",
      timezone: "Asia/Kolkata",
      preferredWeightUnit: WeightUnit.TONNE,
      buyerProfile: {
        create: {
          organizationName: "Satvik Harvest Foods Pvt Ltd",
          buyerCategory: BuyerCategory.D2C_BRAND,
          gstin: "29AABCS1234F1Z5",
          state: "Karnataka",
          city: "Bengaluru",
          verificationStatus: VerificationStatus.VERIFIED,
          verifiedAt: new Date(),
        },
      },
    },
  });

  // 4. Logistics Partner
  await prisma.user.upsert({
    where: { email: "logistics@milletconnect.in" },
    update: {},
    create: {
      email: "logistics@milletconnect.in",
      phone: "+919800000004",
      passwordHash,
      fullName: "Rajesh Kulkarni",
      role: UserRole.LOGISTICS_PARTNER,
      country: "IN",
      currency: "INR",
      timezone: "Asia/Kolkata",
      preferredWeightUnit: WeightUnit.TONNE,
      logisticsProfile: {
        create: {
          companyName: "Sahyadri AgriFreight Solutions",
          fleetSize: 18,
          serviceStates: ["Karnataka", "Maharashtra", "Telangana", "Andhra Pradesh", "Tamil Nadu"],
          vehicleTypes: ["10-Ton Closed Container", "6-Ton Tarpaulin Truck", "Mini Pickup Van"],
          verificationStatus: VerificationStatus.VERIFIED,
          verifiedAt: new Date(),
        },
      },
    },
  });

  console.log("Seeding regional dryland warehouses...");
  const warehouses = [
    {
      code: "WH-KA-TUM-01",
      name: "Tumakuru Dryland Millet Hub",
      state: "Karnataka",
      district: "Tumakuru",
      city: "Pavagada",
      pinCode: "572202",
      capacityTonnes: 500,
      storageType: "FPO_GODOWN",
    },
    {
      code: "WH-MH-SOL-01",
      name: "Solapur Sorghum & Bajra Silo",
      state: "Maharashtra",
      district: "Solapur",
      city: "Solapur",
      pinCode: "413001",
      capacityTonnes: 750,
      storageType: "DRY_SILO",
    },
    {
      code: "WH-RJ-JOD-01",
      name: "Jodhpur Arid Grain Depot",
      state: "Rajasthan",
      district: "Jodhpur",
      city: "Jodhpur",
      pinCode: "342001",
      capacityTonnes: 600,
      storageType: "DRY_SILO",
    },
  ];

  for (const wh of warehouses) {
    await prisma.warehouse.upsert({
      where: { code: wh.code },
      update: wh,
      create: wh,
    });
  }

  console.log("Database seed completed successfully.");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
