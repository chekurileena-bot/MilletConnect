export type UserRole = "FARMER" | "BUYER" | "ADMIN" | "LOGISTICS_PARTNER";

export type VerificationStatus = "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED";

export type WeightUnit = "KG" | "QUINTAL" | "TONNE";

export type MilletType = "RAGI" | "JOWAR" | "BAJRA" | "FOXTAIL" | "LITTLE" | "KODO";

export type BuyerCategory = "D2C_BRAND" | "INSTITUTIONAL" | "PROCESSOR";

export type KycDocumentType =
  | "FPO_REGISTRATION"
  | "LAND_RECORD_7_12"
  | "BANK_CANCELLED_CHEQUE"
  | "FARMER_DECLARATION"
  | "GST_CERTIFICATE"
  | "FSSAI_LICENSE"
  | "INCORPORATION_CERTIFICATE"
  | "PAN_CARD_MASKED"
  | "VEHICLE_RC"
  | "TRANSPORT_LICENSE"
  | "INSURANCE_CERTIFICATE";

export type MalwareScanStatus = "PENDING" | "CLEAN" | "INFECTED" | "FAILED";

export type VerificationAction =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "RESUBMISSION_REQUESTED"
  | "APPROVED"
  | "REJECTED";

export interface FarmerProfile {
  id: string;
  userId: string;
  farmOrFpoName: string;
  isFpo: boolean;
  state: string;
  district: string;
  village: string | null;
  addressLine: string | null;
  pinCode: string | null;
  landAreaAcres: string | null;
  farmingExperienceYears: number | null;
  primaryMillets: MilletType[];
  identityReferenceMasked?: string | null;
  verificationConsentAt?: string | null;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  resubmissionCount?: number;
  lastSubmittedAt?: string | null;
}

export interface BuyerProfile {
  id: string;
  userId: string;
  organizationName: string;
  buyerCategory: BuyerCategory;
  gstin: string | null;
  fssaiNumber: string | null;
  panMasked: string | null;
  state: string;
  city: string;
  addressLine: string | null;
  pinCode: string | null;
  verificationConsentAt?: string | null;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  resubmissionCount?: number;
  lastSubmittedAt?: string | null;
}

export interface LogisticsProfile {
  id: string;
  userId: string;
  companyName: string;
  fleetSize: number;
  serviceStates: string[];
  vehicleTypes: string[];
  registrationNumber: string | null;
  addressLine: string | null;
  pinCode: string | null;
  verificationConsentAt?: string | null;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  resubmissionCount?: number;
  lastSubmittedAt?: string | null;
}

export interface KycDocumentItem {
  id: string;
  role: UserRole;
  documentType: KycDocumentType;
  maskedIdentifier: string | null;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  scanStatus: MalwareScanStatus;
  status: VerificationStatus;
  retentionUntil: string;
  uploadedAt: string;
}

export interface VerificationHistoryItem {
  id: string;
  action: VerificationAction;
  previousStatus: VerificationStatus;
  newStatus: VerificationStatus;
  reason: string | null;
  notes: string | null;
  createdAt: string;
  reviewer?: {
    id: string;
    fullName: string;
    email?: string;
    role?: UserRole;
  } | null;
}

export interface AuthUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  country: string;
  currency: string;
  timezone: string;
  preferredWeightUnit: WeightUnit;
  createdAt: string;
  farmerProfile: FarmerProfile | null;
  buyerProfile: BuyerProfile | null;
  logisticsProfile: LogisticsProfile | null;
  kycDocuments?: KycDocumentItem[];
  targetVerifications?: VerificationHistoryItem[];
}

export interface AdminApplicationSummary {
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  entityName: string;
  location: string;
  verificationStatus: VerificationStatus;
  resubmissionCount: number;
  lastSubmittedAt: string | null;
  documentCount: number;
  createdAt: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  code?: string;
  details?: Record<string, string[]>;
}

export type HarvestSeason = "KHARIF" | "RABI" | "ZAID" | "PERENNIAL";

export type CultivationPractice =
  | "CONVENTIONAL"
  | "ORGANIC_CLAIMED"
  | "ORGANIC_VERIFIED"
  | "NATURAL_ZBNF";

export type CropListingStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "SOLD_OUT" | "ARCHIVED";

export type BatchStatus =
  | "AVAILABLE"
  | "LOW_STOCK"
  | "RESERVED"
  | "DEPLETED"
  | "QUARANTINED"
  | "ARCHIVED";

export type InventoryAdjustmentType =
  | "INITIAL_STOCK"
  | "ADD_STOCK"
  | "RESERVE"
  | "RELEASE_RESERVATION"
  | "MARK_SOLD"
  | "MARK_DAMAGED"
  | "CORRECTION";

export type GrainGrade = "GRADE_A" | "GRADE_B" | "EXPORT_GRADE" | "STANDARD";

export type QualityCertificationStatus = "PENDING" | "UNDER_REVIEW" | "APPROVED" | "REJECTED";

export type BatchMovementType =
  | "HARVEST_INTAKE"
  | "WAREHOUSE_IN"
  | "WAREHOUSE_TRANSFER"
  | "QUALITY_SAMPLING"
  | "DISPATCH_OUT";

export interface WarehouseItem {
  id: string;
  code: string;
  name: string;
  state: string;
  district: string;
  city: string;
  pinCode: string;
  capacityTonnes: string;
  storageType: string;
}

export interface CropListingItem {
  id: string;
  farmerProfileId: string;
  milletType: MilletType;
  varietyName: string;
  title: string;
  description: string | null;
  quantity: string;
  weightUnit: WeightUnit;
  quantityKg: string;
  pricePerUnitInr: string;
  pricePerKgInr: string;
  harvestDate: string;
  harvestSeason: HarvestSeason;
  cultivationState: string;
  cultivationDistrict: string;
  cultivationVillage: string | null;
  cultivationPractice: CultivationPractice;
  organicEvidenceSubmitted: boolean;
  organicVerified: boolean;
  imageUrls: string[];
  status: CropListingStatus;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  batches?: {
    id: string;
    batchCode: string;
    availableQtyKg: string;
    reservedQtyKg: string;
    soldQtyKg: string;
    damagedQtyKg: string;
    isLowStock: boolean;
    status: BatchStatus;
  }[];
}

export interface InventoryAdjustmentItem {
  id: string;
  adjustmentType: InventoryAdjustmentType;
  quantityDeltaKg: string;
  previousAvailableKg: string;
  newAvailableKg: string;
  reason: string;
  createdAt: string;
  actor?: { id: string; fullName: string; role: UserRole };
}

export interface QualityCertificationItem {
  id: string;
  batchId: string;
  moisturePercent: string;
  grainPurityPercent: string;
  foreignMatterPercent: string;
  grainGrade: GrainGrade;
  inspectionDate: string;
  labName: string;
  certificationRef: string;
  isOrganicCert: boolean;
  reportOriginalName: string | null;
  status: QualityCertificationStatus;
  adminRemarks: string | null;
  reviewedAt: string | null;
  createdAt: string;
  submittedBy?: { id: string; fullName: string; email: string };
  batch?: {
    id: string;
    batchCode: string;
    farmerProfile?: { farmOrFpoName: string; state: string; district: string };
    cropListing?: {
      id?: string;
      title: string;
      milletType: MilletType;
      varietyName: string;
      cultivationPractice?: CultivationPractice;
      organicVerified?: boolean;
    };
  };
}

export interface BatchMovementItem {
  id: string;
  movementType: BatchMovementType;
  quantityKg: string;
  locationLabel: string;
  notes: string | null;
  movedAt: string;
  fromWarehouse?: { id: string; code: string; name: string } | null;
  toWarehouse?: { id: string; code: string; name: string } | null;
}

export interface BatchTraceabilityEventItem {
  id: string;
  stage: string;
  title: string;
  location: string;
  details: string | null;
  occurredAt: string;
}

export interface InventoryBatchItem {
  id: string;
  batchCode: string;
  cropListingId: string;
  warehouseId: string | null;
  initialQtyKg: string;
  availableQtyKg: string;
  reservedQtyKg: string;
  soldQtyKg: string;
  damagedQtyKg: string;
  lowStockThresholdKg: string;
  isLowStock: boolean;
  status: BatchStatus;
  createdAt: string;
  updatedAt: string;
  cropListing?: CropListingItem;
  warehouse?: WarehouseItem | null;
  adjustments?: InventoryAdjustmentItem[];
  movements?: BatchMovementItem[];
  certifications?: QualityCertificationItem[];
  traceabilityEvents?: BatchTraceabilityEventItem[];
}

export interface PublicTraceabilityData {
  batchCode: string;
  status: BatchStatus;
  initialQtyKg: string;
  availableQtyKg: string;
  registeredAt: string;
  traceabilityUrl: string;
  qrCodeDataUrl: string;
  crop: {
    milletType: MilletType;
    varietyName: string;
    title: string;
    harvestDate: string;
    harvestSeason: HarvestSeason;
    cultivationState: string;
    cultivationDistrict: string;
    cultivationPractice: CultivationPractice;
    organicVerified: boolean;
    imageUrls: string[];
  };
  origin: {
    farmOrFpoName: string;
    isFpo: boolean;
    district: string;
    state: string;
    isVerifiedSupplier: boolean;
  };
  warehouse: {
    code: string;
    name: string;
    city: string;
    district: string;
    state: string;
    storageType: string;
  } | null;
  approvedCertifications: {
    id: string;
    moisturePercent: string;
    grainPurityPercent: string;
    foreignMatterPercent: string;
    grainGrade: GrainGrade;
    inspectionDate: string;
    labName: string;
    certificationRef: string;
    isOrganicCert: boolean;
    reviewedAt: string | null;
  }[];
  movements: {
    id: string;
    movementType: BatchMovementType;
    quantityKg: string;
    locationLabel: string;
    movedAt: string;
  }[];
  timeline: BatchTraceabilityEventItem[];
}

export interface FarmerAnalyticsData {
  summary: {
    totalListings: number;
    activeListings: number;
    draftListings: number;
    totalBatches: number;
    lowStockBatches: number;
    approvedCertifications: number;
    totalInitialKg: number;
    totalAvailableKg: number;
    totalReservedKg: number;
    totalSoldKg: number;
    totalDamagedKg: number;
    estimatedInventoryValueInr: number;
  };
  byMillet: {
    milletType: MilletType;
    availableKg: number;
    soldKg: number;
    batchCount: number;
  }[];
  lowStockAlerts: {
    batchId: string;
    batchCode: string;
    varietyName: string;
    availableQtyKg: number;
    lowStockThresholdKg: number;
    warehouseName: string | null;
  }[];
}

export interface MarketplaceListingItem {
  id: string;
  title: string;
  description: string | null;
  milletType: MilletType;
  varietyName: string;
  listedQuantity: number;
  weightUnit: WeightUnit;
  availableQtyKg: number;
  minOrderQtyKg: number | null;
  pricing: {
    currency: string;
    perKg: number;
    perQuintal: number;
    perTonne: number;
  };
  harvestDate: string;
  harvestSeason: HarvestSeason;
  cultivationState: string;
  cultivationDistrict: string;
  cultivationPractice: CultivationPractice;
  organicVerified: boolean;
  imageUrls: string[];
  createdAt: string;
  supplier: {
    id: string;
    farmOrFpoName: string;
    isFpo: boolean;
    district: string;
    state: string;
    verificationStatus: VerificationStatus;
  };
  quality: {
    isCertified: boolean;
    grade: GrainGrade | null;
    moisturePercent: number | null;
    grainPurityPercent: number | null;
    foreignMatterPercent: number | null;
    labName: string | null;
    certificationRef: string | null;
    inspectionDate: string | null;
    isOrganicCert: boolean;
  };
  batches: {
    id: string;
    batchCode: string;
    availableQtyKg: number;
    status: BatchStatus;
    warehouse: {
      code: string;
      name: string;
      district: string;
      state: string;
    } | null;
    traceabilityUrl: string;
  }[];
}

export interface MarketplaceCategoryItem {
  id: string;
  code: MilletType;
  commonName: string;
  englishName: string;
  botanicalName: string;
  majorStates: string[];
  climateProfile: string;
  activeListingCount: number;
  availableQtyKg: number;
  minPricePerKgInr: number | null;
}

export interface MarketplaceSupplierSummary {
  id: string;
  farmOrFpoName: string;
  isFpo: boolean;
  district: string;
  state: string;
  primaryMillets: MilletType[];
  verificationStatus: VerificationStatus;
  farmingExperienceYears?: number | null;
  landAreaAcres?: number | null;
  verifiedAt?: string | null;
  activeListingCount?: number;
}

export interface MarketplaceFeaturedData {
  categories: MarketplaceCategoryItem[];
  recentListings: MarketplaceListingItem[];
  certifiedListings: MarketplaceListingItem[];
  featuredSuppliers: MarketplaceSupplierSummary[];
  featuredBatches: {
    id: string;
    batchCode: string;
    availableQtyKg: number;
    traceabilityUrl: string;
    listingId: string;
    title: string;
    milletType: MilletType;
    varietyName: string;
    supplierName: string;
    grade: GrainGrade | null;
  }[];
}

export interface MarketplacePagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export interface BuyerFavouriteItem {
  favouriteId: string;
  cropListingId: string;
  createdAt: string;
  listing: {
    id: string;
    title: string;
    milletType: MilletType;
    varietyName: string;
    availableQtyKg: number;
    organicVerified: boolean;
    approvedGrade: GrainGrade | null;
    cultivationState: string;
    cultivationDistrict: string;
    pricing: {
      currency: string;
      perKg: number;
      perQuintal: number;
      perTonne: number;
    };
    supplier: {
      id: string;
      farmOrFpoName: string;
      isFpo: boolean;
      verificationStatus: VerificationStatus;
    };
  };
}

export interface BuyerSavedSearchItem {
  id: string;
  name: string;
  query: string | null;
  filters: Record<string, string | boolean | null>;
  createdAt: string;
  updatedAt: string;
}

export interface BuyerSearchHistoryItem {
  id: string;
  query: string | null;
  filters: Record<string, string | boolean | null>;
  resultCount: number;
  searchedAt: string;
}

export interface BuyerRecentlyViewedItem {
  viewedAt: string;
  listing: MarketplaceListingItem;
}

export type QuotationRequestStatus =
  | "OPEN"
  | "NEGOTIATING"
  | "ACCEPTED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type NegotiationActionType =
  | "INITIAL_OFFER"
  | "COUNTER_OFFER"
  | "ACCEPT_OFFER"
  | "REJECT_OFFER"
  | "WITHDRAW_OFFER"
  | "EXPIRE_OFFER";

export type QuotationStatus =
  | "ACTIVE"
  | "ACCEPTED"
  | "EXPIRED"
  | "CONVERTED_TO_ORDER"
  | "CANCELLED";

export type OrderStatus =
  | "PENDING_CONFIRMATION"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY_FOR_DISPATCH"
  | "DISPATCHED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED"
  | "DISPUTED";

export type DisputeStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "CLOSED";

export interface NegotiationOfferItem {
  id: string;
  action: NegotiationActionType;
  offeredPricePerUnitInr: string;
  offeredPricePerKgInr: string;
  offeredQuantity: string;
  offeredQtyKg: string;
  notes: string | null;
  createdAt: string;
  sender: { id: string; fullName: string; role: UserRole };
}

export interface QuotationItem {
  id: string;
  quotationNumber: string;
  quotationRequestId: string;
  quantity: string;
  weightUnit: WeightUnit;
  quantityKg: string;
  agreedPricePerUnitInr: string;
  agreedPricePerKgInr: string;
  subtotalInr: string;
  taxInr: string;
  totalAmountInr: string;
  deliveryTerms: string;
  validUntil: string;
  status: QuotationStatus;
  createdAt: string;
  buyerProfile?: {
    id: string;
    userId: string;
    organizationName: string;
    gstin: string | null;
    city: string;
    state: string;
  };
  farmerProfile?: {
    id: string;
    userId: string;
    farmOrFpoName: string;
    district: string;
    state: string;
  };
  cropListing?: {
    id: string;
    title: string;
    milletType: MilletType;
    varietyName: string;
  };
  batch?: {
    id: string;
    batchCode: string;
    availableQtyKg: string;
  };
  purchaseOrder?: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
  } | null;
}

export interface QuotationRequestItem {
  id: string;
  requestNumber: string;
  requestedQuantity: string;
  weightUnit: WeightUnit;
  requestedQtyKg: string;
  proposedPricePerUnitInr: string;
  proposedPricePerKgInr: string;
  currentQuantity: string;
  currentQtyKg: string;
  currentPricePerUnitInr: string;
  currentPricePerKgInr: string;
  lastOfferByUserId: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryPinCode: string;
  preferredDeliveryDate: string;
  buyerRequirements: string | null;
  validityExpiresAt: string;
  status: QuotationRequestStatus;
  createdAt: string;
  updatedAt: string;
  buyerProfile: {
    id: string;
    userId: string;
    organizationName: string;
    city: string;
    state: string;
  };
  farmerProfile: {
    id: string;
    userId: string;
    farmOrFpoName: string;
    district: string;
    state: string;
  };
  cropListing: {
    id: string;
    title: string;
    milletType: MilletType;
    varietyName: string;
    weightUnit: WeightUnit;
    pricePerUnitInr: string;
    pricePerKgInr: string;
  };
  batch: {
    id: string;
    batchCode: string;
    availableQtyKg: string;
    status: BatchStatus;
  };
  offers: NegotiationOfferItem[];
  quotation: QuotationItem | null;
}

export interface OrderStatusHistoryItem {
  id: string;
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  remarks: string | null;
  createdAt: string;
  updatedBy: { id: string; fullName: string; role: UserRole };
}

export interface OrderDisputeItem {
  id: string;
  orderId: string;
  reason: string;
  description: string;
  status: DisputeStatus;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  raisedBy: { id: string; fullName: string; role: UserRole };
  resolvedBy?: { id: string; fullName: string } | null;
  order?: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmountInr: string;
    buyerProfile: { organizationName: string };
    farmerProfile: { farmOrFpoName: string };
  };
}

export interface PurchaseOrderRecord {
  id: string;
  orderNumber: string;
  quotationId: string;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryPinCode: string;
  deliveryInstructions: string | null;
  expectedDeliveryDate: string;
  subtotalInr: string;
  taxInr: string;
  platformChargeInr: string;
  totalAmountInr: string;
  status: OrderStatus;
  cancelledAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  buyerProfile: {
    id: string;
    userId: string;
    organizationName: string;
    gstin: string | null;
    city: string;
    state: string;
  };
  farmerProfile: {
    id: string;
    userId: string;
    farmOrFpoName: string;
    district: string;
    state: string;
  };
  quotation: {
    id: string;
    quotationNumber: string;
    deliveryTerms: string;
  };
  items: {
    id: string;
    milletType: MilletType;
    varietyName: string;
    quantity: string;
    weightUnit: WeightUnit;
    quantityKg: string;
    agreedUnitPriceInr: string;
    agreedPricePerKgInr: string;
    lineTotalInr: string;
    batch: { id: string; batchCode: string; status: BatchStatus };
    cropListing: { id: string; title: string };
  }[];
  statusHistory: OrderStatusHistoryItem[];
  paymentRecord: {
    id: string;
    status: string;
    currency: string;
    expectedAmountPaise: string;
    notes: string | null;
  } | null;
  disputes: OrderDisputeItem[];
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export type ShipmentStatus =
  | "CREATED"
  | "PARTNER_ASSIGNED"
  | "PICKUP_SCHEDULED"
  | "PICKED_UP"
  | "AT_ORIGIN_WAREHOUSE"
  | "IN_TRANSIT"
  | "AT_DESTINATION_WAREHOUSE"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "RETURN_INITIATED"
  | "RETURNED"
  | "CANCELLED";

export type ShipmentDocumentType =
  | "PICKUP_PROOF"
  | "DELIVERY_PROOF"
  | "DISPATCH_MANIFEST"
  | "WAYBILL"
  | "RETURN_RECEIPT"
  | "EXCEPTION_EVIDENCE";

export type ProofStage = "PICKUP" | "DELIVERY";

export type ShipmentExceptionType =
  | "DAMAGE"
  | "DELAY"
  | "MISSING_ITEMS"
  | "DELIVERY_FAILED"
  | "QUALITY_ISSUE"
  | "ROUTE_DISRUPTION"
  | "OTHER";

export type ExceptionSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ShipmentExceptionStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "CLOSED";

export interface ShipmentItemRecord {
  id: string;
  orderItemId: string;
  batchId: string;
  milletType: MilletType;
  varietyName: string;
  quantity: string;
  weightUnit: WeightUnit;
  quantityKg: string;
  deliveredQuantityKg: string;
  batch?: { id: string; batchCode: string; status: BatchStatus };
}

export interface ShipmentStatusHistoryItem {
  id: string;
  previousStatus: ShipmentStatus | null;
  newStatus: ShipmentStatus;
  location: string | null;
  remarks: string | null;
  createdAt: string;
  updatedBy: { id: string; fullName: string; role: UserRole };
}

export interface ShipmentTrackingEventItem {
  id: string;
  status: ShipmentStatus;
  eventType: string;
  location: string;
  city: string | null;
  state: string | null;
  description: string;
  estimatedDeliveryAt: string | null;
  occurredAt: string;
  actor: { id: string; fullName: string; role: UserRole };
}

export interface ShipmentAssignmentItem {
  id: string;
  logisticsProfileId: string;
  previousLogisticsProfileId: string | null;
  reason: string | null;
  isActive: boolean;
  assignedAt: string;
  unassignedAt: string | null;
  logisticsProfile: { id: string; companyName: string };
  assignedBy: { id: string; fullName: string; role: UserRole };
}

export interface ShipmentDocumentItem {
  id: string;
  documentType: ShipmentDocumentType;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum?: string;
  scanStatus: MalwareScanStatus;
  notes: string | null;
  uploadedAt: string;
}

export interface DeliveryProofItem {
  id: string;
  proofStage: ProofStage;
  documentId: string | null;
  receiverName: string | null;
  receiverRoleOrRelation: string | null;
  deliveredQuantityKg: string | null;
  conditionNotes: string | null;
  confirmedAt: string;
}

export interface ShipmentExceptionItem {
  id: string;
  shipmentId: string;
  exceptionType: ShipmentExceptionType;
  severity: ExceptionSeverity;
  title: string;
  description: string;
  affectedQuantityKg: string | null;
  status: ShipmentExceptionStatus;
  resolutionNotes: string | null;
  resolutionAction: string | null;
  resolvedAt: string | null;
  createdAt: string;
  raisedBy?: { id: string; fullName: string; role: UserRole };
  resolvedBy?: { id: string; fullName: string; role: UserRole } | null;
  shipment?: {
    id: string;
    shipmentNumber: string;
    status: ShipmentStatus;
    originDistrict: string;
    originState: string;
    destinationCity: string;
    destinationState: string;
    totalWeightKg: string;
    order?: { id: string; orderNumber: string };
    logisticsProfile?: { id: string; companyName: string } | null;
  };
}

export interface ShipmentRecord {
  id: string;
  shipmentNumber: string;
  orderId: string;
  farmerProfileId: string;
  buyerProfileId: string;
  logisticsProfileId: string | null;
  originWarehouseId: string | null;
  status: ShipmentStatus;
  originLabel: string;
  originDistrict: string;
  originState: string;
  originPinCode: string | null;
  dispatchAddress: string | null;
  destinationLabel: string;
  destinationCity: string;
  destinationState: string;
  destinationPinCode: string;
  deliveryAddress: string;
  vehicleNumber: string | null;
  driverName: string | null;
  driverPhoneMasked: string | null;
  ewayBillNumber: string | null;
  totalWeightKg: string;
  weightUnit: WeightUnit;
  estimatedPickupAt: string | null;
  actualPickupAt: string | null;
  estimatedDeliveryAt: string | null;
  actualDeliveryAt: string | null;
  isDelayed: boolean;
  delayReason: string | null;
  failureReason: string | null;
  cancelledAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    expectedDeliveryDate: string;
  };
  farmerProfile: {
    id: string;
    userId: string;
    farmOrFpoName: string;
    district: string;
    state: string;
  };
  buyerProfile: {
    id: string;
    userId: string;
    organizationName: string;
    buyerCategory: BuyerCategory;
    city: string;
    state: string;
  };
  logisticsProfile: {
    id: string;
    userId?: string;
    companyName: string;
    fleetSize: number;
    serviceStates: string[];
    vehicleTypes: string[];
  } | null;
  originWarehouse: {
    id: string;
    code: string;
    name: string;
    city: string;
    district: string;
    state: string;
    pinCode: string;
  } | null;
  items: ShipmentItemRecord[];
  statusHistory: ShipmentStatusHistoryItem[];
  trackingEvents: ShipmentTrackingEventItem[];
  assignments: ShipmentAssignmentItem[];
  documents: ShipmentDocumentItem[];
  deliveryProofs: DeliveryProofItem[];
  exceptions: ShipmentExceptionItem[];
}

export interface EligibleLogisticsPartnerItem {
  id: string;
  userId: string;
  companyName: string;
  fleetSize: number;
  serviceStates: string[];
  vehicleTypes: string[];
  verificationStatus: VerificationStatus;
}

export type PaymentStatus =
  | "CREATED"
  | "PENDING"
  | "AUTHORIZED"
  | "CAPTURED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED";

export type PaymentAttemptStatus =
  | "INITIATED"
  | "PENDING_GATEWAY"
  | "AUTHORIZED"
  | "CAPTURED"
  | "FAILED"
  | "EXPIRED"
  | "ABANDONED";

export interface PaymentAttemptItem {
  id: string;
  attemptNumber: number;
  gatewayProvider: "RAZORPAY" | "MANUAL_OFFLINE";
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  attemptStatus: PaymentAttemptStatus;
  amountPaise: string;
  currency: "INR";
  failureCode: string | null;
  failureReason: string | null;
  initiatedAt: string;
  completedAt: string | null;
}

export interface PaymentTransactionItem {
  id: string;
  transactionNumber: string;
  transactionType: string;
  amountPaise: string;
  currency: "INR";
  gatewayRef: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface PaymentRecordItem {
  id: string;
  paymentNumber: string;
  purchaseOrderId: string;
  buyerProfileId?: string;
  expectedAmountPaise: string;
  capturedAmountPaise: string;
  refundedAmountPaise: string;
  currency: "INR";
  paymentStatus: PaymentStatus;
  paymentMethod?: string | null;
  gatewayProvider: "RAZORPAY" | "MANUAL_OFFLINE";
  activeGatewayOrderId?: string | null;
  capturedGatewayPaymentId?: string | null;
  expiresAt?: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  purchaseOrder: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    subtotalInr: string;
    taxInr: string;
    platformChargeInr: string;
    totalAmountInr: string;
    totalAmountPaise: string;
    buyerOrganizationName: string;
    farmerOrFpoName: string;
    items: {
      id: string;
      milletType: MilletType;
      varietyName: string;
      quantity: string;
      weightUnit: WeightUnit;
      lineTotalInr: string;
    }[];
  };
  attempts: PaymentAttemptItem[];
  transactions: PaymentTransactionItem[];
}

export interface PaymentCheckoutSession {
  provider: "RAZORPAY";
  mode: "test";
  keyId: string | null;
  gatewayOrderId: string;
  amountPaise: string;
  currency: "INR";
  orderNumber: string;
  paymentNumber: string;
  prefillName: string;
  prefillEmail: string;
}

export interface OrderPaymentsSummaryData {
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    subtotalInr: string;
    taxInr: string;
    platformChargeInr: string;
    totalAmountInr: string;
    totalAmountPaise: string;
    currency: "INR";
    isEligibleForPayment: boolean;
    farmerOrFpoName: string;
    buyerOrganizationName: string;
    items: {
      id: string;
      milletType: MilletType;
      varietyName: string;
      quantity: string;
      weightUnit: WeightUnit;
      lineTotalInr: string;
    }[];
    paymentRecord: {
      id: string;
      status: string;
      currency: string;
      expectedAmountPaise: string;
      notes: string | null;
    } | null;
  };
  payments: PaymentRecordItem[];
}

export type RefundStatus =
  | "CREATED"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "PROCESSING"
  | "PROCESSED"
  | "FAILED"
  | "CANCELLED";

export type RefundAttemptStatus = "INITIATED" | "PROCESSING" | "PROCESSED" | "FAILED";

export interface RefundAttemptItem {
  id: string;
  attemptNumber: number;
  gatewayProvider: "RAZORPAY" | "MANUAL_OFFLINE";
  gatewayRequestRef?: string;
  gatewayRefundId: string | null;
  attemptStatus: RefundAttemptStatus;
  retryCount: number;
  errorCategory?: string | null;
  failureCode: string | null;
  failureReason: string | null;
  attemptedAt: string;
  completedAt: string | null;
}

export interface RefundRecordItem {
  id: string;
  refundNumber: string;
  paymentId: string;
  purchaseOrderId: string;
  orderDisputeId?: string | null;
  amountPaise: string;
  currency: "INR";
  reason: string;
  internalAdminNotes?: string | null;
  buyerMessage: string | null;
  refundStatus: RefundStatus;
  gatewayRefundId: string | null;
  idempotencyKey?: string;
  requestedBy?: { id: string; fullName: string; role: UserRole };
  approvedBy?: { id: string; fullName: string; role: UserRole } | null;
  rejectedBy?: { id: string; fullName: string; role: UserRole } | null;
  rejectedReason?: string | null;
  failureCode?: string | null;
  failureReason?: string | null;
  reconciliationAttempts?: number;
  lastReconciledAt?: string | null;
  lastReconciliationResult?: string | null;
  lastReconciliationError?: string | null;
  requestedAt: string;
  approvedAt: string | null;
  submittedAt?: string | null;
  processedAt: string | null;
  rejectedAt: string | null;
  payment?: {
    id: string;
    paymentNumber: string;
    expectedAmountPaise: string;
    capturedAmountPaise: string;
    refundedAmountPaise: string;
    currency: "INR";
    paymentStatus: PaymentStatus;
    paidAt: string | null;
  };
  purchaseOrder: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmountInr: string;
    totalAmountPaise: string;
    buyerOrganizationName: string;
    farmerOrFpoName: string;
  };
  orderDispute?: {
    id: string;
    reason: string;
    status: string;
  } | null;
  attempts: RefundAttemptItem[];
  transactions: PaymentTransactionItem[];
}

export interface OrderRefundsSummaryData {
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmountInr: string;
    totalAmountPaise: string;
  };
  refundablePayment: {
    id: string;
    paymentNumber: string;
    paymentStatus: PaymentStatus;
    capturedAmountPaise: string;
    refundedAmountPaise: string;
    pendingRefundsPaise: string;
    remainingRefundablePaise: string;
  } | null;
  canRequestRefund: boolean;
  disputes: { id: string; reason: string; status: string; createdAt: string }[];
  refunds: RefundRecordItem[];
}

export type SettlementStatus =
  | "PENDING"
  | "APPROVED"
  | "ON_HOLD"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "REJECTED"
  | "CANCELLED";

export type EarningEligibilityStatus =
  | "PENDING_ELIGIBILITY"
  | "ELIGIBLE"
  | "BLOCKED_DISPUTE"
  | "BLOCKED_REFUND"
  | "RESERVED_IN_SETTLEMENT"
  | "SETTLED"
  | "REVERSED";

export interface FarmerBankAccountItem {
  id: string;
  farmerProfileId: string;
  accountHolderName: string;
  bankName: string;
  ifscCode: string;
  maskedAccountNumber: string;
  accountNumberLast4: string;
  consentAcceptedAt: string;
  cancelledChequeDocId: string | null;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  verifiedAt: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface FarmerEarningItem {
  id: string;
  earningNumber: string;
  entryType: "ORDER_PROCEEDS" | "COMPENSATING_ADJUSTMENT";
  purchaseOrderId: string;
  grossAmountPaise: string;
  refundDeductionPaise: string;
  platformFeePaise: string;
  otherDeductionsPaise: string;
  netPayablePaise: string;
  feePolicyStatus: string;
  platformFeeBps: number;
  currency: "INR";
  eligibilityStatus: EarningEligibilityStatus;
  eligibilityReason: string | null;
  eligibleAt: string | null;
  settlementId: string | null;
  auditReference: string | null;
  createdAt: string;
  purchaseOrder?: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    deliveredAt: string | null;
    totalAmountPaise: string;
  };
}

export interface SettlementRecordItem {
  id: string;
  settlementNumber: string;
  farmerProfile?: {
    id: string;
    userId: string;
    farmOrFpoName: string;
    verificationStatus: VerificationStatus;
    state: string;
    district: string;
    user?: { id: string; fullName: string };
  };
  bankAccount: {
    id: string;
    accountHolderName: string;
    bankName: string;
    ifscCode: string;
    maskedAccountNumber: string;
    verificationStatus: VerificationStatus;
    verifiedAt: string | null;
  } | null;
  grossAmountPaise: string;
  platformFeePaise: string;
  deductionsPaise: string;
  netAmountPaise: string;
  currency: "INR";
  settlementStatus: SettlementStatus;
  payoutProvider: "RAZORPAYX" | "MANUAL_BANK_TRANSFER";
  payoutReference: string | null;
  utrNumber: string | null;
  holdReason: string | null;
  rejectedReason: string | null;
  failureCode?: string | null;
  failureReason?: string | null;
  reconciliationAttempts?: number;
  lastReconciledAt?: string | null;
  lastReconciliationResult?: string | null;
  lastReconciliationError?: string | null;
  approvedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  rejectedAt?: string | null;
  createdAt: string;
  lineItems?: {
    id: string;
    earningId: string | null;
    lineType: string;
    description: string;
    signedAmountPaise: string;
    currency: "INR";
    createdAt: string;
  }[];
  attempts?: {
    id: string;
    attemptNumber: number;
    payoutReference?: string | null;
    attemptStatus: string;
    failureReason?: string | null;
    attemptedAt: string;
    completedAt: string | null;
  }[];
  transactions?: PaymentTransactionItem[];
}

export interface FarmerEarningsWorkspaceData {
  farmerProfile: {
    id: string;
    farmOrFpoName: string;
    verificationStatus: VerificationStatus;
  };
  feePolicy: {
    platformFeeBps: number;
    feePolicyStatus: string;
    gstOnFeeStatus: string;
    tds194OStatus: string;
    note: string;
  };
  metrics: {
    totalGrossPaise: string;
    totalDeductionsPaise: string;
    totalNetPayablePaise: string;
    availableForSettlementPaise: string;
    blockedOrPendingEligibilityPaise: string;
    pendingSettlementPaise: string;
    processingSettlementPaise: string;
    completedSettlementPaise: string;
    failedSettlementPaise: string;
  };
  bankAccounts: FarmerBankAccountItem[];
  earnings: FarmerEarningItem[];
  settlements: SettlementRecordItem[];
}

export type FinanceDatePreset =
  | "current_month"
  | "7d"
  | "30d"
  | "90d"
  | "12m"
  | "custom";

export type FinanceReportType =
  | "payments"
  | "refunds"
  | "earnings"
  | "settlements"
  | "platform_fees"
  | "exceptions";

export interface FinancialDateRangeInfo {
  preset: FinanceDatePreset;
  from: string;
  to: string;
  fromDateIST: string;
  toDateIST: string;
  timezone: "Asia/Kolkata";
}

export interface FinancialAnalyticsOverview {
  dateRange: FinancialDateRangeInfo;
  currency: "INR";
  reportingClassification: "OPERATIONAL_FINANCE_REPORT";
  feePolicy: {
    platformFeeBps: number;
    feePolicyStatus: string;
    gstOnFeeStatus: string;
    tds194OStatus: string;
    note: string;
  };
  payoutCapabilities: {
    provider: string;
    payoutsEnabled: boolean;
    mode: string;
    reasonIfDisabled?: string;
  };
  paymentCollection: {
    initiatedCount: number;
    totalInitiatedPaise: string;
    totalCapturedPaise: string;
    totalFailedPaise: string;
    totalPendingPaise: string;
    totalAuthorizedUncapturedPaise: string;
    successfulPaymentsCount: number;
    paymentSuccessRatePercent: number;
    statusBreakdown: Record<string, { count: number; amountPaise: string }>;
  };
  refunds: {
    totalRequestsCount: number;
    approvedCount: number;
    approvedPaise: string;
    processingCount: number;
    processingPaise: string;
    processedCount: number;
    processedPaise: string;
    failedCount: number;
    failedPaise: string;
    pendingRefundLiabilityPaise: string;
    remainingRefundableBalancePaise: string;
    statusBreakdown: Record<string, { count: number; amountPaise: string }>;
  };
  farmerEarnings: {
    totalGrossPaise: string;
    totalDeductionsPaise: string;
    totalNetPaise: string;
    eligiblePaise: string;
    blockedDisputePaise: string;
    blockedRefundPaise: string;
    reservedInSettlementPaise: string;
    settledPaise: string;
  };
  settlements: {
    createdCount: number;
    approvedCount: number;
    processingCount: number;
    completedCount: number;
    failedCount: number;
    totalActuallyPaidToFarmersPaise: string;
    outstandingEligibleSettlementPaise: string;
    statusBreakdown: Record<string, { count: number; amountPaise: string }>;
  };
  platformRevenue: {
    platformFeesRecordedPaise: string;
    platformAdjustmentsCreditPaise: string;
    platformAdjustmentsDebitPaise: string;
    netFinancialAdjustmentsPaise: string;
    refundRelatedOutflowPaise: string;
    netPlatformRevenueRecordedPaise: string;
  };
}

export interface FinancialTrendBucket {
  bucket: string;
  capturedPaise: string;
  failedPaise: string;
  capturedCount: number;
  failedCount: number;
  refundProcessedPaise: string;
  refundRequestedPaise: string;
  farmerEarningsNetPaise: string;
  platformFeesRecordedPaise: string;
  settlementsCompletedPaise: string;
}

export interface FinancialTrendsData {
  dateRange: FinancialDateRangeInfo;
  granularity: "daily" | "monthly";
  currency: "INR";
  series: FinancialTrendBucket[];
}

export interface ConsistencyCheckItem {
  checkCode: string;
  label: string;
  status: "MATCH" | "DISCREPANCY_DETECTED";
  discrepancyCount: number;
  affectedReferences: string[];
  investigationPath: string;
}

export interface FinancialExceptionItem {
  category: string;
  referenceId: string;
  entityReference: string;
  status: string;
  amountPaise: string | null;
  updatedAt: string;
  failureCategory: string;
  recommendedAction: string;
  managementPath: string;
}

export interface FinancialExceptionsData {
  counts: Record<string, number>;
  consistencyChecks: ConsistencyCheckItem[];
  exceptions: FinancialExceptionItem[];
}
