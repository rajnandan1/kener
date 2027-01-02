import { redirect, error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import {
  GetOidcSettings,
  HandleCallback,
  FindOrCreateOidcUser,
  GenerateOidcSession,
  OidcLoginError,
} from "$lib/server/controllers/oidcController";
import { CookieConfig } from "$lib/server/controllers/commonController";
import serverResolve from "$lib/server/resolver.js";

export const GET: RequestHandler = async ({ url, cookies }) => {
  const settings = await GetOidcSettings();
  if (!settings) {
    throw error(404, "OpenID Connect is not configured or not enabled");
  }

  // Check for error response from the provider first, before
  // checking cookies — this way expired cookies don't hide the
  // actual IdP error message.
  const errorParam = url.searchParams.get("error");
  if (errorParam) {
    const errorDesc = url.searchParams.get("error_description") || errorParam;
    console.error(`OIDC provider error: ${errorParam} - ${errorDesc}`);
    throw redirect(302, serverResolve("/account/signin?oidc_error=provider_error"));
  }

  const expectedState = cookies.get("oidc-state");
  const expectedNonce = cookies.get("oidc-nonce");
  const codeVerifier = cookies.get("oidc-code-verifier");

  const { path, secure } = CookieConfig(url.protocol);
  cookies.delete("oidc-state", { path, secure });
  cookies.delete("oidc-nonce", { path, secure });
  cookies.delete("oidc-code-verifier", { path, secure });

  if (!expectedState || !expectedNonce || !codeVerifier) {
    throw error(400, "Missing OIDC session data. Please try logging in again.");
  }

  try {
    const oidcData = await HandleCallback(settings, url, expectedState, expectedNonce, codeVerifier);

    const user = await FindOrCreateOidcUser(settings, oidcData);

    if (!user.is_active) {
      throw redirect(302, serverResolve("/account/signin?oidc_error=account_deactivated"));
    }

    if (!user.role_ids || user.role_ids.length === 0) {
      throw redirect(302, serverResolve("/account/signin?oidc_error=no_roles"));
    }

    const { token, cookieConfig } = await GenerateOidcSession(user, url.protocol);

    cookies.set(cookieConfig.name, token, {
      path: cookieConfig.path,
      maxAge: cookieConfig.maxAge,
      httpOnly: cookieConfig.httpOnly,
      secure: cookieConfig.secure,
      sameSite: cookieConfig.sameSite,
    });

    throw redirect(302, serverResolve("/manage/app/site-configurations"));
  } catch (e) {
    if (e && typeof e === "object" && "status" in e) {
      const status = (e as { status: number }).status;
      if (status >= 300 && status < 400) {
        throw e;
      }
    }

    console.error("OIDC callback error:", e);
    const code = e instanceof OidcLoginError ? e.code : "auth_failed";
    throw redirect(302, serverResolve(`/account/signin?oidc_error=${code}`));
  }
};
