"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { recordPayment, updatePaymentDate } from "@/lib/db/payments";
import { logAudit } from "@/lib/db/audit";
import { validateIsoCalendarDate } from "@/lib/date-utils";

export async function recordPaymentAction(payload: {
  clientId: string;
  amount: number;
  paymentMethod: string;
  referenceNumber: string;
  paymentDate?: string;
  notes?: string;
  allocations?: Array<{ invoiceId: string; amount: number }>;
}) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  if (!payload.clientId) {
    return { success: false, error: "Veuillez sélectionner un client." };
  }

  if (typeof payload.amount !== "number" || !Number.isFinite(payload.amount) || payload.amount <= 0) {
    return { success: false, error: "Le montant du paiement doit être un nombre valide supérieur à zéro." };
  }

  if (payload.allocations) {
    for (const alloc of payload.allocations) {
      if (typeof alloc.amount !== "number" || !Number.isFinite(alloc.amount) || alloc.amount < 0) {
        return { success: false, error: "Chaque allocation de facture doit être un montant valide positif ou nul." };
      }
    }
  }

  if (!payload.referenceNumber || !payload.referenceNumber.trim()) {
    return { success: false, error: "Le numéro de référence du paiement (bordereau bancaire, virement, etc.) est obligatoire." };
  }

  try {
    const payment = await recordPayment({
      ...payload,
      userId: session.id,
    });

    revalidatePath("/dashboard/payments");
    revalidatePath("/dashboard/invoices");
    revalidatePath("/dashboard/statements");
    revalidatePath("/dashboard/paiements");
    revalidatePath("/dashboard/factures");
    revalidatePath("/dashboard/releves");
    revalidatePath(`/dashboard/clients/${payload.clientId}`);
    return { success: true, payment };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur lors de l'enregistrement du paiement.";
    return { success: false, error: message };
  }
}

export async function updatePaymentDateAction(payload: {
  paymentId: string;
  paymentDate: string;
  reason?: string;
  expectedUpdatedAt?: string;
}) {
  const session = await requireSession(["SUPER_ADMIN", "ADMIN"]);

  if (!payload.paymentId) {
    return { success: false, error: "Payment ID is missing." };
  }

  const payCheck = validateIsoCalendarDate(payload.paymentDate, "Payment Date");
  if (!payCheck.ok) return { success: false, error: payCheck.error };

  try {
    const result = await updatePaymentDate({
      paymentId: payload.paymentId,
      paymentDate: payCheck.value,
      expectedUpdatedAt: payload.expectedUpdatedAt,
    });

    await logAudit({
      userId: session.id,
      action: "PAYMENT_DATE_UPDATED",
      entityType: "PAYMENT",
      entityId: payload.paymentId,
      details: {
        paymentNumber: result.payment.paymentNumber,
        previousPaymentDate: result.previousPaymentDate,
        newPaymentDate: payCheck.value,
        reason: payload.reason?.trim() || null,
      },
    });

    revalidatePath("/dashboard/payments");
    revalidatePath("/dashboard/invoices");
    revalidatePath("/dashboard/statements");
    revalidatePath(`/dashboard/clients/${result.payment.clientId}`);
    return { success: true, payment: result.payment };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update payment date.";
    return { success: false, error: message };
  }
}
