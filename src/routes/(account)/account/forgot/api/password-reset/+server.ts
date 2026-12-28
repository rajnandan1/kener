import {
  CanUseAccountLinks,
  GetUserPasswordHashById,
  HashPassword,
  PasswordTag,
  ValidatePassword,
  VerifyToken,
} from "$lib/server/controllers/controller.js";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import db from "$lib/server/db/db.js";

const LINK_STOPPED = "This password reset link no longer works. Please request a new one.";

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json();
  const { receivedToken, newPassword } = body;

  if (!receivedToken) {
    return json({ error: "Token is required" }, { status: 400 });
  }
  let data = await VerifyToken(receivedToken);
  if (!data || data.type !== "password_reset") {
    return json({ error: "Invalid or expired token" }, { status: 400 });
  }
  let email = data.email;
  if (!email) {
    return json({ error: "Invalid token data" }, { status: 400 });
  }
  let generatedAt = data.generatedAt;
  if (!generatedAt) {
    return json({ error: "Invalid token data" }, { status: 400 });
  }
  let currentTime = Date.now();
  // Check if token is expired (1 hour = 3600000 milliseconds)
  if (currentTime - generatedAt > 3600000) {
    return json({ error: "Token has expired" }, { status: 400 });
  }

  let userDB = await db.getUserByEmail(email);
  if (!!!userDB) {
    let errorMessage = "User does not exist";
    return json({ error: errorMessage }, { status: 401 });
  }
  // The tag matches only while the account still has the password it had when the link was sent.
  // The version matches only until the next deactivation, activation or Log out everywhere.
  const stored = await GetUserPasswordHashById(userDB.id);
  const oldPasswordHash = stored?.password_hash;
  if (
    !oldPasswordHash ||
    !CanUseAccountLinks(userDB) ||
    data.passwordTag !== PasswordTag(oldPasswordHash) ||
    // A token without a version counts as 0, as a session token does
    (data.sessionVersion ?? 0) !== stored.session_version
  ) {
    return json({ error: LINK_STOPPED }, { status: 400 });
  }
  // Validate password strength
  if (!ValidatePassword(newPassword)) {
    return json(
      {
        error: "Password must contain at least 8 characters, one uppercase letter, one lowercase letter and one number",
      },
      { status: 400 },
    );
  }
  let password_hash = await HashPassword(newPassword);
  let changed: number;
  try {
    changed = await db.replaceUserPassword({
      id: userDB.id,
      old_password_hash: oldPasswordHash,
      password_hash: password_hash,
    });
  } catch (error) {
    console.error(error);
    return json({ error: "The password could not be saved. Please try again." }, { status: 500 });
  }
  if (!changed) {
    return json({ error: LINK_STOPPED }, { status: 400 });
  }
  //also update updateIsVerified
  await db.updateIsVerified(userDB.id, 1);
  return json({ success: true });
};
