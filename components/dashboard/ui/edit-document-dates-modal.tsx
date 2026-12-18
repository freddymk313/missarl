"use client";

import { useState } from "react";
import { AlertCircle, CalendarClock, Loader2, ShieldAlert } from "lucide-react";
import { ResponsiveModal } from "@/components/dashboard/ui/responsive-modal";
import { toIsoDateSlice } from "@/lib/date-utils";

export interface DateFieldConfig {
  key: string;
  label: string;
  currentValue: string | null | undefined;
  required?: boolean;
  helperText?: string;
}

export interface EditDocumentDatesModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  documentReference: string;
  fields: DateFieldConfig[];
  requiresConfirmation?: boolean;
  confirmationMessage?: string;
  onSubmit: (
    values: Record<string, string>,
    reason: string,
  ) => Promise<{ success: boolean; error?: string }>;
}

function EditDocumentDatesForm({
  onClose,
  documentReference,
  fields,
  requiresConfirmation = false,
  confirmationMessage,
  onSubmit,
}: Omit<EditDocumentDatesModalProps, "open" | "title">) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of fields) {
      init[f.key] = toIsoDateSlice(f.currentValue);
    }
    return init;
  });
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(!requiresConfirmation);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    for (const f of fields) {
      if (f.required && !values[f.key]) {
        setError(`${f.label} is required.`);
        return;
      }
    }

    if (requiresConfirmation && !confirmed) {
      setError("Please confirm that you want to update this document's dates.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await onSubmit(values, reason.trim());
      if (!res.success) {
        setError(res.error || "Failed to update document dates.");
        return;
      }
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to update document dates.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <CalendarClock className="size-4 text-primary shrink-0" />
          <span className="text-muted-foreground font-medium">Document:</span>
          <span className="font-mono font-black text-foreground">
            {documentReference}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-destructive/10 p-3 text-xs font-semibold text-destructive border border-destructive/20 flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-3">
        {fields.map((field) => {
          const currentDisplay = toIsoDateSlice(field.currentValue) || "—";
          return (
            <div key={field.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-bold text-foreground">
                  {field.label}
                  {field.required ? " *" : ""}
                </label>
                <span className="text-[10px] font-mono text-muted-foreground">
                  Current: {currentDisplay}
                </span>
              </div>
              <input
                type="date"
                required={field.required}
                value={values[field.key] ?? ""}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    [field.key]: e.target.value,
                  }))
                }
                className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs font-mono text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              />
              {field.helperText && (
                <p className="text-[11px] text-muted-foreground">
                  {field.helperText}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-1">
        <label className="block text-xs font-bold text-foreground">
          Correction Reason{" "}
          <span className="text-muted-foreground font-normal">(optional)</span>
        </label>
        <input
          type="text"
          maxLength={250}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Backdated per signed customer acknowledgment"
          className="h-9 w-full rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20"
        />
      </div>

      {requiresConfirmation && (
        <label className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 rounded border-border accent-primary cursor-pointer"
          />
          <span className="leading-relaxed">
            <ShieldAlert className="inline size-3.5 text-warning mr-1 -mt-0.5" />
            {confirmationMessage ||
              "Confirm date-only correction on this finalized document. Reference numbers, amounts, and linked documents will remain unchanged."}
          </span>
        </label>
      )}

      <div className="flex justify-end gap-2 pt-3 border-t border-border">
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="h-9 px-4 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition-colors shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-2"
        >
          {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
          Save Changes
        </button>
      </div>
    </form>
  );
}

export function EditDocumentDatesModal({
  open,
  onClose,
  title,
  documentReference,
  fields,
  requiresConfirmation = false,
  confirmationMessage,
  onSubmit,
}: EditDocumentDatesModalProps) {
  const formKey = `${documentReference}-${fields.map((f) => `${f.key}:${f.currentValue ?? ""}`).join("|")}`;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title={title}
      maxWidthClass="max-w-md"
    >
      {open && (
        <EditDocumentDatesForm
          key={formKey}
          onClose={onClose}
          documentReference={documentReference}
          fields={fields}
          requiresConfirmation={requiresConfirmation}
          confirmationMessage={confirmationMessage}
          onSubmit={onSubmit}
        />
      )}
    </ResponsiveModal>
  );
}
