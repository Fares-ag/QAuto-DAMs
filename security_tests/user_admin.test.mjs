// Exercises the setUserRole / setUserDisabled callables (and createAppUser
// input handling) end to end against the emulators. Run with `npm test`.
import { initializeApp as adminInit } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminDb } from 'firebase-admin/firestore';

const PROJECT = 'demo-qa';
adminInit({ projectId: PROJECT });
const auth = adminAuth();
const db = adminDb();
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const fnUrl = (name) => `http://127.0.0.1:5001/${PROJECT}/us-central1/${name}`;

const ADMIN_PERMS = ['admin', 'manage_items', 'manage_departments', 'manage_staff', 'view_reports', '*'];
const OPERATOR_PERMS = ['view_items', 'manage_items'];

async function signIn(email, password) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const j = await r.json();
  return j.idToken ?? null;
}
async function call(name, token, data) {
  const r = await fetch(fnUrl(name), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ data }),
  });
  const j = await r.json().catch(() => ({}));
  return j.error ? { ok: false, status: j.error.status, message: j.error.message } : { ok: true, result: j.result };
}
const mk = async (uid, docData, claims) => {
  await auth.createUser({ uid, email: `${uid}@ua.test`, password: 'Passw0rd!' });
  if (claims) await auth.setCustomUserClaims(uid, claims);
  if (docData) await db.doc(`users/${uid}`).set(docData);
  return signIn(`${uid}@ua.test`, 'Passw0rd!');
};

const results = [];
const check = (id, label, pass, detail = '') => results.push({ id, label, pass, detail });

await db.doc('permissionSets/adminset').set({ name: 'Admin', permissions: ADMIN_PERMS });
await db.doc('permissionSets/opset').set({ name: 'Operator', permissions: OPERATOR_PERMS });

const tBoss = await mk('uaBoss', { permissions: ADMIN_PERMS, roleId: 'adminset', isActive: true, isDisabled: false }, { admin: true });
const tOp = await mk('uaOp', { permissions: OPERATOR_PERMS, roleId: 'opset', isActive: true, isDisabled: false });
await mk('uaAdmin2', { permissions: ADMIN_PERMS, roleId: 'adminset', isActive: true, isDisabled: false }, { admin: true });
const tPassOp = await mk('uaPassOp', { permissions: OPERATOR_PERMS, roleId: 'opset', isActive: true, isDisabled: false });

// ── setUserRole ─────────────────────────────────────────────────────────────
let r = await call('setUserRole', null, { uid: 'uaAdmin2', roleId: 'opset' });
check('U1', 'unauthenticated caller is refused', !r.ok && r.status === 'UNAUTHENTICATED', r.status);

r = await call('setUserRole', tOp, { uid: 'uaAdmin2', roleId: 'opset' });
check('U2', 'operator cannot change roles', !r.ok && r.status === 'PERMISSION_DENIED', r.status);

r = await call('setUserRole', tOp, { uid: 'uaOp', roleId: 'adminset' });
check('U3', 'operator cannot promote themselves', !r.ok, r.status);

r = await call('setUserRole', tBoss, { uid: 'uaBoss', roleId: 'opset' });
check('U4', 'admin cannot change their own role (lockout guard)', !r.ok && r.status === 'FAILED_PRECONDITION', r.status);

r = await call('setUserRole', tBoss, { uid: 'uaAdmin2', roleId: 'no-such-role' });
check('U5', 'unknown role is rejected', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);

r = await call('setUserRole', tBoss, { uid: 'uaAdmin2', roleId: 'opset' });
check('U6', 'admin demotes another admin', r.ok, JSON.stringify(r));
let doc = (await db.doc('users/uaAdmin2').get()).data();
let claims = (await auth.getUser('uaAdmin2')).customClaims || {};
check('U7', 'demotion rewrites the permissions array', JSON.stringify(doc.permissions) === JSON.stringify(OPERATOR_PERMS) && doc.roleId === 'opset', JSON.stringify(doc.permissions));
check('U8', 'demotion clears the admin claim', claims.admin !== true, JSON.stringify(claims));

const tDemoted = await signIn('uaAdmin2@ua.test', 'Passw0rd!');
r = await call('createAppUser', tDemoted, { email: 'sneaky@ua.test', displayName: 'Sneaky', roleId: 'adminset' });
check('U9', 'demoted admin can no longer create users', !r.ok && r.status === 'PERMISSION_DENIED', r.status);

r = await call('setUserRole', tBoss, { uid: 'uaOp', roleId: 'adminset' });
doc = (await db.doc('users/uaOp').get()).data();
claims = (await auth.getUser('uaOp')).customClaims || {};
check('U10', 'promotion grants permissions and the admin claim', r.ok && doc.permissions.includes('admin') && claims.admin === true, JSON.stringify(claims));

// ── setUserDisabled ─────────────────────────────────────────────────────────
r = await call('setUserDisabled', tDemoted, { uid: 'uaOp', disabled: true });
check('U11', 'non-admin cannot disable accounts', !r.ok && r.status === 'PERMISSION_DENIED', r.status);

r = await call('setUserDisabled', tBoss, { uid: 'uaBoss', disabled: true });
check('U12', 'admin cannot disable their own account', !r.ok && r.status === 'FAILED_PRECONDITION', r.status);

r = await call('setUserDisabled', tBoss, { uid: 'uaAdmin2', disabled: true });
doc = (await db.doc('users/uaAdmin2').get()).data();
let rec = await auth.getUser('uaAdmin2');
check('U13', 'disable sets the Auth account and the profile', r.ok && rec.disabled === true && doc.isDisabled === true && doc.isActive === false, `auth.disabled=${rec.disabled}`);
const tAfterDisable = await signIn('uaAdmin2@ua.test', 'Passw0rd!');
check('U14', 'disabled account can no longer sign in', tAfterDisable === null);

r = await call('setUserDisabled', tBoss, { uid: 'uaAdmin2', disabled: false });
rec = await auth.getUser('uaAdmin2');
doc = (await db.doc('users/uaAdmin2').get()).data();
check('U15', 're-enable restores the account', r.ok && rec.disabled === false && doc.isActive === true && doc.isDisabled === false);

r = await call('setUserDisabled', tBoss, { uid: 'does-not-exist', disabled: true });
check('U16', 'unknown user gives a clear not-found error', !r.ok && r.status === 'NOT_FOUND', r.status);

// ── setUserPassword ─────────────────────────────────────────────────────────
r = await call('setUserPassword', null, { uid: 'uaPassOp', password: 'NewPassw0rd!' });
check('P1', 'unauthenticated caller cannot set a password', !r.ok && r.status === 'UNAUTHENTICATED', r.status);

r = await call('setUserPassword', tPassOp, { uid: 'uaPassOp', password: 'NewPassw0rd!' });
check('P2', 'operator cannot set passwords', !r.ok && r.status === 'PERMISSION_DENIED', r.status);

r = await call('setUserPassword', tBoss, { uid: 'uaBoss', password: 'NewPassw0rd!' });
check('P3', 'admin cannot change their own password this way', !r.ok && r.status === 'FAILED_PRECONDITION', r.status);

r = await call('setUserPassword', tBoss, { uid: 'uaPassOp', password: 'short' });
check('P4', 'a short password is rejected', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);

r = await call('setUserPassword', tBoss, { uid: 'uaPassOp', password: 'NewPassw0rd!' });
check('P5', 'admin sets another account\'s password', r.ok && r.result.temporaryPassword == null, JSON.stringify(r));
check('P6', 'the old password no longer signs in', (await signIn('uaPassOp@ua.test', 'Passw0rd!')) === null);
check('P7', 'the new password signs in', (await signIn('uaPassOp@ua.test', 'NewPassw0rd!')) !== null);

r = await call('setUserPassword', tBoss, { uid: 'uaPassOp' });
check('P8', 'a generated password is 16 characters', r.ok && typeof r.result.temporaryPassword === 'string' && r.result.temporaryPassword.length === 16, JSON.stringify(r));
check('P9', 'the generated password signs in', (await signIn('uaPassOp@ua.test', r.result.temporaryPassword)) !== null);

r = await call('setUserPassword', tBoss, { uid: 'does-not-exist', password: 'NewPassw0rd!' });
check('P10', 'unknown user gives a clear not-found error', !r.ok && r.status === 'NOT_FOUND', r.status);

// ── createAppUser input handling ────────────────────────────────────────────
r = await call('createAppUser', tBoss, { email: 12345, displayName: 'X' });
check('U17', 'non-string email is a clean invalid-argument error', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);
r = await call('createAppUser', tBoss, { email: 'ghost@ua.test', displayName: 'Ghost', roleId: 'no-such-role' });
const ghost = await auth.getUserByEmail('ghost@ua.test').catch(() => null);
check('U18', 'unknown role creates no account', !r.ok && r.status === 'INVALID_ARGUMENT' && ghost === null, r.status);

// ── syncRoleHolders ─────────────────────────────────────────────────────────
// Editing a role must reach the users who already hold it: the rules read
// the permissions array copied onto each profile.
const perms = async (uid) => (await db.doc(`users/${uid}`).get()).data().permissions;
const adminClaim = async (uid) => ((await auth.getUser(uid)).customClaims || {}).admin === true;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await db.doc('permissionSets/syncset').set({ name: 'Sync Role', permissions: ['view_items'] });
const tSync1 = await mk('uaSync1', { permissions: ['view_items'], roleId: 'syncset', isActive: true, isDisabled: false });
// An older profile: points at the role by name, in `role`.
await mk('uaSync2', { permissions: ['stale'], role: 'Sync Role', isActive: true, isDisabled: false });
// `roleId` wins over `role`, so this one holds Operator, not Sync Role.
await mk('uaSync3', { permissions: OPERATOR_PERMS, roleId: 'opset', role: 'syncset', isActive: true, isDisabled: false });
// A profile with no sign-in account behind it.
await db.doc('users/uaSyncNoAuth').set({ permissions: [], roleId: 'syncset' });
// The oldest shape: the role is named only in `permissionSetId`.
await mk('uaSync4', { permissions: ['stale'], permissionSetId: 'syncset', isActive: true, isDisabled: false });

r = await call('syncRoleHolders', null, { roleId: 'syncset' });
check('Y1', 'unauthenticated caller cannot apply a role', !r.ok && r.status === 'UNAUTHENTICATED', r.status);
r = await call('syncRoleHolders', tSync1, { roleId: 'syncset' });
check('Y2', 'non-admin cannot apply a role', !r.ok && r.status === 'PERMISSION_DENIED', r.status);
r = await call('syncRoleHolders', tBoss, {});
check('Y3', 'a role is required', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);
r = await call('syncRoleHolders', tBoss, { roleId: 'no-such-role' });
check('Y4', 'unknown role is rejected', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);

const widened = ['view_items', 'manage_items', 'view_reports'];
await db.doc('permissionSets/syncset').update({ permissions: widened });
r = await call('syncRoleHolders', tBoss, { roleId: 'syncset' });
check('Y5', 'applies to every holder, by id or by name', r.ok && r.result.updated === 4, JSON.stringify(r));
check('Y5b', 'a holder named only in permissionSetId is included', same(await perms('uaSync4'), widened), JSON.stringify(await perms('uaSync4')));
check('Y6', 'holders get the role\'s current permissions',
  same(await perms('uaSync1'), widened) && same(await perms('uaSync2'), widened) && same(await perms('uaSyncNoAuth'), widened),
  JSON.stringify([await perms('uaSync1'), await perms('uaSync2'), await perms('uaSyncNoAuth')]));
check('Y7', 'users holding another role are left alone', same(await perms('uaSync3'), OPERATOR_PERMS), JSON.stringify(await perms('uaSync3')));

await db.doc('permissionSets/syncset').update({ permissions: ['admin', '*'] });
r = await call('syncRoleHolders', tBoss, { roleId: 'syncset' });
check('Y8', 'a role that becomes admin grants the admin claim', r.ok && await adminClaim('uaSync1') && await adminClaim('uaSync2'), JSON.stringify(r));

await db.doc('permissionSets/syncset').update({ permissions: ['view_items'] });
r = await call('syncRoleHolders', tBoss, { roleId: 'syncset' });
check('Y9', 'a role that stops being admin clears the claim and permissions',
  r.ok && !(await adminClaim('uaSync1')) && same(await perms('uaSync1'), ['view_items']), JSON.stringify(r));
const tSyncDemoted = await signIn('uaSync1@ua.test', 'Passw0rd!');
r = await call('createAppUser', tSyncDemoted, { email: 'sneaky2@ua.test', displayName: 'Sneaky', roleId: 'adminset' });
check('Y10', 'a holder demoted through the role can no longer act as admin', !r.ok && r.status === 'PERMISSION_DENIED', r.status);

// The caller holds Admin: stripping admin from it must be refused outright.
await db.doc('permissionSets/adminset').update({ permissions: OPERATOR_PERMS });
r = await call('syncRoleHolders', tBoss, { roleId: 'adminset' });
check('Y11', 'an admin cannot lock themselves out through their own role', !r.ok && r.status === 'FAILED_PRECONDITION', r.status);
check('Y12', 'a refused apply changes nobody', same(await perms('uaBoss'), ADMIN_PERMS) && await adminClaim('uaBoss'), JSON.stringify(await perms('uaBoss')));
await db.doc('permissionSets/adminset').update({ permissions: ADMIN_PERMS });

let failed = 0;
for (const x of results) {
  if (!x.pass) failed++;
  console.log(`${x.id.padEnd(4)} ${x.pass ? 'PASS' : 'FAIL'}  ${x.label}${x.pass ? '' : '   [' + x.detail + ']'}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
