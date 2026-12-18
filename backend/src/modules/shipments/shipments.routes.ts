import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import { handleSingleKycUpload } from "../kyc/kyc.middleware";
import {
  addTrackingEventController,
  adjustReturnInventoryController,
  assignShipmentPartnerController,
  confirmPickupController,
  confirmReturnController,
  createShipmentController,
  createShipmentExceptionController,
  deliveryFailureController,
  downloadShipmentDocumentController,
  getShipmentDetailController,
  initiateReturnController,
  listAdminExceptionsController,
  listEligiblePartnersController,
  listShipmentDocumentsController,
  listShipmentExceptionsController,
  listShipmentsController,
  resolveShipmentExceptionController,
  schedulePickupController,
  submitDeliveryProofController,
  submitPickupProofController,
  updateEstimatedDeliveryController,
  updateTrackingStatusController,
} from "./shipments.controller";
import {
  assignShipmentSchema,
  confirmPickupSchema,
  confirmReturnSchema,
  createShipmentExceptionSchema,
  createShipmentSchema,
  createTrackingEventSchema,
  deliveryFailureSchema,
  documentIdParamsSchema,
  exceptionIdParamsSchema,
  initiateReturnSchema,
  listPartnersQuerySchema,
  listShipmentsQuerySchema,
  resolveShipmentExceptionSchema,
  returnInventoryAdjustmentSchema,
  schedulePickupSchema,
  shipmentIdParamsSchema,
  submitDeliveryProofSchema,
  submitPickupProofSchema,
  updateEstimatedDeliverySchema,
  updateTrackingStatusSchema,
} from "./shipments.schema";

export const shipmentsRouter = Router();

shipmentsRouter.use(authenticate);

shipmentsRouter.post(
  "/",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: createShipmentSchema }),
  createShipmentController
);

shipmentsRouter.get(
  "/partners",
  authorize(UserRole.ADMIN),
  validateRequest({ query: listPartnersQuerySchema }),
  listEligiblePartnersController
);

shipmentsRouter.get(
  "/exceptions",
  authorize(UserRole.ADMIN),
  listAdminExceptionsController
);

shipmentsRouter.get(
  "/",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ query: listShipmentsQuerySchema }),
  listShipmentsController
);

shipmentsRouter.get(
  "/:id",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  getShipmentDetailController
);

shipmentsRouter.patch(
  "/:id/assignment",
  authorize(UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: assignShipmentSchema }),
  assignShipmentPartnerController
);

shipmentsRouter.patch(
  "/:id/pickup-schedule",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: schedulePickupSchema }),
  schedulePickupController
);

shipmentsRouter.patch(
  "/:id/pickup-confirm",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: confirmPickupSchema }),
  confirmPickupController
);

shipmentsRouter.patch(
  "/:id/tracking-status",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: updateTrackingStatusSchema }),
  updateTrackingStatusController
);

shipmentsRouter.post(
  "/:id/tracking-events",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: createTrackingEventSchema }),
  addTrackingEventController
);

shipmentsRouter.patch(
  "/:id/estimated-delivery",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: updateEstimatedDeliverySchema }),
  updateEstimatedDeliveryController
);

shipmentsRouter.post(
  "/:id/proofs/pickup",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  handleSingleKycUpload,
  validateRequest({ body: submitPickupProofSchema }),
  submitPickupProofController
);

shipmentsRouter.post(
  "/:id/proofs/delivery",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  handleSingleKycUpload,
  validateRequest({ body: submitDeliveryProofSchema }),
  submitDeliveryProofController
);

shipmentsRouter.get(
  "/:id/documents",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  listShipmentDocumentsController
);

shipmentsRouter.get(
  "/:id/documents/:documentId",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: documentIdParamsSchema }),
  downloadShipmentDocumentController
);

shipmentsRouter.patch(
  "/:id/delivery-failure",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: deliveryFailureSchema }),
  deliveryFailureController
);

shipmentsRouter.post(
  "/:id/exceptions",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  handleSingleKycUpload,
  validateRequest({ body: createShipmentExceptionSchema }),
  createShipmentExceptionController
);

shipmentsRouter.get(
  "/:id/exceptions",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  listShipmentExceptionsController
);

shipmentsRouter.patch(
  "/:id/exceptions/:exceptionId",
  authorize(UserRole.ADMIN),
  validateRequest({ params: exceptionIdParamsSchema, body: resolveShipmentExceptionSchema }),
  resolveShipmentExceptionController
);

shipmentsRouter.post(
  "/:id/return-initiation",
  authorize(UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: initiateReturnSchema }),
  initiateReturnController
);

shipmentsRouter.patch(
  "/:id/return-confirm",
  authorize(UserRole.LOGISTICS_PARTNER, UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema }),
  handleSingleKycUpload,
  validateRequest({ body: confirmReturnSchema }),
  confirmReturnController
);

shipmentsRouter.post(
  "/:id/return-inventory-adjustment",
  authorize(UserRole.ADMIN),
  validateRequest({ params: shipmentIdParamsSchema, body: returnInventoryAdjustmentSchema }),
  adjustReturnInventoryController
);
