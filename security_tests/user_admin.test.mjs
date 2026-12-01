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

// ── createAppUser input handling ────────────────────────────────────────────
r = await call('createAppUser', tBoss, { email: 12345, displayName: 'X' });
check('U17', 'non-string email is a clean invalid-argument error', !r.ok && r.status === 'INVALID_ARGUMENT', r.status);
r = await call('createAppUser', tBoss, { email: 'ghost@ua.test', displayName: 'Ghost', roleId: 'no-such-role' });
const ghost = await auth.getUserByEmail('ghost@ua.test').catch(() => null);
check('U18', 'unknown role creates no account', !r.ok && r.status === 'INVALID_ARGUMENT' && ghost === null, r.status);

let failed = 0;
for (const x of results) {
  if (!x.pass) failed++;
  console.log(`${x.id.padEnd(4)} ${x.pass ? 'PASS' : 'FAIL'}  ${x.label}${x.pass ? '' : '   [' + x.detail + ']'}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
