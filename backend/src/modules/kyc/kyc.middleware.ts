import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { AppError } from "../../utils/appError";
import { MAX_KYC_FILE_SIZE_BYTES } from "../../utils/fileSecurity";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_KYC_FILE_SIZE_BYTES,
    files: 1,
  },
});

export function handleSingleKycUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single("document")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        next(new AppError("Document exceeds the maximum size limit of 5 MB.", 413, "FILE_TOO_LARGE"));
        return;
      }
      next(new AppError(`Upload error: ${err.message}`, 400, "UPLOAD_ERROR"));
      return;
    }

    next(err);
  });
}
