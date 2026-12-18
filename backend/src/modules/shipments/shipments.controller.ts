import type { NextFunction, Request, Response } from "express";
import { ShipmentExceptionStatus } from "@prisma/client";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import type { ListPartnersQuery, ListShipmentsQuery } from "./shipments.schema";
import {
  addShipmentTrackingEvent,
  adjustReturnedShipmentInventory,
  assignLogisticsPartner,
  confirmShipmentPickup,
  confirmShipmentReturn,
  createShipment,
  createShipmentException,
  downloadShipmentDocument,
  getShipmentDetail,
  initiateShipmentReturn,
  listAdminShipmentExceptions,
  listEligibleLogisticsPartners,
  listShipmentDocuments,
  listShipmentExceptions,
  listShipments,
  markShipmentDeliveryFailed,
  resolveShipmentException,
  scheduleShipmentPickup,
  submitDeliveryProof,
  submitPickupProof,
  updateShipmentEstimatedDelivery,
  updateShipmentTrackingStatus,
} from "./shipments.service";

export async function createShipmentController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const headerKey = req.header("idempotency-key")?.trim();
    const payload = {
      ...req.body,
      ...(headerKey && !req.body.idempotencyKey ? { idempotencyKey: headerKey } : {}),
    };

    const result = await createShipment(req.user.id, req.user.role, payload);
    return sendSuccess(
      res,
      { shipment: result.shipment, replayed: result.replayed },
      result.replayed ? "Existing shipment returned (idempotent replay)" : "Shipment created",
      result.replayed ? 200 : 201
    );
  } catch (error) {
    return next(error);
  }
}

export async function listShipmentsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await listShipments(
      req.user.id,
      req.user.role,
      req.query as Partial<ListShipmentsQuery>
    );
    return sendSuccess(res, result, "Shipments fetched");
  } catch (error) {
    return next(error);
  }
}

export async function listEligiblePartnersController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const partners = await listEligibleLogisticsPartners(req.query as ListPartnersQuery);
    return sendSuccess(res, { partners }, "Eligible logistics partners fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getShipmentDetailController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await getShipmentDetail(req.user.id, req.user.role, String(req.params.id));
    return sendSuccess(res, { shipment }, "Shipment details fetched");
  } catch (error) {
    return next(error);
  }
}

export async function assignShipmentPartnerController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await assignLogisticsPartner(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Logistics partner assigned to shipment");
  } catch (error) {
    return next(error);
  }
}

export async function schedulePickupController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await scheduleShipmentPickup(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Shipment pickup scheduled");
  } catch (error) {
    return next(error);
  }
}

export async function confirmPickupController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await confirmShipmentPickup(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Shipment pickup confirmed");
  } catch (error) {
    return next(error);
  }
}

export async function updateTrackingStatusController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await updateShipmentTrackingStatus(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Shipment tracking status updated");
  } catch (error) {
    return next(error);
  }
}

export async function addTrackingEventController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await addShipmentTrackingEvent(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Tracking checkpoint event recorded", 201);
  } catch (error) {
    return next(error);
  }
}

export async function updateEstimatedDeliveryController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await updateShipmentEstimatedDelivery(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Estimated delivery updated");
  } catch (error) {
    return next(error);
  }
}

export async function submitPickupProofController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await submitPickupProof(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body,
      req.file
    );
    return sendSuccess(res, { shipment }, "Proof of pickup submitted and encrypted securely", 201);
  } catch (error) {
    return next(error);
  }
}

export async function submitDeliveryProofController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await submitDeliveryProof(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body,
      req.file
    );
    return sendSuccess(res, { shipment }, "Proof of delivery confirmed and shipment delivered", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listShipmentDocumentsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const documents = await listShipmentDocuments(
      req.user.id,
      req.user.role,
      String(req.params.id)
    );
    return sendSuccess(res, { documents }, "Shipment documents fetched");
  } catch (error) {
    return next(error);
  }
}

export async function downloadShipmentDocumentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await downloadShipmentDocument({
      shipmentId: String(req.params.id),
      documentId: String(req.params.documentId),
      requesterId: req.user.id,
      requesterRole: req.user.role,
    });

    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.status(200).send(result.buffer);
  } catch (error) {
    return next(error);
  }
}

export async function deliveryFailureController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await markShipmentDeliveryFailed(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Delivery failure recorded");
  } catch (error) {
    return next(error);
  }
}

export async function createShipmentExceptionController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const exception = await createShipmentException(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body,
      req.file
    );
    return sendSuccess(res, { exception }, "Shipment exception reported", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listShipmentExceptionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const exceptions = await listShipmentExceptions(
      req.user.id,
      req.user.role,
      String(req.params.id)
    );
    return sendSuccess(res, { exceptions }, "Shipment exceptions fetched");
  } catch (error) {
    return next(error);
  }
}

export async function listAdminExceptionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const status = req.query.status as ShipmentExceptionStatus | undefined;
    const exceptions = await listAdminShipmentExceptions(status);
    return sendSuccess(res, { exceptions }, "Admin shipment exceptions fetched");
  } catch (error) {
    return next(error);
  }
}

export async function resolveShipmentExceptionController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const exception = await resolveShipmentException(
      req.user.id,
      req.user.role,
      String(req.params.id),
      String(req.params.exceptionId),
      req.body
    );
    return sendSuccess(res, { exception }, "Shipment exception updated");
  } catch (error) {
    return next(error);
  }
}

export async function initiateReturnController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await initiateShipmentReturn(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { shipment }, "Shipment return initiated");
  } catch (error) {
    return next(error);
  }
}

export async function confirmReturnController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const shipment = await confirmShipmentReturn(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body,
      req.file
    );
    return sendSuccess(res, { shipment }, "Shipment return completed");
  } catch (error) {
    return next(error);
  }
}

export async function adjustReturnInventoryController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await adjustReturnedShipmentInventory(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(
      res,
      result,
      "Returned shipment inventory adjusted with audit log"
    );
  } catch (error) {
    return next(error);
  }
}
