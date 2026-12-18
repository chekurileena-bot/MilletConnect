import React from "react";

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  align?: "left" | "center";
}) {
  if (align === "center") {
    return (
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        {eyebrow && (
          <p className="inline-flex items-center gap-1.5 rounded-full border border-millet-green/20 bg-millet-sage-soft px-3 py-1 text-xs font-semibold uppercase tracking-wider text-millet-green">
            {eyebrow}
          </p>
        )}
        <h2 className="text-2xl font-bold tracking-tight text-millet-ink sm:text-3xl">{title}</h2>
        {description && (
          <p className="text-sm leading-relaxed text-millet-muted sm:text-base">{description}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl space-y-2">
        {eyebrow && (
          <p className="inline-flex items-center gap-1.5 rounded-full border border-millet-green/20 bg-millet-sage-soft px-3 py-1 text-xs font-semibold uppercase tracking-wider text-millet-green">
            {eyebrow}
          </p>
        )}
        <h2 className="text-2xl font-bold tracking-tight text-millet-ink sm:text-3xl">{title}</h2>
        {description && (
          <p className="text-sm leading-relaxed text-millet-muted sm:text-base">{description}</p>
        )}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}
