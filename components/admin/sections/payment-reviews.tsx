"use client";

import { useRef, useState } from "react";
import { api, money, mutation } from "@/lib/api";
import type { ManualPaymentReviews } from "@/lib/contracts";
import { Saved } from "@/components/common";
import {
  mergeRows,
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  RecentSignIn,
  usePanelRead,
} from "./panel-shared";

type Payment = ManualPaymentReviews["items"][number];
type Decision = "approve" | "reject";
const methods = {
  easypaisa: "Easypaisa",
  bank_transfer: "Bank transfer",
  sadapay: "SadaPay",
  nayapay: "NayaPay",
  jazzcash: "JazzCash",
};
function readPayments(after: string | null, signal: AbortSignal) {
  const query = new URLSearchParams({ limit: "25" });
  if (after !== null) query.set("after", after);
  return api<ManualPaymentReviews>(
    "/v1/admin/billing/manual-payments?" + query,
    { signal },
  );
}
function appendPayments(old: ManualPaymentReviews, next: ManualPaymentReviews) {
  return {
    ...next,
    items: mergeRows(old.items, next.items, (item) => item.transactionId),
  };
}

export function PaymentReviews({ fresh }: { fresh: boolean }) {
  const { page, setPage, pending, error, load } = usePanelRead(
    readPayments,
    appendPayments,
  );
  const [notice, setNotice] = useState("");
  async function saved(payment: Payment, action: Decision) {
    setPage(
      (current) =>
        current && {
          ...current,
          items: current.items.filter(
            (row) => row.transactionId !== payment.transactionId,
          ),
        },
    );
    setNotice(
      `Payment ${payment.transactionId} ${action === "approve" ? "approved" : "rejected"}.`,
    );
    await load();
  }
  return (
    <Panel
      id="payment-reviews"
      title="Awaiting verification"
      description="Check the receiving account before approving a payment. Customer references and receipts are unverified."
      actions={
        <button
          type="button"
          className="ops-secondary"
          onClick={() => void load()}
        >
          Refresh payments
        </button>
      }
    >
      {!fresh && (
        <RecentSignIn section="payments">
          Payment decisions require a recent sign-in.
        </RecentSignIn>
      )}
      {notice && <Saved>{notice}</Saved>}
      <PanelError message={error} section="payments" />
      <p className="ops-status" role="status">
        {pending
          ? "Loading pending payments…"
          : page &&
            (page.items.length
              ? `${page.items.length} awaiting review on this list.`
              : "No payments are waiting for review.")}
      </p>
      {page && page.items.length > 0 && (
        <div className="ops-rows">
          {page.items.map((payment) => (
            <PaymentReview
              key={payment.transactionId}
              payment={payment}
              fresh={fresh}
              saved={(action) => saved(payment, action)}
            />
          ))}
        </div>
      )}
      {page?.nextCursor && (
        <button
          type="button"
          className="ops-secondary"
          disabled={pending}
          onClick={() => void load(page.nextCursor)}
        >
          Load more payments
        </button>
      )}
    </Panel>
  );
}

function PaymentReview({
  payment,
  fresh,
  saved,
}: {
  payment: Payment;
  fresh: boolean;
  saved: (action: Decision) => Promise<void>;
}) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<Decision | null>(null);
  const [error, setError] = useState("");
  const intent = useRef<{ body: string; key: string } | null>(null);
  async function decide(action: Decision, form: HTMLFormElement) {
    if (busy || !fresh) return;
    const data = new FormData(form);
    const raw = String(data.get("amount") ?? "");
    const amount = Math.round(Number(raw) * 100);
    const reference = String(data.get("reference") ?? "");
    if (action === "approve") {
      if (
        !checked ||
        !/^\d+(\.\d{1,2})?$/.test(raw) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0
      ) {
        setError(
          "Confirm receipt and enter the positive amount actually received in PKR.",
        );
        return;
      }
      if (!reference.trim() || !/^[A-Za-z0-9 .:/_-]{1,128}$/.test(reference)) {
        setError(
          "Enter the bank or wallet reference using letters, numbers, spaces, periods, colons, slashes, underscores or hyphens.",
        );
        return;
      }
    }
    const body =
      action === "approve"
        ? {
            verifiedAmountMinor: amount,
            verifiedCurrency: "PKR",
            verifiedDestinationId: payment.destination.destinationId,
            settlementReference: reference,
          }
        : { reason: String(data.get("reason")) };
    const identity = JSON.stringify({ action, body });
    if (intent.current?.body !== identity)
      intent.current = { body: identity, key: crypto.randomUUID() };
    setBusy(action);
    setError("");
    try {
      await api(
        `/v1/admin/billing/manual-payments/${payment.transactionId}/${action}`,
        mutation("POST", body, intent.current.key),
      );
      await saved(action);
    } catch (e) {
      setError(panelFailure(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <details className="ops-disclosure">
      <summary>
        <span className="ops-identity">
          <strong>{money(payment.amountMinor)}</strong>
          <small>
            {methods[payment.method]} ·{" "}
            <PanelTime value={payment.submittedAt ?? payment.createdAt} />
          </small>
        </span>
        <span className="ops-badge ops-warning">Pending review</span>
      </summary>
      <div className="ops-detail">
        <dl className="ops-facts">
          <div>
            <dt>Receiving account</dt>
            <dd>
              {payment.destination.accountTitle} ·{" "}
              {payment.destination.bankName ?? methods[payment.method]} ·{" "}
              {payment.destination.accountNumber}
            </dd>
          </div>
          <div>
            <dt>Customer reference (unverified)</dt>
            <dd>{payment.claimedReference ?? "No reference supplied"}</dd>
          </div>
          <div>
            <dt>Transaction</dt>
            <dd>{payment.transactionId}</dd>
          </div>
          <div>
            <dt>Account / plan</dt>
            <dd>
              {payment.accountId} · {payment.planId}
            </dd>
          </div>
        </dl>
        <PanelError message={error} section="payments" />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void decide("approve", e.currentTarget);
          }}
        >
          <fieldset disabled={!fresh || !!busy} className="ops-action-box">
            <legend>Confirm settlement</legend>
            <div className="ops-fields">
              <label className="ops-field">
                Amount actually received (PKR)
                <input
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="0.00"
                  pattern="[0-9]+(\.[0-9]{1,2})?"
                />
              </label>
              <label className="ops-field">
                Verified bank or wallet reference
                <input
                  name="reference"
                  required
                  maxLength={128}
                  autoComplete="off"
                />
              </label>
            </div>
            <label className="ops-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              I checked this receiving account and confirmed the payment
              arrived.
            </label>
            <button disabled={!checked}>
              {busy === "approve"
                ? "Saving decision…"
                : "Approve and activate plan"}
            </button>
          </fieldset>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void decide("reject", e.currentTarget);
          }}
        >
          <fieldset disabled={!fresh || !!busy} className="ops-action-box">
            <legend>Reject this payment</legend>
            <div className="ops-actions">
              <label className="ops-field">
                Reason for rejection
                <select name="reason">
                  <option value="NOT_RECEIVED">Payment not received</option>
                  <option value="AMOUNT_MISMATCH">Amount does not match</option>
                  <option value="WRONG_DESTINATION">
                    Wrong receiving account
                  </option>
                  <option value="DUPLICATE_REFERENCE">
                    Reference used already
                  </option>
                  <option value="UNVERIFIABLE">Could not verify</option>
                </select>
              </label>
              <button className="ops-destructive">
                {busy === "reject" ? "Saving decision…" : "Reject payment"}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </details>
  );
}
