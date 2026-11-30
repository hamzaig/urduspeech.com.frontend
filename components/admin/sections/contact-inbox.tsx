"use client";

import { useState } from "react";
import { api, mutation } from "@/lib/api";
import type { ContactMessage, ContactMessages } from "@/lib/contracts";
import {
  mergeRows,
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  usePanelRead,
} from "./panel-shared";

type InboxPage = ContactMessages & { before: string | null };

async function readMessages(
  before: string | null,
  signal: AbortSignal,
): Promise<InboxPage> {
  const query = before === null ? "" : "?" + new URLSearchParams({ before });
  const result = await api<ContactMessages>(
    "/v1/admin/contact-messages" + query,
    { signal },
  );
  // The API pages chronologically, independent of the unread-first display order.
  return {
    ...result,
    before:
      result.messages.length === 50 ? result.messages[49].createdAt : null,
  };
}
function appendMessages(old: InboxPage, next: InboxPage) {
  return {
    ...next,
    messages: mergeRows(old.messages, next.messages, (message) => message.id),
  };
}

export function ContactInbox() {
  const { page, setPage, pending, error, load } = usePanelRead(
    readMessages,
    appendMessages,
  );
  const [marking, setMarking] = useState<string | null>(null);
  const [markError, setMarkError] = useState("");
  const messages = [...(page?.messages ?? [])].sort(
    (a, b) => Number(a.read) - Number(b.read),
  );

  async function mark(message: ContactMessage) {
    if (marking || pending) return;
    setMarking(message.id);
    setMarkError("");
    try {
      const updated = await api<ContactMessage>(
        `/v1/admin/contact-messages/${message.id}`,
        mutation("PATCH", { read: !message.read }),
      );
      setPage((current) => {
        const previous = current?.messages.find(
          (item) => item.id === updated.id,
        );
        if (!current || !previous) return current;
        return {
          ...current,
          unread: Math.max(
            0,
            current.unread + Number(previous.read) - Number(updated.read),
          ),
          messages: current.messages.map((item) =>
            item.id === updated.id ? updated : item,
          ),
        };
      });
    } catch (e) {
      setMarkError(panelFailure(e));
    } finally {
      setMarking(null);
    }
  }

  return (
    <Panel
      id="contact-messages"
      title="Incoming messages"
      description="Unread messages appear first. Open a sender’s email address to reply from your own mailbox."
      actions={
        <button
          type="button"
          className="ops-secondary"
          disabled={!!marking}
          onClick={() => {
            setMarkError("");
            void load();
          }}
        >
          Refresh messages
        </button>
      }
    >
      <PanelError message={markError || error} />
      <p className="ops-status" role="status">
        {pending
          ? "Loading messages…"
          : page &&
            (messages.length
              ? `${page.unread} unread · ${messages.length} shown.`
              : "No contact messages yet.")}
      </p>
      {messages.length > 0 && (
        <div className="ops-rows">
          {messages.map((item) => (
            <article
              key={item.id}
              className="ops-entry"
              aria-label={`Message from ${item.name}`}
            >
              <div className="ops-row-heading">
                <h3 dir="auto">{item.subject}</h3>
                <span
                  className={item.read ? "ops-badge" : "ops-badge ops-accent"}
                >
                  {item.read ? "Read" : "Unread"}
                </span>
              </div>
              <div className="ops-byline">
                <span dir="auto">{item.name}</span>
                <a href={`mailto:${encodeURIComponent(item.email)}`}>
                  {item.email}
                </a>
                <PanelTime value={item.createdAt} />
              </div>
              <p className="ops-message" dir="auto">
                {item.message}
              </p>
              <button
                type="button"
                className="ops-secondary"
                disabled={pending || !!marking}
                onClick={() => void mark(item)}
              >
                {marking === item.id
                  ? "Updating…"
                  : item.read
                    ? "Mark unread"
                    : "Mark read"}
              </button>
            </article>
          ))}
        </div>
      )}
      {page?.before && (
        <button
          type="button"
          className="ops-secondary"
          disabled={pending || !!marking}
          onClick={() => void load(page.before)}
        >
          Load older messages
        </button>
      )}
    </Panel>
  );
}
