import { afterEach, describe, expect, it, vi } from "vitest";

async function loadPageData(): Promise<string> {
  const { load } = await import("./+page.server.js");
  return JSON.stringify(await load({} as never));
}

describe("monitor editor page data", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("sends the Docker defaults and no other environment value", async () => {
    vi.stubEnv("DOCKER_HOST", "tcp://localhost:2375");
    vi.stubEnv("KENER_SECRET_KEY", "kener-851-secret-sentinel");

    const body = await loadPageData();

    expect(JSON.parse(body)).toEqual({ dockerDefaults: { connectionType: "tcp", daemon: "localhost:2375" } });
    expect(body).not.toContain("kener-851-secret-sentinel");
  });

  it("warns once per process for an unsupported DOCKER_HOST", async () => {
    vi.stubEnv("DOCKER_HOST", "ssh://me@docker.example.com");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { load } = await import("./+page.server.js");
    await load({} as never);
    await load({} as never);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    "tcp://docker-user:docker-password@docker.example.com:2375",
    "tcp://docker-user:p%40ssword@docker.example.com:2375",
    "tcp://docker-user@docker.example.com:2375",
    "tcp://:docker-password@[::1]:2375",
  ])("keeps credentials out of page data for %s", async (host) => {
    vi.stubEnv("DOCKER_HOST", host);

    const body = await loadPageData();

    expect(JSON.parse(body)).toEqual({ dockerDefaults: { connectionType: "tcp", daemon: "$DOCKER_HOST" } });
    expect(body).not.toContain("docker-user");
    expect(body).not.toContain("docker-password");
    expect(body).not.toContain("p%40ssword");
  });

  it("keeps TLS defaults usable without exposing their credentials", async () => {
    vi.stubEnv("DOCKER_HOST", "tcp://docker-user:docker-password@docker.example.com:2376");
    vi.stubEnv("DOCKER_TLS_VERIFY", "1");

    expect(JSON.parse(await loadPageData())).toEqual({
      dockerDefaults: { connectionType: "tls", daemon: "$DOCKER_HOST" },
    });
  });
});
