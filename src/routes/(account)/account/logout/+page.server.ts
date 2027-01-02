import { redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import serverResolve from "$lib/server/resolver.js";
import { CookieConfig } from "$lib/server/controllers/commonController";
import { GetLoggedInSession } from "$lib/server/controllers/userController";
import db from "$lib/server/db/db.js";

export const load: PageServerLoad = async () => {
  throw redirect(302, serverResolve("/account/signin"));
};

export const actions: Actions = {
  default: async ({ cookies, request, url }) => {
    // "Log out everywhere" ends every session of the signed-in user. "Log out" ends only this browser's.
    // A body that cannot be read is a plain "Log out"
    if ((await request.formData().catch(() => null))?.has("everywhere")) {
      const user = await GetLoggedInSession(cookies);
      if (user) await db.endUserSessions(user.id);
    }
    // The browser keeps the cookie unless Secure and the path match the ones sign-in set
    const { name, ...options } = CookieConfig(url.protocol);
    cookies.delete(name, options);
    throw redirect(302, serverResolve("/account/signin"));
  },
};
