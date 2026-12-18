import crypto from "node:crypto";
import {
  BatchStatus,
  CropListingStatus,
  NegotiationActionType,
  NotificationType,
  Prisma,
  QuotationRequestStatus,
  QuotationStatus,
  UserRole,
  VerificationStatus,
  WeightUnit,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { generateQuotationPdfBuffer } from "../../utils/quotationPdf";
import { formatINR, toKilograms } from "../../utils/units";
import { computeNormalizedPricing } from "../crops/crops.service";
import { createNotification } from "../notifications/notifications.service";
import type {
  CounterOfferInput,
  CreateQuotationRequestInput,
  NegotiationDecisionInput,
} from "./negotiations.schema";

function generateCode(prefix: string): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${year}-${hex}`;
}

export function computePaiseAndTotals(
  quantity: number,
  pricePerUnitInr: number
): { subtotalInr: number; taxInr: number; totalAmountInr: number; totalAmountPaise: bigint } {
  const totalAmountPaise = BigInt(Math.round(quantity * pricePerUnitInr * 100));
  const totalAmountInr = Number(totalAmountPaise) / 100;
  return {
    subtotalInr: totalAmountInr,
    taxInr: 0,
    totalAmountInr,
    totalAmountPaise,
  };
}

const requestInclude = {
  buyerProfile: {
    select: {
      id: true,
      userId: true,
      organizationName: true,
      buyerCategory: true,
      gstin: true,
      city: true,
      state: true,
    },
  },
  farmerProfile: {
    select: {
      id: true,
      userId: true,
      farmOrFpoName: true,
      isFpo: true,
      district: true,
      state: true,
    },
  },
  cropListing: {
    select: {
      id: true,
      title: true,
      milletType: true,
      varietyName: true,
      weightUnit: true,
      pricePerUnitInr: true,
      pricePerKgInr: true,
      minOrderQtyKg: true,
    },
  },
  batch: {
    select: {
      id: true,
      batchCode: true,
      availableQtyKg: true,
      status: true,
    },
  },
  offers: {
    include: {
      sender: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  messages: {
    include: {
      sender: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  quotation: true,
} satisfies Prisma.QuotationRequestInclude;

export async function createQuotationRequest(
  buyerUserId: string,
  input: CreateQuotationRequestInput
) {
  const buyerProfile = await prisma.buyerProfile.findUnique({
    where: { userId: buyerUserId },
    select: { id: true, organizationName: true },
  });

  if (!buyerProfile) {
    throw new AppError("Buyer profile not found", 404, "BUYER_PROFILE_NOT_FOUND");
  }

  const listing = await prisma.cropListing.findFirst({
    where: {
      id: input.cropListingId,
      status: CropListingStatus.ACTIVE,
      archivedAt: null,
      farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
    },
    include: {
      farmerProfile: { select: { id: true, userId: true, farmOrFpoName: true } },
    },
  });

  if (!listing) {
    throw new AppError("Active verified crop listing not found", 404, "LISTING_NOT_FOUND");
  }

  const batch = await prisma.inventoryBatch.findUnique({
    where: { id: input.batchId },
  });

  if (!batch || batch.cropListingId !== listing.id) {
    throw new AppError("Inventory batch does not belong to this crop listing", 400, "INVALID_BATCH");
  }

  if (batch.status !== BatchStatus.AVAILABLE && batch.status !== BatchStatus.LOW_STOCK) {
    throw new AppError("Selected batch is not available for quotation", 409, "BATCH_UNAVAILABLE");
  }

  const { quantityKg: requestedQtyKg, pricePerKgInr: proposedPricePerKgInr } = computeNormalizedPricing(
    input.requestedQuantity,
    input.weightUnit,
    input.proposedPricePerUnitInr
  );

  if (requestedQtyKg > Number(batch.availableQtyKg)) {
    throw new AppError(
      `Requested quantity (${requestedQtyKg} kg) exceeds available batch stock (${batch.availableQtyKg} kg).`,
      409,
      "INSUFFICIENT_STOCK"
    );
  }

  if (listing.minOrderQtyKg && requestedQtyKg < Number(listing.minOrderQtyKg)) {
    throw new AppError(
      `Requested quantity (${requestedQtyKg} kg) is below minimum order quantity (${listing.minOrderQtyKg} kg).`,
      400,
      "BELOW_MOQ"
    );
  }

  const validityExpiresAt = new Date(Date.now() + input.validityDays * 24 * 60 * 60 * 1000);
  const requestNumber = generateCode("QR");

  const created = await prisma.$transaction(async (tx) => {
    const qr = await tx.quotationRequest.create({
      data: {
        requestNumber,
        buyerProfileId: buyerProfile.id,
        farmerProfileId: listing.farmerProfile.id,
        cropListingId: listing.id,
        batchId: batch.id,
        requestedQuantity: input.requestedQuantity,
        weightUnit: input.weightUnit,
        requestedQtyKg,
        proposedPricePerUnitInr: input.proposedPricePerUnitInr,
        proposedPricePerKgInr,
        currentQuantity: input.requestedQuantity,
        currentQtyKg: requestedQtyKg,
        currentPricePerUnitInr: input.proposedPricePerUnitInr,
        currentPricePerKgInr: proposedPricePerKgInr,
        lastOfferByUserId: buyerUserId,
        deliveryCity: input.deliveryCity,
        deliveryState: input.deliveryState,
        deliveryPinCode: input.deliveryPinCode,
        preferredDeliveryDate: input.preferredDeliveryDate,
        buyerRequirements: input.buyerRequirements || null,
        validityExpiresAt,
        status: QuotationRequestStatus.OPEN,
      },
    });

    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: qr.id,
        senderUserId: buyerUserId,
        receiverUserId: listing.farmerProfile.userId,
        action: NegotiationActionType.INITIAL_OFFER,
        offeredPricePerUnitInr: input.proposedPricePerUnitInr,
        offeredPricePerKgInr: proposedPricePerKgInr,
        offeredQuantity: input.requestedQuantity,
        offeredQtyKg: requestedQtyKg,
        notes: input.buyerRequirements || "Initial quotation request",
        expiresAt: validityExpiresAt,
      },
    });

    if (input.buyerRequirements) {
      await tx.negotiationMessage.create({
        data: {
          quotationRequestId: qr.id,
          senderUserId: buyerUserId,
          message: input.buyerRequirements,
        },
      });
    }

    await createNotification(tx, {
      userId: listing.farmerProfile.userId,
      type: NotificationType.NEW_QUOTATION_REQUEST,
      title: `New Quotation Request ${requestNumber}`,
      message: `${buyerProfile.organizationName} requested ${input.requestedQuantity} ${input.weightUnit} of ${listing.varietyName} at ${formatINR(input.proposedPricePerUnitInr)}/${input.weightUnit}.`,
      entityType: "QuotationRequest",
      entityId: qr.id,
    });

    await tx.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: "QUOTATION_REQUEST_CREATED",
        resource: "QuotationRequest",
        resourceId: qr.id,
        metadata: { requestNumber, requestedQtyKg, proposedPricePerKgInr },
      },
    });

    return tx.quotationRequest.findUniqueOrThrow({
      where: { id: qr.id },
      include: requestInclude,
    });
  });

  return serializeQuotationRequest(created);
}

export async function listNegotiationRequests(
  requesterId: string,
  requesterRole: UserRole,
  status?: QuotationRequestStatus
) {
  let where: Prisma.QuotationRequestWhereInput = {};
  if (requesterRole === UserRole.BUYER) {
    where = { buyerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.FARMER) {
    where = { farmerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole !== UserRole.ADMIN) {
    throw new AppError("Unauthorized role", 403, "FORBIDDEN");
  }

  if (status) {
    where.status = status;
  }

  const rows = await prisma.quotationRequest.findMany({
    where,
    include: requestInclude,
    orderBy: { updatedAt: "desc" },
  });

  return rows.map(serializeQuotationRequest);
}

export async function getNegotiationRequestDetail(
  requesterId: string,
  requesterRole: UserRole,
  requestId: string
) {
  const reqRecord = await prisma.quotationRequest.findUnique({
    where: { id: requestId },
    include: requestInclude,
  });

  if (!reqRecord) {
    throw new AppError("Quotation request not found", 404, "QUOTATION_REQUEST_NOT_FOUND");
  }

  const isParticipant =
    reqRecord.buyerProfile.userId === requesterId ||
    reqRecord.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isParticipant) {
    throw new AppError("You are not authorized to access this negotiation", 403, "FORBIDDEN");
  }

  return serializeQuotationRequest(reqRecord);
}

async function expireIfPastValidity(
  tx: Prisma.TransactionClient,
  qr: {
    id: string;
    requestNumber: string;
    validityExpiresAt: Date;
    status: QuotationRequestStatus;
    currentPricePerUnitInr: Prisma.Decimal;
    currentPricePerKgInr: Prisma.Decimal;
    currentQuantity: Prisma.Decimal;
    currentQtyKg: Prisma.Decimal;
    buyerProfile: { userId: string };
    farmerProfile: { userId: string };
  }
) {
  if (
    (qr.status === QuotationRequestStatus.OPEN || qr.status === QuotationRequestStatus.NEGOTIATING) &&
    qr.validityExpiresAt < new Date()
  ) {
    await tx.quotationRequest.update({
      where: { id: qr.id },
      data: { status: QuotationRequestStatus.EXPIRED },
    });
    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: qr.id,
        senderUserId: qr.farmerProfile.userId,
        receiverUserId: qr.buyerProfile.userId,
        action: NegotiationActionType.EXPIRE_OFFER,
        offeredPricePerUnitInr: qr.currentPricePerUnitInr,
        offeredPricePerKgInr: qr.currentPricePerKgInr,
        offeredQuantity: qr.currentQuantity,
        offeredQtyKg: qr.currentQtyKg,
        notes: "Quotation request expired past validity date.",
      },
    });
    await Promise.all([
      createNotification(tx, {
        userId: qr.buyerProfile.userId,
        type: NotificationType.QUOTATION_EXPIRED,
        title: `Quotation ${qr.requestNumber} Expired`,
        message: "The negotiation validity window has elapsed.",
        entityType: "QuotationRequest",
        entityId: qr.id,
      }),
      createNotification(tx, {
        userId: qr.farmerProfile.userId,
        type: NotificationType.QUOTATION_EXPIRED,
        title: `Quotation ${qr.requestNumber} Expired`,
        message: "The negotiation validity window has elapsed.",
        entityType: "QuotationRequest",
        entityId: qr.id,
      }),
    ]);
    return true;
  }
  return false;
}

export async function cancelQuotationRequest(buyerUserId: string, requestId: string, notes?: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${requestId} FOR UPDATE`;

    const qr = await tx.quotationRequest.findUnique({
      where: { id: requestId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
      },
    });

    if (!qr) throw new AppError("Quotation request not found", 404, "QUOTATION_REQUEST_NOT_FOUND");
    if (qr.buyerProfile.userId !== buyerUserId) {
      throw new AppError("Only the requesting buyer can cancel this request", 403, "FORBIDDEN");
    }

    if (qr.status !== QuotationRequestStatus.OPEN && qr.status !== QuotationRequestStatus.NEGOTIATING) {
      throw new AppError(
        `Cannot cancel request in ${qr.status} status`,
        409,
        "INVALID_NEGOTIATION_STATE"
      );
    }

    const updated = await tx.quotationRequest.update({
      where: { id: requestId },
      data: {
        status: QuotationRequestStatus.CANCELLED,
        cancelledAt: new Date(),
      },
    });

    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: requestId,
        senderUserId: buyerUserId,
        receiverUserId: qr.farmerProfile.userId,
        action: NegotiationActionType.WITHDRAW_OFFER,
        offeredPricePerUnitInr: qr.currentPricePerUnitInr,
        offeredPricePerKgInr: qr.currentPricePerKgInr,
        offeredQuantity: qr.currentQuantity,
        offeredQtyKg: qr.currentQtyKg,
        notes: notes || "Withdrawn by buyer",
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: "QUOTATION_REQUEST_CANCELLED",
        resource: "QuotationRequest",
        resourceId: requestId,
      },
    });

    return updated;
  });
}

export async function submitCounterOffer(
  actorUserId: string,
  requestId: string,
  input: CounterOfferInput
) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${requestId} FOR UPDATE`;

    const qr = await tx.quotationRequest.findUnique({
      where: { id: requestId },
      include: {
        buyerProfile: { select: { userId: true, organizationName: true } },
        farmerProfile: { select: { userId: true, farmOrFpoName: true } },
        cropListing: { select: { minOrderQtyKg: true, varietyName: true } },
        batch: { select: { availableQtyKg: true } },
      },
    });

    if (!qr) throw new AppError("Negotiation not found", 404, "QUOTATION_REQUEST_NOT_FOUND");

    const isBuyer = qr.buyerProfile.userId === actorUserId;
    const isFarmer = qr.farmerProfile.userId === actorUserId;
    if (!isBuyer && !isFarmer) {
      throw new AppError("You are not authorized to participate in this negotiation", 403, "FORBIDDEN");
    }

    const expiredNow = await expireIfPastValidity(tx, qr);
    if (expiredNow || qr.status === QuotationRequestStatus.EXPIRED) {
      throw new AppError("Quotation negotiation has expired and cannot be modified", 409, "QUOTATION_EXPIRED");
    }

    if (qr.status !== QuotationRequestStatus.OPEN && qr.status !== QuotationRequestStatus.NEGOTIATING) {
      throw new AppError(
        `Negotiation is already ${qr.status} and cannot be modified`,
        409,
        "NEGOTIATION_CLOSED"
      );
    }

    const unit = input.weightUnit ?? qr.weightUnit;
    const { quantityKg: offeredQtyKg, pricePerKgInr: offeredPricePerKgInr } =
      computeNormalizedPricing(input.offeredQuantity, unit, input.offeredPricePerUnitInr);

    if (offeredQtyKg > Number(qr.batch.availableQtyKg)) {
      throw new AppError(
        `Offered quantity (${offeredQtyKg} kg) exceeds available batch stock (${qr.batch.availableQtyKg} kg).`,
        409,
        "INSUFFICIENT_STOCK"
      );
    }

    if (qr.cropListing.minOrderQtyKg && offeredQtyKg < Number(qr.cropListing.minOrderQtyKg)) {
      throw new AppError(
        `Offered quantity (${offeredQtyKg} kg) is below MOQ (${qr.cropListing.minOrderQtyKg} kg).`,
        400,
        "BELOW_MOQ"
      );
    }

    const receiverUserId = isBuyer ? qr.farmerProfile.userId : qr.buyerProfile.userId;
    const nextExpiry = input.validityDays
      ? new Date(Date.now() + input.validityDays * 24 * 60 * 60 * 1000)
      : qr.validityExpiresAt;

    await tx.quotationRequest.update({
      where: { id: requestId },
      data: {
        weightUnit: unit,
        currentQuantity: input.offeredQuantity,
        currentQtyKg: offeredQtyKg,
        currentPricePerUnitInr: input.offeredPricePerUnitInr,
        currentPricePerKgInr: offeredPricePerKgInr,
        lastOfferByUserId: actorUserId,
        validityExpiresAt: nextExpiry,
        status: QuotationRequestStatus.NEGOTIATING,
      },
    });

    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: requestId,
        senderUserId: actorUserId,
        receiverUserId,
        action: NegotiationActionType.COUNTER_OFFER,
        offeredPricePerUnitInr: input.offeredPricePerUnitInr,
        offeredPricePerKgInr: offeredPricePerKgInr,
        offeredQuantity: input.offeredQuantity,
        offeredQtyKg,
        notes: input.message || null,
        expiresAt: nextExpiry,
      },
    });

    if (input.message) {
      await tx.negotiationMessage.create({
        data: {
          quotationRequestId: requestId,
          senderUserId: actorUserId,
          message: input.message,
        },
      });
    }

    const senderLabel = isBuyer ? qr.buyerProfile.organizationName : qr.farmerProfile.farmOrFpoName;
    await createNotification(tx, {
      userId: receiverUserId,
      type: NotificationType.COUNTEROFFER_RECEIVED,
      title: `Counteroffer on ${qr.requestNumber}`,
      message: `${senderLabel} proposed ${formatINR(input.offeredPricePerUnitInr)}/${unit} for ${input.offeredQuantity} ${unit}.`,
      entityType: "QuotationRequest",
      entityId: requestId,
    });

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "NEGOTIATION_COUNTER_OFFER",
        resource: "QuotationRequest",
        resourceId: requestId,
        metadata: { offeredPricePerUnitInr: input.offeredPricePerUnitInr, offeredQtyKg },
      },
    });

    return { expired: false };
  });

  if (result.expired) {
    throw new AppError("Quotation negotiation has expired", 409, "QUOTATION_EXPIRED");
  }

  const updated = await prisma.quotationRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: requestInclude,
  });

  return serializeQuotationRequest(updated);
}

export async function acceptNegotiationOffer(
  actorUserId: string,
  requestId: string,
  input: NegotiationDecisionInput
) {
  const quotation = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${requestId} FOR UPDATE`;

    const qr = await tx.quotationRequest.findUnique({
      where: { id: requestId },
      include: {
        buyerProfile: { select: { id: true, userId: true, organizationName: true } },
        farmerProfile: { select: { id: true, userId: true, farmOrFpoName: true } },
        cropListing: { select: { id: true, varietyName: true } },
        batch: { select: { id: true, availableQtyKg: true } },
      },
    });

    if (!qr) throw new AppError("Negotiation not found", 404, "QUOTATION_REQUEST_NOT_FOUND");

    const isBuyer = qr.buyerProfile.userId === actorUserId;
    const isFarmer = qr.farmerProfile.userId === actorUserId;
    if (!isBuyer && !isFarmer) {
      throw new AppError("You are not authorized to accept this offer", 403, "FORBIDDEN");
    }

    const expiredNow = await expireIfPastValidity(tx, qr);
    if (expiredNow || qr.status === QuotationRequestStatus.EXPIRED) {
      throw new AppError("Cannot accept an expired quotation", 409, "QUOTATION_EXPIRED");
    }

    if (qr.status !== QuotationRequestStatus.OPEN && qr.status !== QuotationRequestStatus.NEGOTIATING) {
      throw new AppError(`Negotiation is already ${qr.status}`, 409, "NEGOTIATION_CLOSED");
    }

    if (qr.lastOfferByUserId === actorUserId) {
      throw new AppError(
        "You cannot accept your own offer. Await the counterparty's response.",
        409,
        "CANNOT_ACCEPT_OWN_OFFER"
      );
    }

    if (Number(qr.currentQtyKg) > Number(qr.batch.availableQtyKg)) {
      throw new AppError(
        `Insufficient batch stock (${qr.batch.availableQtyKg} kg available).`,
        409,
        "INSUFFICIENT_STOCK"
      );
    }

    const receiverUserId = isBuyer ? qr.farmerProfile.userId : qr.buyerProfile.userId;
    const agreedQty = Number(qr.currentQuantity);
    const agreedPrice = Number(qr.currentPricePerUnitInr);
    const totals = computePaiseAndTotals(agreedQty, agreedPrice);
    const quotationNumber = generateCode("QT");

    await tx.quotationRequest.update({
      where: { id: requestId },
      data: {
        status: QuotationRequestStatus.ACCEPTED,
        acceptedAt: new Date(),
      },
    });

    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: requestId,
        senderUserId: actorUserId,
        receiverUserId,
        action: NegotiationActionType.ACCEPT_OFFER,
        offeredPricePerUnitInr: qr.currentPricePerUnitInr,
        offeredPricePerKgInr: qr.currentPricePerKgInr,
        offeredQuantity: qr.currentQuantity,
        offeredQtyKg: qr.currentQtyKg,
        notes: input.notes || "Offer accepted",
      },
    });

    const createdQuotation = await tx.quotation.create({
      data: {
        quotationNumber,
        quotationRequestId: requestId,
        buyerProfileId: qr.buyerProfile.id,
        farmerProfileId: qr.farmerProfile.id,
        cropListingId: qr.cropListing.id,
        batchId: qr.batch.id,
        quantity: qr.currentQuantity,
        weightUnit: qr.weightUnit,
        quantityKg: qr.currentQtyKg,
        agreedPricePerUnitInr: qr.currentPricePerUnitInr,
        agreedPricePerKgInr: qr.currentPricePerKgInr,
        subtotalInr: totals.subtotalInr,
        taxInr: totals.taxInr,
        totalAmountInr: totals.totalAmountInr,
        totalAmountPaise: totals.totalAmountPaise,
        deliveryTerms: `Delivery to ${qr.deliveryCity}, ${qr.deliveryState} (${qr.deliveryPinCode}) by ${qr.preferredDeliveryDate.toISOString().slice(0, 10)}`,
        validUntil: qr.validityExpiresAt,
        status: QuotationStatus.ACCEPTED,
      },
    });

    await createNotification(tx, {
      userId: receiverUserId,
      type: NotificationType.OFFER_ACCEPTED,
      title: `Offer Accepted — Quotation ${quotationNumber}`,
      message: `Agreed at ${formatINR(agreedPrice)}/${qr.weightUnit} for ${agreedQty} ${qr.weightUnit} (${formatINR(totals.totalAmountInr)} total).`,
      entityType: "Quotation",
      entityId: createdQuotation.id,
    });

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "NEGOTIATION_ACCEPTED",
        resource: "Quotation",
        resourceId: createdQuotation.id,
        metadata: {
          quotationNumber,
          totalAmountInr: totals.totalAmountInr,
          quantityKg: Number(qr.currentQtyKg),
        },
      },
    });

    return createdQuotation;
  });

  return {
    quotation: {
      ...quotation,
      totalAmountPaise: quotation.totalAmountPaise.toString(),
    },
  };
}

export async function rejectNegotiationOffer(
  actorUserId: string,
  requestId: string,
  input: NegotiationDecisionInput
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${requestId} FOR UPDATE`;

    const qr = await tx.quotationRequest.findUnique({
      where: { id: requestId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
      },
    });

    if (!qr) throw new AppError("Negotiation not found", 404, "QUOTATION_REQUEST_NOT_FOUND");

    const isBuyer = qr.buyerProfile.userId === actorUserId;
    const isFarmer = qr.farmerProfile.userId === actorUserId;
    if (!isBuyer && !isFarmer) {
      throw new AppError("You are not authorized to reject this offer", 403, "FORBIDDEN");
    }

    if (qr.status !== QuotationRequestStatus.OPEN && qr.status !== QuotationRequestStatus.NEGOTIATING) {
      throw new AppError(`Negotiation is already ${qr.status}`, 409, "NEGOTIATION_CLOSED");
    }

    const receiverUserId = isBuyer ? qr.farmerProfile.userId : qr.buyerProfile.userId;

    const updated = await tx.quotationRequest.update({
      where: { id: requestId },
      data: {
        status: QuotationRequestStatus.REJECTED,
        rejectedAt: new Date(),
      },
    });

    await tx.negotiationOffer.create({
      data: {
        quotationRequestId: requestId,
        senderUserId: actorUserId,
        receiverUserId,
        action: NegotiationActionType.REJECT_OFFER,
        offeredPricePerUnitInr: qr.currentPricePerUnitInr,
        offeredPricePerKgInr: qr.currentPricePerKgInr,
        offeredQuantity: qr.currentQuantity,
        offeredQtyKg: qr.currentQtyKg,
        notes: input.notes || "Offer declined",
      },
    });

    await createNotification(tx, {
      userId: receiverUserId,
      type: NotificationType.OFFER_REJECTED,
      title: `Offer Declined on ${qr.requestNumber}`,
      message: input.notes || "The counterparty declined the current offer.",
      entityType: "QuotationRequest",
      entityId: requestId,
    });

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "NEGOTIATION_REJECTED",
        resource: "QuotationRequest",
        resourceId: requestId,
      },
    });

    return updated;
  });
}

const quotationInclude = {
  buyerProfile: {
    select: {
      id: true,
      userId: true,
      organizationName: true,
      gstin: true,
      city: true,
      state: true,
    },
  },
  farmerProfile: {
    select: {
      id: true,
      userId: true,
      farmOrFpoName: true,
      district: true,
      state: true,
    },
  },
  cropListing: {
    select: { id: true, title: true, milletType: true, varietyName: true },
  },
  batch: {
    select: { id: true, batchCode: true, availableQtyKg: true },
  },
  purchaseOrder: {
    select: { id: true, orderNumber: true, status: true },
  },
} satisfies Prisma.QuotationInclude;

function serializeQuotation<T extends { totalAmountPaise: bigint }>(q: T) {
  return {
    ...q,
    totalAmountPaise: q.totalAmountPaise.toString(),
  };
}

function serializeQuotationRequest<T extends { quotation: { totalAmountPaise: bigint } | null }>(req: T) {
  return {
    ...req,
    quotation: req.quotation ? serializeQuotation(req.quotation) : null,
  };
}

export async function listQuotations(requesterId: string, requesterRole: UserRole) {
  let where: Prisma.QuotationWhereInput = {};
  if (requesterRole === UserRole.BUYER) {
    where = { buyerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.FARMER) {
    where = { farmerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole !== UserRole.ADMIN) {
    throw new AppError("Unauthorized", 403, "FORBIDDEN");
  }

  const rows = await prisma.quotation.findMany({
    where,
    include: quotationInclude,
    orderBy: { createdAt: "desc" },
  });

  return rows.map(serializeQuotation);
}

export async function getQuotationById(
  requesterId: string,
  requesterRole: UserRole,
  quotationId: string
) {
  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    include: {
      ...quotationInclude,
      quotationRequest: {
        include: {
          offers: {
            include: { sender: { select: { id: true, fullName: true, role: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (!quotation) {
    throw new AppError("Quotation not found", 404, "QUOTATION_NOT_FOUND");
  }

  const isParticipant =
    quotation.buyerProfile.userId === requesterId ||
    quotation.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isParticipant) {
    throw new AppError("You are not authorized to view this quotation", 403, "FORBIDDEN");
  }

  return serializeQuotation(quotation);
}

export async function generateQuotationPdf(
  requesterId: string,
  requesterRole: UserRole,
  quotationId: string
) {
  const quotation = await getQuotationById(requesterId, requesterRole, quotationId);

  const pdfBuffer = await generateQuotationPdfBuffer({
    quotationNumber: quotation.quotationNumber,
    status: quotation.status,
    createdAt: quotation.createdAt,
    validUntil: quotation.validUntil,
    buyerName: quotation.buyerProfile.organizationName,
    buyerLocation: `${quotation.buyerProfile.city}, ${quotation.buyerProfile.state}`,
    buyerGstin: quotation.buyerProfile.gstin,
    farmerName: quotation.farmerProfile.farmOrFpoName,
    farmerLocation: `${quotation.farmerProfile.district}, ${quotation.farmerProfile.state}`,
    milletType: quotation.cropListing.milletType,
    varietyName: quotation.cropListing.varietyName,
    batchCode: quotation.batch.batchCode,
    quantity: Number(quotation.quantity),
    weightUnit: quotation.weightUnit,
    quantityKg: Number(quotation.quantityKg),
    agreedPricePerUnitInr: Number(quotation.agreedPricePerUnitInr),
    agreedPricePerKgInr: Number(quotation.agreedPricePerKgInr),
    subtotalInr: Number(quotation.subtotalInr),
    taxInr: Number(quotation.taxInr),
    totalAmountInr: Number(quotation.totalAmountInr),
    deliveryTerms: quotation.deliveryTerms,
  });

  return {
    buffer: pdfBuffer,
    filename: `${quotation.quotationNumber}.pdf`,
  };
}
