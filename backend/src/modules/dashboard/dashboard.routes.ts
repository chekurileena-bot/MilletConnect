import { Router } from "express";
import { UserRole } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { sendSuccess } from "../../utils/apiResponse";

export const dashboardRouter = Router();

dashboardRouter.use(authenticate);

dashboardRouter.get("/farmer", authorize(UserRole.FARMER), async (req, res, next) => {
  try {
    const profile = await prisma.farmerProfile.findUnique({
      where: { userId: req.user!.id },
    });

    const [activeListings, pendingNegotiations, deliveredOrders] = profile
      ? await Promise.all([
          prisma.cropListing.count({
            where: { farmerProfileId: profile.id, status: "ACTIVE" },
          }),
          prisma.quotationRequest.count({
            where: { farmerProfileId: profile.id, status: { in: ["OPEN", "NEGOTIATING"] } },
          }),
          prisma.purchaseOrder.findMany({
            where: { farmerProfileId: profile.id, status: "DELIVERED" },
            select: { totalAmountInr: true, items: { select: { quantityKg: true } } },
          }),
        ])
      : [0, 0, []];

    const totalEarningsInr = deliveredOrders.reduce(
      (sum, o) => sum + Number(o.totalAmountInr),
      0
    );
    const totalDispatchedKg = deliveredOrders.reduce(
      (sum, o) => sum + o.items.reduce((is, it) => is + Number(it.quantityKg), 0),
      0
    );

    return sendSuccess(
      res,
      {
        role: UserRole.FARMER,
        profile,
        regional: { currency: "INR", symbol: "₹", timezone: "Asia/Kolkata" },
        summary: {
          activeListings,
          pendingNegotiations,
          totalDispatchedKg,
          totalEarningsInr,
        },
        phaseNotice: "Phase 5 Active — Respond to buyer quotes, manage bulk orders & revenue.",
      },
      "Farmer dashboard loaded"
    );
  } catch (error) {
    return next(error);
  }
});

dashboardRouter.get("/buyer", authorize(UserRole.BUYER), async (req, res, next) => {
  try {
    const profile = await prisma.buyerProfile.findUnique({
      where: { userId: req.user!.id },
    });

    const [openRfqs, buyerOrders] = profile
      ? await Promise.all([
          prisma.quotationRequest.count({
            where: { buyerProfileId: profile.id, status: { in: ["OPEN", "NEGOTIATING"] } },
          }),
          prisma.purchaseOrder.findMany({
            where: { buyerProfileId: profile.id, status: { not: "CANCELLED" } },
            select: { status: true, totalAmountInr: true, items: { select: { quantityKg: true } } },
          }),
        ])
      : [0, []];

    const activeBulkOrders = buyerOrders.filter((o) => o.status !== "DELIVERED").length;
    const procuredVolumeKg = buyerOrders.reduce(
      (sum, o) => sum + o.items.reduce((is, it) => is + Number(it.quantityKg), 0),
      0
    );
    const totalSpendInr = buyerOrders.reduce((sum, o) => sum + Number(o.totalAmountInr), 0);

    return sendSuccess(
      res,
      {
        role: UserRole.BUYER,
        profile,
        regional: { currency: "INR", symbol: "₹", timezone: "Asia/Kolkata" },
        summary: {
          openRfqs,
          activeBulkOrders,
          procuredVolumeKg,
          totalSpendInr,
        },
        phaseNotice: "Phase 5 Active — Request quotes, negotiate prices & manage bulk orders.",
      },
      "Buyer dashboard loaded"
    );
  } catch (error) {
    return next(error);
  }
});

dashboardRouter.get("/admin", authorize(UserRole.ADMIN), async (_req, res, next) => {
  try {
    const [totalUsers, pendingFarmers, pendingBuyers, pendingLogistics, varietyCount] =
      await Promise.all([
        prisma.user.count(),
        prisma.farmerProfile.count({
          where: { verificationStatus: { in: ["PENDING", "UNDER_REVIEW"] } },
        }),
        prisma.buyerProfile.count({
          where: { verificationStatus: { in: ["PENDING", "UNDER_REVIEW"] } },
        }),
        prisma.logisticsProfile.count({
          where: { verificationStatus: { in: ["PENDING", "UNDER_REVIEW"] } },
        }),
        prisma.milletVariety.count({ where: { isActive: true } }),
      ]);

    return sendSuccess(
      res,
      {
        role: UserRole.ADMIN,
        regional: { currency: "INR", symbol: "₹", timezone: "Asia/Kolkata" },
        summary: {
          totalUsers,
          pendingVerifications: pendingFarmers + pendingBuyers + pendingLogistics,
          activeMilletVarieties: varietyCount,
          gmvInr: 0,
        },
        queues: {
          pendingFarmers,
          pendingBuyers,
          pendingLogistics,
        },
        phaseNotice: "Phase 1 Foundation Active — Verification actions & audit console arrive in Phase 2.",
      },
      "Admin dashboard loaded"
    );
  } catch (error) {
    return next(error);
  }
});

dashboardRouter.get(
  "/logistics",
  authorize(UserRole.LOGISTICS_PARTNER),
  async (req, res, next) => {
    try {
      const profile = await prisma.logisticsProfile.findUnique({
        where: { userId: req.user!.id },
      });

      const shipments = profile
        ? await prisma.shipment.findMany({
            where: { logisticsProfileId: profile.id },
            select: {
              id: true,
              shipmentNumber: true,
              status: true,
              originLabel: true,
              originDistrict: true,
              originState: true,
              destinationLabel: true,
              destinationCity: true,
              destinationState: true,
              totalWeightKg: true,
              weightUnit: true,
              estimatedPickupAt: true,
              estimatedDeliveryAt: true,
              actualDeliveryAt: true,
              isDelayed: true,
              createdAt: true,
              order: { select: { orderNumber: true } },
            },
            orderBy: { createdAt: "desc" },
          })
        : [];

      const now = new Date();
      const totalAssignedShipments = shipments.length;
      const newlyAssignedShipments = shipments.filter((s) => s.status === "PARTNER_ASSIGNED").length;
      const awaitingPickupShipments = shipments.filter((s) =>
        ["PARTNER_ASSIGNED", "PICKUP_SCHEDULED"].includes(s.status)
      ).length;
      const inTransitShipments = shipments.filter((s) =>
        [
          "PICKED_UP",
          "AT_ORIGIN_WAREHOUSE",
          "IN_TRANSIT",
          "AT_DESTINATION_WAREHOUSE",
          "OUT_FOR_DELIVERY",
        ].includes(s.status)
      ).length;
      const deliveredList = shipments.filter((s) => s.status === "DELIVERED");
      const deliveredShipments = deliveredList.length;
      const delayedShipments = shipments.filter(
        (s) =>
          !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status) &&
          (s.isDelayed ||
            (s.estimatedDeliveryAt !== null && new Date(s.estimatedDeliveryAt) < now))
      ).length;

      const onTimeDelivered = deliveredList.filter(
        (s) =>
          !s.isDelayed &&
          (!s.estimatedDeliveryAt ||
            !s.actualDeliveryAt ||
            new Date(s.actualDeliveryAt) <= new Date(s.estimatedDeliveryAt))
      ).length;

      const onTimeRatePercent =
        deliveredShipments > 0 ? Math.round((onTimeDelivered / deliveredShipments) * 100) : 100;

      return sendSuccess(
        res,
        {
          role: UserRole.LOGISTICS_PARTNER,
          profile,
          regional: { currency: "INR", symbol: "₹", timezone: "Asia/Kolkata" },
          summary: {
            totalAssignedShipments,
            newlyAssignedShipments,
            awaitingPickupShipments,
            assignedPickups: awaitingPickupShipments,
            inTransitShipments,
            deliveredShipments,
            completedDeliveries: deliveredShipments,
            delayedShipments,
            onTimeRatePercent,
          },
          assignedShipments: shipments.slice(0, 10),
          phaseNotice:
            "Phase 6 Milestone 3 Active — Live assigned shipments & carrier dispatch metrics.",
        },
        "Logistics partner dashboard loaded"
      );
    } catch (error) {
      return next(error);
    }
  }
);
