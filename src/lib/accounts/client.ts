/** A request to one of the accounts routes. Never throws: no connection is status 0. */
export async function sendJson(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, string | undefined>;
    return { ok: response.ok, status: response.status, error: data.error, data };
  } catch {
    return { ok: false, status: 0, error: undefined, data: {} as Record<string, string | undefined> };
  }
}
