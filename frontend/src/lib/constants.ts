import type { KycDocumentType, MilletType, UserRole, WeightUnit } from "@/types/auth";

export const REGIONAL_DEFAULTS = {
  country: "India",
  currency: "INR",
  currencySymbol: "₹",
  timezone: "Asia/Kolkata",
} as const;

export const WEIGHT_UNITS: { code: WeightUnit; label: string; shortLabel: string; kgFactor: number }[] = [
  { code: "KG", label: "Kilogram (kg)", shortLabel: "kg", kgFactor: 1 },
  { code: "QUINTAL", label: "Quintal (100 kg)", shortLabel: "qtl", kgFactor: 100 },
  { code: "TONNE", label: "Metric Tonne (1,000 kg)", shortLabel: "t", kgFactor: 1000 },
];

export const INITIAL_MILLET_VARIETIES: {
  code: MilletType;
  commonName: string;
  englishName: string;
  botanicalName: string;
  highlight: string;
}[] = [
  {
    code: "RAGI",
    commonName: "Ragi",
    englishName: "Finger Millet",
    botanicalName: "Eleusine coracana",
    highlight: "High-calcium rainfed staple grown across Karnataka, Tamil Nadu & Uttarakhand.",
  },
  {
    code: "JOWAR",
    commonName: "Jowar",
    englishName: "Sorghum",
    botanicalName: "Sorghum bicolor",
    highlight: "Heat-resilient Kharif & Rabi cereal ideal for D2C flours and institutional meals.",
  },
  {
    code: "BAJRA",
    commonName: "Bajra",
    englishName: "Pearl Millet",
    botanicalName: "Pennisetum glaucum",
    highlight: "Arid-zone powerhouse thriving in low-rainfall sandy soils of Rajasthan & Gujarat.",
  },
  {
    code: "FOXTAIL",
    commonName: "Foxtail Millet",
    englishName: "Kangni / Thinai",
    botanicalName: "Setaria italica",
    highlight: "Short-duration dryland crop rich in dietary fibre and slow-release energy.",
  },
  {
    code: "LITTLE",
    commonName: "Little Millet",
    englishName: "Kutki / Samai",
    botanicalName: "Panicum sumatrense",
    highlight: "Climate-adaptive grain cultivated by dryland & tribal FPO clusters.",
  },
  {
    code: "KODO",
    commonName: "Kodo Millet",
    englishName: "Kodra / Varagu",
    botanicalName: "Paspalum scrobiculatum",
    highlight: "Drought-hardy low-input millet valued by clean-label health-food brands.",
  },
];

export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Chhattisgarh",
  "Gujarat",
  "Haryana",
  "Jharkhand",
  "Karnataka",
  "Madhya Pradesh",
  "Maharashtra",
  "Odisha",
  "Rajasthan",
  "Tamil Nadu",
  "Telangana",
  "Uttar Pradesh",
  "Uttarakhand",
];

export const ROLE_DASHBOARD_PATH: Record<UserRole, string> = {
  FARMER: "/dashboard/farmer",
  BUYER: "/dashboard/buyer",
  ADMIN: "/dashboard/admin",
  LOGISTICS_PARTNER: "/dashboard/logistics",
};

export const ROLE_LABELS: Record<UserRole, string> = {
  FARMER: "Farmer / FPO",
  BUYER: "D2C & Institutional Buyer",
  ADMIN: "Platform Admin",
  LOGISTICS_PARTNER: "Logistics Partner",
};

export const KYC_DOCUMENT_LABELS: Record<KycDocumentType, string> = {
  FPO_REGISTRATION: "FPO Registration Certificate",
  LAND_RECORD_7_12: "Land / Cultivation Record (7/12 / RTC)",
  BANK_CANCELLED_CHEQUE: "Cancelled Bank Cheque / Passbook",
  FARMER_DECLARATION: "Signed Farmer Self-Declaration",
  GST_CERTIFICATE: "GST Registration Certificate",
  FSSAI_LICENSE: "FSSAI Food Business License",
  INCORPORATION_CERTIFICATE: "Certificate of Incorporation / Udyam",
  PAN_CARD_MASKED: "Masked PAN Document",
  VEHICLE_RC: "Commercial Vehicle RC",
  TRANSPORT_LICENSE: "Goods Transport / Carrier Permit",
  INSURANCE_CERTIFICATE: "Fleet Transit Insurance Certificate",
};

export const ROLE_KYC_DOCUMENT_TYPES: Record<
  Exclude<UserRole, "ADMIN">,
  KycDocumentType[]
> = {
  FARMER: [
    "FPO_REGISTRATION",
    "LAND_RECORD_7_12",
    "BANK_CANCELLED_CHEQUE",
    "FARMER_DECLARATION",
    "PAN_CARD_MASKED",
  ],
  BUYER: [
    "GST_CERTIFICATE",
    "FSSAI_LICENSE",
    "INCORPORATION_CERTIFICATE",
    "PAN_CARD_MASKED",
  ],
  LOGISTICS_PARTNER: [
    "VEHICLE_RC",
    "TRANSPORT_LICENSE",
    "INSURANCE_CERTIFICATE",
    "GST_CERTIFICATE",
    "PAN_CARD_MASKED",
  ],
};

export const HARVEST_SEASON_LABELS = {
  KHARIF: "Kharif (Monsoon)",
  RABI: "Rabi (Winter)",
  ZAID: "Zaid (Summer)",
  PERENNIAL: "Perennial",
} as const;

export const CULTIVATION_PRACTICE_LABELS = {
  CONVENTIONAL: "Conventional Dryland",
  NATURAL_ZBNF: "Natural / ZBNF",
  ORGANIC_CLAIMED: "Organic (Verification Pending)",
  ORGANIC_VERIFIED: "Organic Certified (Verified)",
} as const;

export const GRAIN_GRADE_LABELS = {
  EXPORT_GRADE: "Export Grade",
  GRADE_A: "Grade A (Premium)",
  GRADE_B: "Grade B (Standard)",
  STANDARD: "FAQ / Standard",
} as const;
