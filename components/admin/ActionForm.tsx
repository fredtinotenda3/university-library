"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

type Result = { success: true; data?: unknown } | { success: false; error: string };

/** A server action may return { message } (or { note }) to tell the person something more than "saved", such as "3 e-mails could not be queued". */
const detail = (res: { data?: unknown }): string | undefined => {
  const d = res.data as { message?: unknown; note?: unknown } | undefined;
  const m = d?.message ?? d?.note;
  return typeof m === "string" ? m : undefined;
};

/**
 * A plain HTML form (native labels and controls, so it stays accessible) that
 * submits through a server action. The server action validates everything again;
 * this component only gathers values and reports the outcome.
 */
export default function ActionForm({
  action,
  submitLabel,
  successMessage,
  resetOnSuccess = true,
  tone = "light",
  extra,
  className,
  children,
}: {
  action: (values: Record<string, unknown>) => Promise<Result>;
  submitLabel: string;
  successMessage: string;
  resetOnSuccess?: boolean;
  /** "dark" for pages on the dark member theme. */
  tone?: "light" | "dark";
  /** Values the form always sends (ids), not typed by the user. */
  extra?: Record<string, unknown>;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const values: Record<string, unknown> = { ...extra };
    for (const [k, v] of new FormData(form).entries()) if (typeof v === "string") values[k] = v;
    setError(null);
    start(async () => {
      const res = await action(values);
      if (res.success) {
        toast({ title: successMessage, description: detail(res) });
        if (resetOnSuccess) ref.current?.reset();
        router.refresh();
      } else {
        setError(res.error);
        toast({ title: "Could not save", description: res.error, variant: "destructive" });
      }
    });
  };

  return (
    <form ref={ref} onSubmit={onSubmit} data-tone={tone} className={`group ${className ?? "grid gap-4 sm:grid-cols-2"}`} aria-busy={pending}>
      {children}
      <div className="flex flex-col gap-2 sm:col-span-2">
        {error && <p role="alert" className="text-sm text-red-800 group-data-[tone=dark]:text-red-400">{error}</p>}
        <Button type="submit" className="w-fit bg-primary-admin text-white group-data-[tone=dark]:bg-primary group-data-[tone=dark]:text-dark-100" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** A labelled native field. */
export function Field({
  label,
  name,
  type = "text",
  required,
  hint,
  defaultValue,
  id: idProp,
  children,
}: {
  label: string;
  name: string;
  /** Override when the same field name appears more than once on a page. */
  id?: string;
  type?: string;
  required?: boolean;
  hint?: string;
  defaultValue?: string | number | null;
  children?: React.ReactNode; // when given, rendered instead of an <input> (e.g. <select>)
}) {
  const id = idProp ?? `f-${name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-dark-500 group-data-[tone=dark]:text-light-100">
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      {children ?? (
        <input id={id} name={name} type={type} required={required} defaultValue={defaultValue ?? undefined} aria-describedby={hint ? `${id}-hint` : undefined} className="book-form_input rounded-md px-4" />
      )}
      {hint && <p id={`${id}-hint`} className="text-xs text-slate-500 group-data-[tone=dark]:text-light-500">{hint}</p>}
    </div>
  );
}

export const selectClass = "book-form_input w-full rounded-md px-4";

/** One-click action (make current, withdraw). */
export function ActionButton({
  action,
  values,
  label,
  ariaLabel,
  confirm,
  successMessage,
}: {
  action: (values: Record<string, unknown>) => Promise<Result>;
  values: Record<string, unknown>;
  label: string;
  ariaLabel: string;
  confirm?: string;
  successMessage: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={ariaLabel}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const res = await action(values);
          if (res.success) toast({ title: successMessage, description: detail(res) });
          else toast({ title: "Could not save", description: res.error, variant: "destructive" });
          router.refresh();
        });
      }}
    >
      {pending ? "Working…" : label}
    </Button>
  );
}
