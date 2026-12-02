const functions = require("firebase-functions");
const admin = require("firebase-admin");
const { getAuth: getAuthModular } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

if (admin.apps.length === 0) {
  admin.initializeApp();
}

function getDb() {
  return getFirestore();
}

function getAuth() {
  return getAuthModular();
}

function generateTemporaryPassword() {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  let password = "";
  for (let i = 0; i < 16; i += 1) {
    password += chars.charAt(crypto.randomInt(chars.length));
  }
  return password;
}

function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isAdminPermissionList(permissions) {
  return (
    Array.isArray(permissions) &&
    (permissions.includes("admin") || permissions.includes("*"))
  );
}

async function callerIsAdmin(context) {
  if (!context.auth) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Authentication required."
    );
  }

  const userDoc = await getDb().collection("users").doc(context.auth.uid).get();
  const profile = userDoc.exists ? userDoc.data() : null;

  // A disabled account is never an admin, even if its ID token still carries
  // the admin claim.
  if (profile && (profile.isDisabled === true || profile.isActive === false)) {
    return false;
  }

  if (context.auth.token.admin === true) {
    return true;
  }

  return profile !== null && isAdminPermissionList(profile.permissions);
}

async function requireAdmin(context, message) {
  if (!(await callerIsAdmin(context))) {
    throw new functions.https.HttpsError("permission-denied", message);
  }
}

/**
 * Resolves a role (permission set id or name) to its permission list.
 * Returns null when the role does not exist.
 */
async function resolvePermissionsForRole(roleId) {
  if (!roleId) {
    return [];
  }

  const db = getDb();
  const permSetDoc = await db.collection("permissionSets").doc(roleId).get();
  if (permSetDoc.exists) {
    return permSetDoc.data().permissions || [];
  }

  const byName = await db
    .collection("permissionSets")
    .where("name", "==", roleId)
    .limit(1)
    .get();

  if (!byName.empty) {
    return byName.docs[0].data().permissions || [];
  }

  return null;
}

async function resolvePermissionsOrThrow(roleId) {
  const permissions = await resolvePermissionsForRole(roleId);
  if (permissions === null) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      `Unknown role "${roleId}".`
    );
  }
  return permissions;
}

exports.createAppUser = functions.https.onCall(async (data, context) => {
  await requireAdmin(context, "Only administrators can create user accounts.");

  const input = data || {};
  const email = asTrimmedString(input.email).toLowerCase();
  const displayName = asTrimmedString(input.displayName);
  const departmentId = asTrimmedString(input.departmentId) || null;
  const roleId = asTrimmedString(input.roleId) || null;
  const suppliedPassword = asTrimmedString(input.password);

  if (!email || !email.includes("@")) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "A valid email address is required."
    );
  }

  if (!displayName) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Display name is required."
    );
  }

  // Resolve the role before creating anything, so an unknown role fails
  // cleanly instead of leaving an account with no permissions.
  const permissions = await resolvePermissionsOrThrow(roleId);

  const temporaryPassword =
    suppliedPassword.length >= 8 ? suppliedPassword : generateTemporaryPassword();

  let userRecord;
  try {
    userRecord = await getAuth().createUser({
      email,
      password: temporaryPassword,
      displayName,
      emailVerified: false,
      disabled: false,
    });
  } catch (error) {
    if (error.code === "auth/email-already-exists") {
      throw new functions.https.HttpsError(
        "already-exists",
        "An account with this email already exists."
      );
    }
    console.error("createAppUser: auth.createUser failed", error);
    throw new functions.https.HttpsError(
      "internal",
      error.message || "Failed to create authentication account."
    );
  }

  const customClaims = {};
  if (isAdminPermissionList(permissions)) {
    customClaims.admin = true;
  }

  try {
    if (Object.keys(customClaims).length > 0) {
      await getAuth().setCustomUserClaims(userRecord.uid, customClaims);
    }

    await getDb()
      .collection("users")
      .doc(userRecord.uid)
      .set({
        email,
        name: displayName,
        displayName,
        department: departmentId,
        departmentId,
        roleId,
        role: roleId,
        permissions,
        isActive: true,
        isDisabled: false,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: context.auth.uid,
      });
  } catch (error) {
    console.error("createAppUser: saving profile failed", error);
    await getAuth().deleteUser(userRecord.uid).catch(() => undefined);
    throw new functions.https.HttpsError(
      "internal",
      "Failed to save user profile. Auth account was rolled back."
    );
  }

  return {
    uid: userRecord.uid,
    temporaryPassword: suppliedPassword.length >= 8 ? null : temporaryPassword,
  };
});

function requireTargetUid(data, context, selfMessage) {
  const uid = asTrimmedString((data || {}).uid);
  if (!uid) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "A user id is required."
    );
  }
  if (uid === context.auth.uid) {
    throw new functions.https.HttpsError("failed-precondition", selfMessage);
  }
  return uid;
}

/**
 * Changes a user's role. Recomputes the denormalised `permissions` array that
 * security rules read, and sets or clears the `admin` custom claim, so the
 * change takes effect instead of only relabelling the profile.
 */
exports.setUserRole = functions.https.onCall(async (data, context) => {
  await requireAdmin(context, "Only administrators can change roles.");

  const uid = requireTargetUid(
    data,
    context,
    "You cannot change your own role. Ask another administrator."
  );
  const roleId = asTrimmedString((data || {}).roleId);
  if (!roleId) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "A role is required."
    );
  }

  const permissions = await resolvePermissionsOrThrow(roleId);
  const isAdminRole = isAdminPermissionList(permissions);

  let userRecord;
  try {
    userRecord = await getAuth().getUser(uid);
  } catch (error) {
    throw new functions.https.HttpsError("not-found", "User account not found.");
  }

  const claims = { ...(userRecord.customClaims || {}) };
  const wasAdmin = claims.admin === true;
  if (isAdminRole) {
    claims.admin = true;
  } else {
    delete claims.admin;
  }

  try {
    await getAuth().setCustomUserClaims(uid, claims);
    await getDb().collection("users").doc(uid).set(
      {
        roleId,
        role: roleId,
        permissions,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: context.auth.uid,
      },
      { merge: true }
    );
    // On demotion, end existing sessions so the old admin claim cannot be
    // refreshed.
    if (wasAdmin && !isAdminRole) {
      await getAuth().revokeRefreshTokens(uid);
    }
  } catch (error) {
    console.error("setUserRole failed", error);
    throw new functions.https.HttpsError(
      "internal",
      "Failed to update the user's role."
    );
  }

  return { uid, roleId, permissions };
});

/**
 * Disables or re-enables an account in both Firebase Auth and the Firestore
 * profile, and revokes existing sessions when disabling.
 */
exports.setUserDisabled = functions.https.onCall(async (data, context) => {
  await requireAdmin(context, "Only administrators can disable accounts.");

  const uid = requireTargetUid(
    data,
    context,
    "You cannot disable your own account."
  );
  const disabled = (data || {}).disabled === true;

  try {
    await getAuth().updateUser(uid, { disabled });
    if (disabled) {
      await getAuth().revokeRefreshTokens(uid);
    }
    await getDb().collection("users").doc(uid).set(
      {
        isActive: !disabled,
        isDisabled: disabled,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: context.auth.uid,
      },
      { merge: true }
    );
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      throw new functions.https.HttpsError(
        "not-found",
        "User account not found."
      );
    }
    console.error("setUserDisabled failed", error);
    throw new functions.https.HttpsError(
      "internal",
      "Failed to update the account status."
    );
  }

  return { uid, disabled };
});

/**
 * Sets another account's sign-in password. The administrator may supply one
 * (at least 8 characters) or leave it blank to have a temporary password
 * generated and returned once. Existing sessions are revoked so the old
 * password cannot keep anyone signed in.
 */
exports.setUserPassword = functions.https.onCall(async (data, context) => {
  await requireAdmin(context, "Only administrators can change passwords.");

  const uid = requireTargetUid(
    data,
    context,
    "You cannot change your own password here. Use Forgot password on the sign-in page."
  );
  const suppliedPassword = asTrimmedString((data || {}).password);
  if (suppliedPassword && suppliedPassword.length < 8) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Password must be at least 8 characters."
    );
  }

  const newPassword =
    suppliedPassword.length >= 8
      ? suppliedPassword
      : generateTemporaryPassword();

  try {
    await getAuth().updateUser(uid, { password: newPassword });
    await getAuth().revokeRefreshTokens(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      throw new functions.https.HttpsError(
        "not-found",
        "User account not found."
      );
    }
    console.error("setUserPassword failed", error);
    throw new functions.https.HttpsError(
      "internal",
      "Failed to update the password."
    );
  }

  return {
    uid,
    temporaryPassword: suppliedPassword.length >= 8 ? null : newPassword,
  };
});

/**
 * The role a profile points at. `roleId` wins over the older `role` field,
 * which wins over the oldest, `permissionSetId` (the same order the admin
 * portal reads them in).
 */
function effectiveRoleOf(profile) {
  for (const field of ROLE_FIELDS) {
    const value = asTrimmedString(profile[field]);
    if (value) return value;
  }
  return null;
}

const ROLE_FIELDS = ["roleId", "role", "permissionSetId"];

/**
 * Applies a role's current permissions to every user who holds it.
 *
 * Security rules read the denormalised `permissions` array on each profile,
 * which is copied from the role when the role is assigned. Editing the role
 * afterwards does not reach those copies; this does. For each holder it
 * rewrites `permissions`, sets or clears the `admin` claim, and ends the
 * sessions of anyone who loses administrator access.
 */
exports.syncRoleHolders = functions
  .runWith({ timeoutSeconds: 300 })
  .https.onCall(async (data, context) => {
    await requireAdmin(
      context,
      "Only administrators can apply role changes."
    );

    const roleId = asTrimmedString((data || {}).roleId);
    if (!roleId) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "A role is required."
      );
    }

    const db = getDb();
    const roleDoc = await db.collection("permissionSets").doc(roleId).get();
    if (!roleDoc.exists) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        `Unknown role "${roleId}".`
      );
    }

    const role = roleDoc.data();
    const permissions = Array.isArray(role.permissions)
      ? role.permissions.filter((entry) => typeof entry === "string")
      : [];
    const isAdminRole = isAdminPermissionList(permissions);

    // Profiles point at the role by document id; older ones by its name.
    const roleName = asTrimmedString(role.name);
    const references =
      roleName && roleName !== roleId ? [roleId, roleName] : [roleId];

    const holders = new Map();
    for (const field of ROLE_FIELDS) {
      const snapshot = await db
        .collection("users")
        .where(field, "in", references)
        .get();
      snapshot.forEach((doc) => {
        if (references.includes(effectiveRoleOf(doc.data()))) {
          holders.set(doc.id, doc.ref);
        }
      });
    }

    // Lockout guard, as in setUserRole: an administrator cannot strip their
    // own access by editing the role they hold.
    if (holders.has(context.auth.uid) && !isAdminRole) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "This would remove your own administrator access. " +
          "Ask another administrator to apply this change."
      );
    }

    const applyTo = async (uid, ref) => {
      let claims = null;
      let wasAdmin = false;
      try {
        const record = await getAuth().getUser(uid);
        claims = { ...(record.customClaims || {}) };
        wasAdmin = claims.admin === true;
      } catch (error) {
        // A profile with no sign-in account still gets its permissions fixed.
        if (error.code !== "auth/user-not-found") throw error;
      }

      if (claims !== null) {
        if (isAdminRole) {
          claims.admin = true;
        } else {
          delete claims.admin;
        }
        await getAuth().setCustomUserClaims(uid, claims);
      }

      await ref.set(
        {
          permissions,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: context.auth.uid,
        },
        { merge: true }
      );

      if (claims !== null && wasAdmin && !isAdminRole) {
        await getAuth().revokeRefreshTokens(uid);
      }
    };

    const entries = [...holders];
    let updated = 0;
    let failed = 0;
    for (let start = 0; start < entries.length; start += 10) {
      const results = await Promise.allSettled(
        entries.slice(start, start + 10).map(([uid, ref]) => applyTo(uid, ref))
      );
      for (const result of results) {
        if (result.status === "fulfilled") {
          updated += 1;
        } else {
          failed += 1;
          console.error("syncRoleHolders: one user failed", result.reason);
        }
      }
    }

    if (failed > 0) {
      throw new functions.https.HttpsError(
        "internal",
        `Applied the role to ${updated} of ${entries.length} users. Try again.`
      );
    }

    return { roleId, updated };
  });
