import { WebhookProcessingStatus } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import { ingestRazorpayWebhook } from "./webhooks.service";

export async function razorpayWebhookController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!Buffer.isBuffer(req.body)) {
      throw new AppError(
        "Raw request buffer is required for webhook signature verification",
        400,
        "RAW_BODY_REQUIRED"
      );
    }

    const signature = req.header("x-razorpay-signature") ?? "";
    const eventId = req.header("x-razorpay-event-id") ?? undefined;

    const result = await ingestRazorpayWebhook(req.body, { signature, eventId });
    if (result.status === WebhookProcessingStatus.FAILED && "isRetryable" in result && result.isRetryable) {
      return res.status(503).json({
        success: false,
        code: "TRANSIENT_WEBHOOK_PROCESSING_ERROR",
        message: "Webhook stored securely and queued for retry after transient error",
        data: result,
      });
    }

    return sendSuccess(res, result, "Webhook acknowledged");
  } catch (error) {
    return next(error);
  }
}
