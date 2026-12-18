import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { sendSuccess } from "../../utils/apiResponse";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications.service";

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get("/", async (req, res, next) => {
  try {
    const unreadOnly = req.query.unreadOnly === "true";
    const result = await listUserNotifications(req.user!.id, unreadOnly);
    return sendSuccess(res, result, "Notifications fetched");
  } catch (error) {
    return next(error);
  }
});

notificationsRouter.patch("/read-all", async (req, res, next) => {
  try {
    await markAllNotificationsRead(req.user!.id);
    return sendSuccess(res, null, "All notifications marked as read");
  } catch (error) {
    return next(error);
  }
});

notificationsRouter.patch("/:id/read", async (req, res, next) => {
  try {
    const notification = await markNotificationRead(req.user!.id, String(req.params.id));
    return sendSuccess(res, { notification }, "Notification marked as read");
  } catch (error) {
    return next(error);
  }
});
