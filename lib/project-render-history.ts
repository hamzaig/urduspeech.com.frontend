import { api, ApiError } from "./api";
import type { Render } from "./contracts";

export async function loadAvailableRender(id: string, options?: RequestInit) {
  try {
    return await api<Render>("/v1/renders/" + id, options);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 410 &&
      error.code === "MEDIA_EXPIRED"
    ) {
      return null;
    }
    throw error;
  }
}

export async function latestAvailableRender(
  history: ReadonlyArray<{ id: string }>,
) {
  for (const { id } of history) {
    const render = await loadAvailableRender(id);
    if (render) return { render, expired: false };
  }
  return { render: null, expired: history.length > 0 };
}
