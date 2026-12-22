import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchFirstJson } from "./fetchFirstJson";

describe("fetchFirstJson", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("moves to the next source when the first answers with the HTML shell", async () => {
    stubResponses({ "/api/list": "<!DOCTYPE html>", "/backup": '["card"]' });

    const result = await fetchFirstJson<string[]>(["/api/list", "/backup"]);

    expect(result).toEqual(["card"]);
  });

  it("throws when no source has JSON", async () => {
    stubResponses({ "/api/list": "<!DOCTYPE html>" });

    const request = fetchFirstJson(["/api/list"]);

    await expect(request).rejects.toThrow();
  });
});

const stubResponses = (bodies: Record<string, string>) => {
  vi.stubGlobal("fetch", async (url: string) => new Response(bodies[url]));
};
