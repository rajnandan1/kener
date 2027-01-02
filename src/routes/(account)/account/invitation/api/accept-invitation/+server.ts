import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import db from "$lib/server/db/db.js";
import { HashPassword, ValidatePassword, VerifyToken } from "$lib/server/controllers/commonController.js";
import { CanUseAccountLinks, GetUserPasswordHashById } from "$lib/server/controllers/userController.js";

const ALREADY_ACCEPTED = "This invitation has already been accepted";

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json();
  const { receivedToken, newPassword } = body;

  if (!receivedToken) {
    return json({ error: "Token is required" }, { status: 400 });
  }

  if (!newPassword) {
    return json({ error: "Password is required" }, { status: 400 });
  }

  // Verify token
  const tokenData = await VerifyToken(receivedToken);
  if (!tokenData || tokenData.type !== "invitation") {
    return json({ error: "Invalid or expired invitation link" }, { status: 400 });
  }

  const email = tokenData.email;
  if (!email) {
    return json({ error: "Invalid token data" }, { status: 400 });
  }

  // Check token expiry
  const validTill = tokenData.validTill;
  if (!validTill || Date.now() > validTill) {
    return json({ error: "This invitation link has expired" }, { status: 400 });
  }

  // Check user exists with empty password
  const user = await db.getUserByEmail(email);
  if (!user) {
    return json({ error: "User does not exist" }, { status: 401 });
  }

  if (!CanUseAccountLinks(user)) {
    return json({ error: "This invitation is no longer valid. Please contact an administrator." }, { status: 400 });
  }

  const passwordData = await GetUserPasswordHashById(user.id);
  if (passwordData && passwordData.password_hash !== "") {
    return json({ error: ALREADY_ACCEPTED }, { status: 400 });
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

  // Hash and set password
  const passwordHash = await HashPassword(newPassword);
  const accepted = await db.replaceUserPassword({
    id: user.id,
    old_password_hash: "",
    password_hash: passwordHash,
  });
  if (!accepted) {
    return json({ error: ALREADY_ACCEPTED }, { status: 400 });
  }

  // The invitation arrived, so the email address is verified
  await db.updateIsVerified(user.id, 1);

  return json({ success: true });
};
