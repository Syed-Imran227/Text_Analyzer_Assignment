import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxyToBackend } from "@/lib/proxy";

describe("proxyToBackend", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 503 when BACKEND_URL is unset outside development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BACKEND_URL", "");

    const req = new NextRequest("http://localhost:3000/health");
    const res = await proxyToBackend(req);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      detail: "BACKEND_URL is not configured.",
    });
  });

  it("falls back to 127.0.0.1:8000 in development and preserves query params and multiple Set-Cookie headers", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("BACKEND_URL", "");

    const upstreamHeaders = new Headers({
      "content-type": "application/json",
      "content-encoding": "gzip",
      "content-length": "999",
    });
    upstreamHeaders.append(
      "set-cookie",
      "access_token=jwt123; Path=/; HttpOnly; SameSite=Lax"
    );
    upstreamHeaders.append("set-cookie", "session_flag=1; Path=/; SameSite=Lax");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: upstreamHeaders,
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const req = new NextRequest(
      "http://localhost:3000/submissions?limit=10&offset=20",
      {
        method: "GET",
        headers: {
          host: "localhost:3000",
          cookie: "access_token=jwt123",
          authorization: "Bearer jwt123",
          "accept-encoding": "gzip, deflate",
        },
      }
    );

    const res = await proxyToBackend(req);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(
      "http://127.0.0.1:8000/submissions?limit=10&offset=20"
    );
    expect(calledInit.method).toBe("GET");
    expect(calledInit.redirect).toBe("manual");
    expect(calledInit.body).toBeUndefined();

    const forwardedHeaders = calledInit.headers as Headers;
    expect(forwardedHeaders.get("host")).toBeNull();
    expect(forwardedHeaders.get("accept-encoding")).toBeNull();
    expect(forwardedHeaders.get("cookie")).toBe("access_token=jwt123");
    expect(forwardedHeaders.get("authorization")).toBe("Bearer jwt123");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([
      "access_token=jwt123; Path=/; HttpOnly; SameSite=Lax",
      "session_flag=1; Path=/; SameSite=Lax",
    ]);
    expect(await res.json()).toEqual({ items: [], total: 0 });
  });

  it("forwards POST JSON body and status codes using runtime BACKEND_URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BACKEND_URL", "https://text-analyzer-api.onrender.com/");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "sub-1" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const payload = JSON.stringify({ texts: ["hello"] });
    const req = new NextRequest("http://localhost:3000/submissions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(payload.length),
      },
      body: payload,
    });

    const res = await proxyToBackend(req);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe("https://text-analyzer-api.onrender.com/submissions");
    expect(calledInit.method).toBe("POST");
    expect((calledInit.headers as Headers).get("content-length")).toBeNull();
    expect(new TextDecoder().decode(calledInit.body as ArrayBuffer)).toBe(
      payload
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "sub-1" });
  });

  it("returns 502 when upstream fetch fails", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BACKEND_URL", "https://text-analyzer-api.onrender.com");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    );

    const req = new NextRequest("http://localhost:3000/auth/me");
    const res = await proxyToBackend(req);

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      detail:
        "Backend service is starting up or unreachable. Please retry in a few seconds.",
    });
  });
});
