import { afterEach, describe, expect, it, vi } from "vitest";

const {
  VerifyCaptchaToken,
  GetSiteDataByKey,
  SubscriberLogin,
  VerifySubscriberToken,
  UpdateSubscriberPreferences,
  SetSubscriberMonitorPreferences,
} = vi.hoisted(() => ({
  VerifyCaptchaToken: vi.fn(),
  GetSiteDataByKey: vi.fn(),
  SubscriberLogin: vi.fn(),
  VerifySubscriberToken: vi.fn(),
  UpdateSubscriberPreferences: vi.fn(),
  SetSubscriberMonitorPreferences: vi.fn(),
}));

vi.mock("$lib/server/controllers/captchaController", () => ({ VerifyCaptchaToken }));
vi.mock("$lib/server/controllers/siteDataController", () => ({ GetSiteDataByKey }));
vi.mock("$lib/server/controllers/userSubscriptionsController", () => ({
  SubscriberLogin,
  VerifySubscriberOTP: vi.fn(),
  VerifySubscriberToken,
  UpdateSubscriberPreferences,
  SetSubscriberMonitorPreferences,
}));

import post from "./post";

const enabledConfig = { enable: true, methods: { emails: { incidents: true, maintenances: false } } };

describe("POST /dashboard-apis/subscription — monitor preferences", () => {
  afterEach(() => vi.resetAllMocks());

  it("uses the verified subscriber method when saving the selection", async () => {
    GetSiteDataByKey.mockResolvedValue(enabledConfig);
    UpdateSubscriberPreferences.mockResolvedValue({ success: true });
    VerifySubscriberToken.mockResolvedValue({ success: true, method: { id: 2 } });
    SetSubscriberMonitorPreferences.mockResolvedValue({ success: true });
    const response = await post({
      body: { action: "updatePreferences", token: "subscriber-token", monitors: ["web"] },
    } as Parameters<typeof post>[0]);
    expect(response.status).toBe(200);
    expect(SetSubscriberMonitorPreferences).toHaveBeenCalledWith(2, ["web"]);
  });

  describe("POST /dashboard-apis/subscription — login action", () => {
    afterEach(() => {
      VerifyCaptchaToken.mockReset();
      GetSiteDataByKey.mockReset();
      SubscriberLogin.mockReset();
    });
    it("does not save a selection when verification fails", async () => {
      GetSiteDataByKey.mockResolvedValue(enabledConfig);
      UpdateSubscriberPreferences.mockResolvedValue({ success: false, error: "Invalid token" });
      await expect(
        post({ body: { action: "updatePreferences", token: "invalid", monitors: ["web"] } } as Parameters<
          typeof post
        >[0]),
      ).rejects.toMatchObject({ status: 400 });
      expect(SetSubscriberMonitorPreferences).not.toHaveBeenCalled();
    });
  });

  it("rejects and never calls SubscriberLogin when captcha verification fails", async () => {
    GetSiteDataByKey.mockResolvedValue(enabledConfig);
    VerifyCaptchaToken.mockResolvedValue({ success: false });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(
      post({ body: { action: "login", email: "a@b.com", captchaToken: "bad" } } as any),
    ).rejects.toMatchObject({ status: 400 });
    expect(SubscriberLogin).not.toHaveBeenCalled();
  });

  it("proceeds to SubscriberLogin when captcha verification passes", async () => {
    GetSiteDataByKey.mockResolvedValue(enabledConfig);
    VerifyCaptchaToken.mockResolvedValue({ success: true });
    SubscriberLogin.mockResolvedValue({ success: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const response = await post({ body: { action: "login", email: "a@b.com", captchaToken: "good" } } as any);

    expect(response.status).toBe(200);
    expect(VerifyCaptchaToken).toHaveBeenCalledWith("good");
    expect(SubscriberLogin).toHaveBeenCalledWith("a@b.com");
  });

  it("proceeds when no captchaToken is sent and no provider is configured (verify no-ops to success)", async () => {
    GetSiteDataByKey.mockResolvedValue(enabledConfig);
    VerifyCaptchaToken.mockResolvedValue({ success: true });
    SubscriberLogin.mockResolvedValue({ success: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const response = await post({ body: { action: "login", email: "a@b.com" } } as any);

    expect(response.status).toBe(200);
    expect(VerifyCaptchaToken).toHaveBeenCalledWith(undefined);
  });

  it("passes an explicit JSON null captchaToken through unchanged (not coerced to undefined)", async () => {
    GetSiteDataByKey.mockResolvedValue(enabledConfig);
    VerifyCaptchaToken.mockResolvedValue({ success: true });
    SubscriberLogin.mockResolvedValue({ success: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const response = await post({ body: { action: "login", email: "a@b.com", captchaToken: null } } as any);

    expect(response.status).toBe(200);
    expect(VerifyCaptchaToken).toHaveBeenCalledWith(null);
  });
});
