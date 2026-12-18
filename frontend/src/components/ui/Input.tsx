import React, { useId } from "react";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Input({ label, id, error, hint, className = "", ...props }: InputProps) {
  const autoId = useId();
  const inputId = id || props.name || autoId;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-millet-ink">
        {label}
        {props.required && <span className="ml-0.5 text-red-600">*</span>}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
        className={`w-full rounded-lg border bg-white px-3.5 py-2 text-sm text-millet-ink placeholder:text-millet-muted/70 focus:outline-none focus:ring-2 focus:ring-millet-green/30 ${
          error ? "border-red-400 focus:border-red-500" : "border-millet-border focus:border-millet-green"
        } ${className}`}
        {...props}
      />
      {hint && !error && (
        <p id={`${inputId}-hint`} className="text-xs text-millet-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${inputId}-error`} className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  children: React.ReactNode;
}

export function Select({ label, id, error, className = "", children, ...props }: SelectProps) {
  const autoId = useId();
  const selectId = id || props.name || autoId;
  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="block text-sm font-medium text-millet-ink">
        {label}
        {props.required && <span className="ml-0.5 text-red-600">*</span>}
      </label>
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        className={`w-full rounded-lg border bg-white px-3.5 py-2 text-sm text-millet-ink focus:outline-none focus:ring-2 focus:ring-millet-green/30 ${
          error ? "border-red-400 focus:border-red-500" : "border-millet-border focus:border-millet-green"
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
