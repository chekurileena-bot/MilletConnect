"use client";

import React, { useState } from "react";
import Image from "next/image";
import { Sprout } from "lucide-react";

export function AgriImage({
  src,
  alt,
  fallbackSrc,
  className = "",
  priority = false,
  sizes = "(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw",
}: {
  src?: string | null;
  alt: string;
  fallbackSrc?: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);

  const activeSrc = !failedPrimary && src ? src : !failedFallback && fallbackSrc ? fallbackSrc : null;

  if (!activeSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-millet-sage-soft to-millet-cream text-millet-green ${className}`}
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/80 shadow-sm">
          <Sprout className="h-5 w-5" aria-hidden="true" />
        </div>
        <span className="max-w-[80%] text-center text-[11px] font-medium text-millet-muted">
          MilletConnect Harvest Lot
        </span>
      </div>
    );
  }

  const isLocal = activeSrc.startsWith("/");

  return (
    <Image
      src={activeSrc}
      alt={alt}
      fill
      priority={priority}
      sizes={sizes}
      unoptimized={!isLocal}
      onError={() => {
        if (!failedPrimary && src) {
          setFailedPrimary(true);
        } else {
          setFailedFallback(true);
        }
      }}
      className={`object-cover ${className}`}
    />
  );
}
