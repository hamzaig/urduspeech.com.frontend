"use client";

import { useRef, useState, type FormEvent } from "react";
import { api, mutation } from "@/lib/api";
import type { AdminSettings } from "@/lib/contracts";
import { Saved } from "@/components/common";
import {
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  RecentSignIn,
  usePanelRead,
} from "./panel-shared";

type Setting = AdminSettings["settings"][number];

async function readSettings(_cursor: string | null, signal: AbortSignal) {
  const { settings } = await api<AdminSettings>("/v1/admin/settings", {
    signal,
  });
  return settings.map((setting) =>
    setting.secret ? { ...setting, value: null } : setting,
  );
}

export function ServiceSettings({ fresh }: { fresh: boolean }) {
  const { page, pending, error, load } = usePanelRead(readSettings);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const query = filter.trim().toLowerCase();
  const rows = (page ?? [])
    .filter((setting) =>
      (setting.label + " " + setting.key).toLowerCase().includes(query),
    )
    .sort((a, b) => Number(a.configured) - Number(b.configured));

  return (
    <Panel
      id="private-settings"
      title="Configuration values"
      description="Saved values are encrypted. Replace a secret by entering a new value. Changes apply after the API and workers restart."
      actions={
        <button
          type="button"
          className="ops-secondary"
          onClick={() => void load()}
        >
          Refresh settings
        </button>
      }
    >
      <label className="ops-field ops-search-field">
        Find a setting
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search by label or key"
        />
      </label>
      {!fresh && (
        <RecentSignIn section="settings">
          Saving configuration requires a recent sign-in.
        </RecentSignIn>
      )}
      {notice && <Saved>{notice}</Saved>}
      <PanelError message={error} section="settings" />
      <p className="ops-status" role="status">
        {pending
          ? "Loading service settings…"
          : page &&
            (rows.length
              ? `${rows.length} ${rows.length === 1 ? "setting" : "settings"} shown.`
              : query
                ? "No settings match your search."
                : "No service settings are available.")}
      </p>
      {rows.length > 0 && (
        <div className="ops-rows">
          {rows.map((setting) => (
            <details key={setting.key} className="ops-disclosure">
              <summary>
                <span className="ops-identity">
                  <strong>{setting.label}</strong>
                  <small className="ops-code">{setting.key}</small>
                </span>
                <span
                  className={
                    setting.configured ? "ops-badge ops-accent" : "ops-badge"
                  }
                >
                  {setting.configured
                    ? `Saved · version ${setting.version}`
                    : "Not saved"}
                </span>
              </summary>
              <div className="ops-detail">
                {setting.updatedAt && (
                  <p className="ops-status">
                    Last updated <PanelTime value={setting.updatedAt} />
                  </p>
                )}
                <SettingEditor
                  key={setting.version}
                  setting={setting}
                  fresh={fresh}
                  saved={async () => {
                    setNotice(
                      `${setting.label} saved. Restart the API and workers to apply the change.`,
                    );
                    await load();
                  }}
                />
              </div>
            </details>
          ))}
        </div>
      )}
      <p className="ops-footnote">
        Database access, owner identity and encryption master keys are
        configured on the server.
      </p>
    </Panel>
  );
}

function SettingEditor({
  setting,
  fresh,
  saved,
}: {
  setting: Setting;
  fresh: boolean;
  saved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef<string | null>(null);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fresh || busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      key.current ??= crypto.randomUUID();
      await api(
        "/v1/admin/settings/" + encodeURIComponent(setting.key),
        mutation(
          "POST",
          {
            value: String(new FormData(form).get("value")),
            expectedVersion: setting.version,
          },
          key.current,
        ),
      );
      form.reset();
      if (form.contains(document.activeElement))
        form.closest("details")?.querySelector("summary")?.focus();
      await saved();
    } catch (e) {
      setError(panelFailure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={save}
      onChange={() => {
        key.current = null;
      }}
    >
      <label className="ops-field">
        {setting.secret ? "New secret value" : "Value"}
        <input
          name="value"
          type={setting.secret ? "password" : "text"}
          defaultValue={setting.secret ? "" : (setting.value ?? "")}
          autoComplete={setting.secret ? "new-password" : "off"}
          required
          maxLength={65536}
          spellCheck={false}
          disabled={!fresh || busy}
        />
      </label>
      <PanelError message={error} section="settings" />
      <button disabled={!fresh || busy}>
        {busy ? "Saving…" : setting.secret ? "Replace secret" : "Save setting"}
      </button>
    </form>
  );
}
