"use client";

import { useEffect, useRef, useState } from "react";
import { api, mutation } from "@/lib/api";
import type {
  ComputeAccounts,
  ComputeAccountInput,
  ComputeAccountPatch,
} from "@/lib/contracts";
import { Saved } from "@/components/common";
import {
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  RecentSignIn,
  usePanelRead,
} from "./panel-shared";

type Account = ComputeAccounts["accounts"][number];

function readAccounts(_cursor: string | null, signal: AbortSignal) {
  return api<ComputeAccounts>("/v1/admin/compute/accounts", { signal });
}

function attentionOrder(account: Account) {
  if (!account.enabled) return 2;
  return account.status === "quarantined" ||
    account.lastError ||
    !account.config.imageId
    ? 0
    : 1;
}
const issueLabels = new Map([
  ["capacity", "Capacity limit"],
  ["authentication", "Authentication failed"],
  ["permission", "Permission denied"],
  ["configuration", "Configuration issue"],
  ["transient", "Temporary failure"],
  ["unknown", "Unknown provider error"],
]);

export function ModalAccounts({ fresh }: { fresh: boolean }) {
  const { page, pending, error, load } = usePanelRead(readAccounts);
  const [editing, setEditing] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testError, setTestError] = useState("");
  const [notice, setNotice] = useState("");
  const testKeys = useRef(new Map<string, string>());
  const opener = useRef<HTMLButtonElement | null>(null);
  const accounts = [...(page?.accounts ?? [])].sort(
    (a, b) => attentionOrder(a) - attentionOrder(b) || a.priority - b.priority,
  );
  const selected = accounts.find((account) => account.id === editing);
  useEffect(() => {
    if (editing === null && opener.current) {
      opener.current.focus();
      opener.current = null;
    }
  }, [editing]);

  function edit(id: string, button: HTMLButtonElement) {
    opener.current = button;
    setEditing(id);
    setNotice("");
    setTestError("");
  }

  async function test(account: Account) {
    if (!fresh || testing || editing) return;
    setTesting(account.id);
    setTestError("");
    setNotice("");
    const identity = `${account.id}:${account.version}`;
    const key = testKeys.current.get(identity) ?? crypto.randomUUID();
    testKeys.current.set(identity, key);
    try {
      const result = await api<{ ok: true; version: number }>(
        `/v1/admin/compute/accounts/${account.id}/test`,
        mutation("POST", {}, key),
      );
      testKeys.current.delete(identity);
      setNotice(
        `${account.name} passed its connection and runtime test (version ${result.version}).`,
      );
      await load();
    } catch (e) {
      setTestError(panelFailure(e));
    } finally {
      setTesting(null);
    }
  }
  return (
    <Panel
      id="compute-accounts"
      title="Provider accounts"
      description="Lower priority numbers are tried first. After a quota or temporary failure, the next account can take over once the previous sandbox has stopped."
      actions={
        <>
          <button
            type="button"
            className="ops-secondary"
            disabled={!!testing}
            onClick={() => {
              setTestError("");
              void load();
            }}
          >
            Refresh accounts
          </button>
          <button
            type="button"
            disabled={!fresh || !!testing || !!editing}
            onClick={(e) => edit("new", e.currentTarget)}
          >
            Add Modal account
          </button>
        </>
      }
    >
      {!fresh && (
        <RecentSignIn section="compute">
          Adding, editing or testing an account requires a recent sign-in.
        </RecentSignIn>
      )}
      {notice && <Saved>{notice}</Saved>}
      <PanelError message={testError || error} section="compute" />
      {fresh && (editing === "new" || selected) && (
        <AccountEditor
          key={selected ? `${selected.id}:${selected.version}` : "new"}
          account={selected ?? null}
          cancel={() => setEditing(null)}
          saved={async () => {
            setNotice(
              selected ? `${selected.name} updated.` : "Modal account added.",
            );
            setEditing(null);
            await load();
          }}
        />
      )}
      <p className="ops-status" role="status">
        {pending
          ? "Loading compute accounts…"
          : page &&
            (accounts.length
              ? `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"} configured.`
              : "No accounts are listed. Add the first account or import the server configuration.")}
      </p>
      {accounts.length > 0 && (
        <>
          <p className="ops-footnote" id="compute-test-cost">
            Each connection test starts one sandbox with 1 CPU and 2 GiB of
            memory for up to 60 seconds. Provider usage may be billed.
          </p>
          <div className="ops-rows">
            {accounts.map((account) => (
              <article
                key={account.id}
                className="ops-entry"
                aria-label={account.name}
              >
                <div className="ops-row-heading">
                  <h3>{account.name}</h3>
                  <span
                    className={
                      attentionOrder(account) === 0
                        ? "ops-badge ops-warning"
                        : account.enabled
                          ? "ops-badge ops-accent"
                          : "ops-badge"
                    }
                  >
                    {!account.enabled
                      ? "Disabled"
                      : account.status === "quarantined" || account.lastError
                        ? "Needs attention"
                        : !account.config.imageId
                          ? "Awaiting image"
                          : "Enabled"}
                  </span>
                </div>
                <dl className="ops-facts">
                  <div>
                    <dt>Priority</dt>
                    <dd>{account.priority}</dd>
                  </div>
                  <div>
                    <dt>Concurrent sandboxes</dt>
                    <dd>{account.maxConcurrent}</dd>
                  </div>
                  <div>
                    <dt>App / environment</dt>
                    <dd>
                      {account.config.appName} / {account.config.environment}
                    </dd>
                  </div>
                  <div>
                    <dt>Runtime image</dt>
                    <dd>
                      {account.config.imageId ??
                        "Image building · added on the next sync"}
                    </dd>
                  </div>
                  {account.config.alignmentImageId && (
                    <div>
                      <dt>Alignment image</dt>
                      <dd>{account.config.alignmentImageId}</dd>
                    </div>
                  )}
                </dl>
                {account.lastError && (
                  <p className="ops-reauth">
                    Last issue:{" "}
                    {issueLabels.get(account.lastError) ?? "Provider error"}.{" "}
                    {account.cooldownUntil ? (
                      <>
                        Cooldown until{" "}
                        <PanelTime value={account.cooldownUntil} />.
                      </>
                    ) : (
                      "Review the configuration and test the account."
                    )}
                  </p>
                )}
                <div className="ops-actions">
                  <button
                    type="button"
                    className="ops-secondary"
                    disabled={!fresh || !!testing || !!editing}
                    onClick={(e) => edit(account.id, e.currentTarget)}
                  >
                    Edit account
                  </button>
                  <button
                    type="button"
                    className="ops-secondary"
                    aria-describedby="compute-test-cost"
                    disabled={!fresh || !!testing || !!editing}
                    onClick={() => void test(account)}
                  >
                    {testing === account.id ? "Testing…" : "Test connection"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}

function AccountEditor({
  account,
  cancel,
  saved,
}: {
  account: Account | null;
  cancel: () => void;
  saved: () => Promise<void>;
}) {
  const [rotate, setRotate] = useState(!account),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key = useRef<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      data = new FormData(form),
      value = (name: string) => String(data.get(name) ?? "");
    setBusy(true);
    setError("");
    try {
      key.current ??= crypto.randomUUID();
      const config: ComputeAccountInput["config"] | undefined = rotate
        ? {
            provider: "modal",
            tokenId: value("tokenId"),
            tokenSecret: value("tokenSecret"),
            appName: value("appName"),
            environment: value("environment"),
            ...(value("imageId").trim()
              ? { imageId: value("imageId").trim() }
              : {}),
            ...(value("alignmentImageId").trim()
              ? { alignmentImageId: value("alignmentImageId").trim() }
              : {}),
            cpu: Number(value("cpu")),
            memoryMiB: Number(value("memoryMiB")),
            timeoutMs: Number(value("timeoutMs")),
          }
        : undefined;
      const common = {
        name: value("name"),
        priority: Number(value("priority")),
        maxConcurrent: Number(value("maxConcurrent")),
        enabled: data.has("enabled"),
      };
      if (account) {
        const body: ComputeAccountPatch = {
          ...common,
          expectedVersion: account.version,
          ...(config ? { config } : {}),
        };
        await api(
          `/v1/admin/compute/accounts/${account.id}`,
          mutation("PATCH", body, key.current),
        );
      } else {
        const body: ComputeAccountInput = { ...common, config: config! };
        await api(
          "/v1/admin/compute/accounts",
          mutation("POST", body, key.current),
        );
      }
      form.reset();
      await saved();
    } catch (e) {
      setError(panelFailure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="ops-editor"
      onSubmit={save}
      onChange={() => {
        key.current = null;
      }}
      autoComplete="off"
    >
      <h3>{account ? "Edit " + account.name : "Add Modal account"}</h3>
      <PanelError message={error} section="compute" />
      <fieldset disabled={busy}>
        <legend>Account configuration</legend>
        <div className="ops-fields">
          <label className="ops-field">
            Account name
            <input
              ref={nameInput}
              name="name"
              defaultValue={account?.name ?? ""}
              maxLength={100}
              required
            />
          </label>
          <label className="ops-field">
            Priority
            <input
              name="priority"
              type="number"
              defaultValue={account?.priority ?? 100}
              min={0}
              max={10000}
              required
            />
          </label>
          <label className="ops-field">
            Concurrent sandboxes
            <input
              name="maxConcurrent"
              type="number"
              defaultValue={account?.maxConcurrent ?? 1}
              min={1}
              max={16}
              required
            />
          </label>
        </div>
        <label className="ops-check">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={account?.enabled ?? true}
          />
          Use this account for new work
        </label>
        {account && (
          <label className="ops-check">
            <input
              type="checkbox"
              checked={rotate}
              onChange={(e) => setRotate(e.target.checked)}
            />
            Replace credentials and runtime configuration
          </label>
        )}
        {rotate && (
          <>
            <div className="ops-fields">
              <label className="ops-field">
                Token ID
                <input
                  name="tokenId"
                  type="password"
                  autoComplete="new-password"
                  required
                  pattern="ak-([A-Za-z0-9_]|-)+"
                  spellCheck={false}
                />
              </label>
              <label className="ops-field">
                Token secret
                <input
                  name="tokenSecret"
                  type="password"
                  autoComplete="new-password"
                  minLength={16}
                  required
                />
              </label>
              <label className="ops-field">
                Modal app name
                <input
                  name="appName"
                  pattern="urduspeech-([a-z0-9]|-)+"
                  title="Use urduspeech- followed by lowercase letters, numbers or hyphens."
                  defaultValue={
                    account?.config.appName ?? "urduspeech-compute-production"
                  }
                  required
                />
              </label>
              <label className="ops-field">
                Environment
                <input
                  name="environment"
                  pattern="([a-z0-9]|-)+"
                  title="Use lowercase letters, numbers or hyphens."
                  defaultValue={account?.config.environment ?? "main"}
                  required
                />
              </label>
              <label className="ops-field">
                Immutable image ID (optional)
                <input
                  name="imageId"
                  defaultValue={account?.config.imageId ?? ""}
                  placeholder="im-…"
                  pattern="im-[A-Za-z0-9]+"
                />
                <small>
                  Leave empty for a new account. Image sync builds it in this
                  Modal account within an hour.
                </small>
              </label>
              <label className="ops-field">
                Acoustic alignment image ID (optional)
                <input
                  name="alignmentImageId"
                  defaultValue={account?.config.alignmentImageId ?? ""}
                  placeholder="im-…"
                  pattern="im-[A-Za-z0-9]+"
                />
                <small>
                  Use the pinned GPU model image built in this Modal account.
                </small>
              </label>
              <label className="ops-field">
                CPU
                <input
                  name="cpu"
                  type="number"
                  min={0.5}
                  max={4}
                  step={0.5}
                  defaultValue={account?.config.cpu ?? 4}
                  required
                />
              </label>
              <label className="ops-field">
                Memory (MiB)
                <input
                  name="memoryMiB"
                  type="number"
                  min={512}
                  max={8192}
                  defaultValue={account?.config.memoryMiB ?? 4096}
                  required
                />
              </label>
              <label className="ops-field">
                Timeout (milliseconds)
                <input
                  name="timeoutMs"
                  type="number"
                  min={60000}
                  max={7200000}
                  defaultValue={account?.config.timeoutMs ?? 7200000}
                  required
                />
              </label>
            </div>
            <p className="ops-footnote">
              Use the qualified UrduSpeech image available in this Modal
              account. Earlier credential versions remain encrypted so running
              work can still be stopped after rotation.
            </p>
          </>
        )}
        <div className="ops-actions">
          <button>{busy ? "Saving…" : "Save account"}</button>
          <button type="button" className="ops-secondary" onClick={cancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
