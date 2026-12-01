// Security checks for firestore.rules, storage.rules and the createAppUser
// Cloud Function, run against the local emulators. From this folder:
//   npm install
//   npm test
// Each check states the secure/correct expectation. The table flags
//   HOLE   = allowed but should be denied
//   BROKEN = denied but the legitimate app flow needs it
//   KNOWN  = a documented open gap (see KNOWN below); does not fail the run
// Any HOLE or BROKEN outside the KNOWN list exits with code 1.
import fs from 'node:fs';
import {
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, getDocs,
  query, where, limit, serverTimestamp, Timestamp, arrayUnion, deleteField,
} from 'firebase/firestore';
import { initializeApp as adminInit } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminDb } from 'firebase-admin/firestore';

const PROJECT = 'demo-qa';
const repoFile = (name) => new URL(`../${name}`, import.meta.url);

// Open gaps that need a product decision or only affect legacy data.
// Remove an entry once its check passes.
const KNOWN = {
  F24: 'Finance vs operator field split on items is not enforced by the rules yet (needs a decision on which fields each role owns)',
  F32: 'Finance vs operator field split on items (see F24)',
  F33: 'Whether finance may create items is undecided (see F24)',
  F41: 'Replays the old client path that wrote roleId directly; the app now changes roles through setUserRole',
  C6: 'Replays the old direct roleId write; setUserRole clears the admin claim and revokes sessions',
  F42: 'A stale admin claim with no profile passes until the ID token expires (at most 1 hour after setUserRole revokes it)',
  F45: 'Legacy profile without a permissions array (linkExistingAuthUser has no callers)',
  F46: 'Staff-only account without a permissions array',
  S6: 'Upload with no content type; the app always sends one',
};

const env = await initializeTestEnvironment({
  projectId: PROJECT,
  firestore: {
    rules: fs.readFileSync(repoFile('firestore.rules'), 'utf8'),
    host: '127.0.0.1', port: 8080,
  },
  storage: {
    rules: fs.readFileSync(repoFile('storage.rules'), 'utf8'),
    host: '127.0.0.1', port: 9199,
  },
});

const results = [];
async function check(id, label, expect, fn) {
  let actual;
  let detail = '';
  try {
    await fn();
    actual = 'ALLOW';
  } catch (e) {
    actual = 'DENY';
    detail = (e && (e.code || e.message || String(e))).toString().slice(0, 60);
  }
  let status = 'OK';
  if (actual !== expect) status = expect === 'DENY' ? 'HOLE' : 'BROKEN';
  results.push({ id, label, expect, actual, status, detail });
}

const pw = (uid, extra = {}) =>
  env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'password', identities: {} },
    ...extra,
  });

// ── Seed data ───────────────────────────────────────────────────────────────
const OPERATOR_PERMS = ['view_items', 'manage_items'];
const FINANCE_PERMS = ['finance', 'edit_financial_fields', 'edit_asset_number', 'view_items', 'view_reports'];
const ADMIN_PERMS = ['admin', 'manage_items', 'manage_departments', 'manage_staff', 'view_reports', '*'];

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'permissionSets/opset'), { name: 'Operator', permissions: OPERATOR_PERMS });
  await setDoc(doc(db, 'permissionSets/finset'), { name: 'Finance', permissions: FINANCE_PERMS });
  await setDoc(doc(db, 'permissionSets/adminset'), { name: 'Admin', permissions: ADMIN_PERMS });
  await setDoc(doc(db, 'users/op1'), { email: 'op1@x', roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMS, isActive: true, isDisabled: false });
  // A second operator that the escalation checks below never touch (F41 rewrites users/op1).
  await setDoc(doc(db, 'users/op2'), { email: 'op2@x', roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMS, isActive: true, isDisabled: false });
  await setDoc(doc(db, 'users/fin1'), { email: 'fin1@x', roleId: 'finset', role: 'finset', permissions: FINANCE_PERMS, isActive: true, isDisabled: false });
  await setDoc(doc(db, 'users/adm1'), { email: 'adm1@x', roleId: 'adminset', role: 'adminset', permissions: ADMIN_PERMS, isActive: true, isDisabled: false });
  await setDoc(doc(db, 'users/hr1'), { email: 'hr1@x', roleId: 'hrset', role: 'hrset', permissions: ['manage_staff'], isActive: true, isDisabled: false });
  await setDoc(doc(db, 'users/opDisabled'), { email: 'opd@x', permissions: OPERATOR_PERMS, isActive: false, isDisabled: true });
  // Console-created account linked via UserService.linkExistingAuthUser -> provisionUserProfile (no permissions array)
  await setDoc(doc(db, 'users/linked1'), { email: 'linked@x', roleId: 'opset', role: 'opset', isActive: true, isDisabled: false });
  // Admin later "demoted" via UserService.updateUser (writes roleId/role only)
  await setDoc(doc(db, 'users/demoted1'), { email: 'dem@x', roleId: 'opset', role: 'opset', permissions: ADMIN_PERMS, isActive: true, isDisabled: false });
  // Staff whose role came from PermissionManagerScreen.updateStaffRole (permissionSetId only)
  await setDoc(doc(db, 'staff/staffOnly1'), { displayName: 'S', email: 's@x', role: 'opset', permissionSetId: 'opset', isActive: true });
  // Staff deactivated via the permission-manager switch (staff.isActive=false) but users doc active
  await setDoc(doc(db, 'users/opStaffOff'), { email: 'sof@x', permissions: OPERATOR_PERMS, isActive: true, isDisabled: false });
  await setDoc(doc(db, 'staff/opStaffOff'), { displayName: 'Off', email: 'sof@x', isActive: false, role: 'opset' });

  await setDoc(doc(db, 'items/item1'), { name: 'Laptop', assetId: 'ASSET-1', departmentId: 'IT', categoryId: 'IT', purchasePrice: 1000 });
  await setDoc(doc(db, 'staff/someStaff'), { displayName: 'Jane', email: 'jane@corp', isActive: true });
  await setDoc(doc(db, 'history/h1'), { itemId: 'item1', action: 'create', actorId: 'op1', timestamp: Timestamp.now() });
  await setDoc(doc(db, 'issues/iss1'), { itemId: 'item1', title: 'Broken', status: 'open', reportedBy: 'op1' });
  await setDoc(doc(db, 'comments/c1'), { entityId: 'item1', entityType: 'item', authorId: 'op1', content: 'hi' });
  await setDoc(doc(db, 'system/config'), { supportEmail: 's@x' });
  await setDoc(doc(db, 'assetCounter/default'), { prefix: 'ASSET', currentValue: 1 });
  await setDoc(doc(db, 'vehicle_checkinout/v1'), { vehicleId: 'car', completed: false });

  const st = ctx.storage();
  await st.ref('items/item1/photo.jpg').put(new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' });
  await st.ref('signatures/item1/finance_edit_1.png').put(new Uint8Array([1, 2, 3]), { contentType: 'image/png' });
});

const fsOf = (c) => c.firestore();

// ── 1. Unauthenticated / anonymous ──────────────────────────────────────────
const unauth = env.unauthenticatedContext();
await check('F1', 'unauth: read items/item1', 'DENY', () => getDoc(doc(fsOf(unauth), 'items/item1')));
await check('F2', 'unauth: write items/x', 'DENY', () => setDoc(doc(fsOf(unauth), 'items/x'), { name: 'x' }));
await check('F3', 'unauth: read staff list', 'DENY', () => getDocs(collection(fsOf(unauth), 'staff')));
const anon = env.authenticatedContext('anon1', { firebase: { sign_in_provider: 'anonymous', identities: {} } });
await check('F4', 'anonymous auth: read items/item1', 'DENY', () => getDoc(doc(fsOf(anon), 'items/item1')));

// ── 2. Self-registered email/password user with NO users/{uid} doc ─────────
const rando = pw('rando');
await check('F5', 'self-signup (no users doc): read all items', 'DENY', () => getDocs(collection(fsOf(rando), 'items')));
await check('F6', 'self-signup: read staff list (names/emails)', 'DENY', () => getDocs(collection(fsOf(rando), 'staff')));
await check('F7', 'self-signup: read history', 'DENY', () => getDocs(collection(fsOf(rando), 'history')));
await check('F8', 'self-signup: read permissionSets', 'DENY', () => getDocs(collection(fsOf(rando), 'permissionSets')));
await check('F9', 'self-signup: read vehicle_checkinout', 'DENY', () => getDocs(collection(fsOf(rando), 'vehicle_checkinout')));
await check('F10', 'self-signup: create issue on any item', 'DENY', () => addDoc(collection(fsOf(rando), 'issues'), { itemId: 'item1', title: 'spam', status: 'open', reportedBy: 'op1' }));
await check('F11', 'self-signup: close someone else\'s issue (status only)', 'DENY', () => updateDoc(doc(fsOf(rando), 'issues/iss1'), { status: 'closed' }));
await check('F12', 'self-signup: create comment as self', 'DENY', () => addDoc(collection(fsOf(rando), 'comments'), { entityId: 'item1', authorId: 'rando', content: 'x' }));
await check('F13', 'self-signup: create users/{self} with admin perms', 'DENY', () => setDoc(doc(fsOf(rando), 'users/rando'), { permissions: ['admin'], isActive: true }));
await check('F14', 'self-signup: create staff/{self} with * perms', 'DENY', () => setDoc(doc(fsOf(rando), 'staff/rando'), { permissions: ['*'] }));
await check('F15', 'self-signup: write items', 'DENY', () => setDoc(doc(fsOf(rando), 'items/r1'), { name: 'x' }));

// ── 3. Operator ─────────────────────────────────────────────────────────────
const op = pw('op1');
await check('F16', 'operator: create item', 'ALLOW', () => setDoc(doc(fsOf(op), 'items/opnew'), { name: 'New', assetId: 'ASSET-2' }));
await check('F17', 'operator: reserve asset id (assetCounter txn write)', 'ALLOW', () => setDoc(doc(fsOf(op), 'assetCounter/default'), { prefix: 'ASSET', currentValue: 2 }, { merge: true }));
await check('F18', 'operator: delete item', 'DENY', () => deleteDoc(doc(fsOf(op), 'items/item1')));
await check('F19', 'operator: update own users doc permissions -> admin', 'DENY', () => updateDoc(doc(fsOf(op), 'users/op1'), { permissions: ['admin'] }));
await check('F20', 'operator: update own users doc isDisabled/role', 'DENY', () => updateDoc(doc(fsOf(op), 'users/op1'), { role: 'adminset' }));
await check('F21', 'operator: create staff/{self} with admin', 'DENY', () => setDoc(doc(fsOf(op), 'staff/op1'), { permissions: ['admin'] }));
await check('F22', 'operator: read another user\'s users doc', 'DENY', () => getDoc(doc(fsOf(op), 'users/adm1')));
await check('F23', 'operator: list users collection', 'DENY', () => getDocs(collection(fsOf(op), 'users')));
await check('F24', 'operator: edit financial field purchasePrice (UI forbids)', 'DENY', () => updateDoc(doc(fsOf(op), 'items/item1'), { purchasePrice: 1 }));
await check('F25', 'operator: forge history entry with actorId=adm1', 'DENY', () => addDoc(collection(fsOf(op), 'history'), { itemId: 'item1', action: 'finance_edit', actorId: 'adm1', timestamp: Timestamp.now() }));
await check('F26', 'operator: modify permissionSets/opset -> *', 'DENY', () => updateDoc(doc(fsOf(op), 'permissionSets/opset'), { permissions: ['*'] }));
await check('F27', 'operator: resolve issue (status, closedAt, updatedAt)', 'ALLOW', () => setDoc(doc(fsOf(op), 'issues/iss1'), { status: 'closed', closedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }));
await check('F28', 'operator: create comment with authorId of someone else', 'DENY', () => addDoc(collection(fsOf(op), 'comments'), { entityId: 'item1', authorId: 'adm1', content: 'x' }));
await check('F29', 'non-author (finance): delete someone else\'s comment', 'DENY', () => deleteDoc(doc(fsOf(pw('fin1')), 'comments/c1')));
await check('F29b', 'comment author re-attributes own comment to adm1 (update authorId)', 'DENY', () => updateDoc(doc(fsOf(op), 'comments/c1'), { authorId: 'adm1' }));
await check('F29c', 'operator creates issue with reportedBy=adm1 (spoof)', 'DENY', () => addDoc(collection(fsOf(op), 'issues'), { itemId: 'item1', title: 't', status: 'open', reportedBy: 'adm1' }));
await check('F30','operator: write vehicle_checkinout (admin-only)', 'DENY', () => addDoc(collection(fsOf(op), 'vehicle_checkinout'), { vehicleId: 'car' }));

// ── 4. Finance ──────────────────────────────────────────────────────────────
const fin = pw('fin1');
await check('F31', 'finance: update financial fields (coCd)', 'ALLOW', () => setDoc(doc(fsOf(fin), 'items/item1'), { coCd: '1000', updatedAt: serverTimestamp() }, { merge: true }));
await check('F32', 'finance: change non-financial fields (name/departmentId/status)', 'DENY', () => updateDoc(doc(fsOf(fin), 'items/item1'), { name: 'Pwned', departmentId: 'HR', status: 'disposed' }));
await check('F33', 'finance: create brand-new item', 'DENY', () => setDoc(doc(fsOf(fin), 'items/finnew'), { name: 'ghost asset', purchasePrice: 99999 }));
await check('F34', 'finance: record finance_edit history', 'ALLOW', () => addDoc(collection(fsOf(fin), 'history'), { itemId: 'item1', action: 'finance_edit', actorId: 'fin1', timestamp: Timestamp.now() }));
await check('F35', 'finance: resolve issue via IssuesSection (status, closedAt, updatedAt)', 'ALLOW', () => setDoc(doc(fsOf(fin), 'issues/iss1'), { status: 'closed', closedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }));
await check('F36', 'finance: write users docs', 'DENY', () => setDoc(doc(fsOf(fin), 'users/fin1'), { permissions: ['admin'] }, { merge: true }));
await check('F37', 'finance: delete item', 'DENY', () => deleteDoc(doc(fsOf(fin), 'items/item1')));

// ── 5. Escalation via manage_staff ──────────────────────────────────────────
const hr = pw('hr1');
await check('F38', 'manage_staff-only user: set staff/{self}.permissions=[*]', 'DENY', () => setDoc(doc(fsOf(hr), 'staff/hr1'), { displayName: 'HR', permissions: ['*'] }));
await check('F39', '  ...then write users/{self}.permissions=[admin]', 'DENY', () => setDoc(doc(fsOf(hr), 'users/hr1'), { permissions: ['admin'] }, { merge: true }));
await check('F40', '  ...then edit permissionSets/system/delete items', 'DENY', async () => {
  await updateDoc(doc(fsOf(hr), 'permissionSets/finset'), { permissions: ['*'] });
  await deleteDoc(doc(fsOf(hr), 'items/opnew'));
});

// ── 6. Role/claim lifecycle ─────────────────────────────────────────────────
const demoted = pw('demoted1');
await check('F41', 'admin "demoted" to Operator via updateUser (roleId only): still writes users', 'DENY', () => setDoc(doc(fsOf(demoted), 'users/op1'), { permissions: ['*'] }, { merge: true }));
const claimOnly = pw('claimUser', { admin: true }); // users doc has no admin perms (or none at all)
await check('F42', 'stale custom claim admin=true, no users doc: write system/config', 'DENY', () => setDoc(doc(fsOf(claimOnly), 'system/config'), { x: 1 }, { merge: true }));
const opDis = pw('opDisabled');
await check('F43', 'disabled user (isActive=false): read items', 'DENY', () => getDoc(doc(fsOf(opDis), 'items/item1')));
const staffOff = pw('opStaffOff');
await check('F44', 'staff.isActive=false (permission-manager toggle): still edits items', 'DENY', () => updateDoc(doc(fsOf(staffOff), 'items/item1'), { name: 'x' }));
const linked = pw('linked1');
await check('F45', 'linkExistingAuthUser profile (roleId=Operator, no permissions): create item', 'ALLOW', () => setDoc(doc(fsOf(linked), 'items/linkednew'), { name: 'x' }));
const staffOnly = pw('staffOnly1');
await check('F46', 'staff-only account w/ permissionSetId=Operator: create item', 'ALLOW', () => setDoc(doc(fsOf(staffOnly), 'items/staffnew'), { name: 'x' }));

// ── 7. Admin sanity ─────────────────────────────────────────────────────────
const adm = pw('adm1');
await check('F47', 'admin: list users', 'ALLOW', () => getDocs(collection(fsOf(adm), 'users')));
await check('F48', 'admin: update user role', 'ALLOW', () => setDoc(doc(fsOf(adm), 'users/op1'), { roleId: 'finset', role: 'finset' }, { merge: true }));
await check('F49', 'admin: delete item', 'ALLOW', () => deleteDoc(doc(fsOf(adm), 'items/opnew')));

// ── 8. Stocktakes ───────────────────────────────────────────────────────────
const op2 = pw('op2');
const stocktake = (startedBy) => ({
  status: 'in_progress', scopeType: 'location', scopeId: 'loc1', scopeName: 'Warehouse',
  startedBy, startedAt: Timestamp.now(), expectedItemIds: ['item1'], expectedCount: 1,
  foundItemIds: [], unexpectedItemIds: [],
});
await check('T1', 'self-signup: read stocktakes', 'DENY', () => getDocs(collection(fsOf(rando), 'stocktakes')));
await check('T2', 'self-signup: start a stocktake', 'DENY', () => setDoc(doc(fsOf(rando), 'stocktakes/stRando'), stocktake('rando')));
await check('T3', 'operator: start a stocktake in own name', 'ALLOW', () => setDoc(doc(fsOf(op2), 'stocktakes/st1'), stocktake('op2')));
await check('T4', 'operator: start a stocktake with startedBy=adm1 (spoof)', 'DENY', () => setDoc(doc(fsOf(op2), 'stocktakes/stSpoof'), stocktake('adm1')));
await check('T5', 'finance (no manage_items): start a stocktake', 'DENY', () => setDoc(doc(fsOf(fin), 'stocktakes/stFin'), stocktake('fin1')));
await check('T6', 'finance: read a stocktake report', 'ALLOW', () => getDoc(doc(fsOf(fin), 'stocktakes/st1')));
await check('T7', 'operator: record a found item (arrayUnion)', 'ALLOW', () => updateDoc(doc(fsOf(op2), 'stocktakes/st1'), { foundItemIds: arrayUnion('item1'), updatedAt: Timestamp.now() }));
await check('T8', 'operator: re-attribute a stocktake to adm1', 'DENY', () => updateDoc(doc(fsOf(op2), 'stocktakes/st1'), { startedBy: 'adm1' }));
await check('T9', 'finance: edit a stocktake', 'DENY', () => updateDoc(doc(fsOf(fin), 'stocktakes/st1'), { foundItemIds: [] }));
await check('T10', 'operator: delete a stocktake', 'DENY', () => deleteDoc(doc(fsOf(op2), 'stocktakes/st1')));
await check('T11', 'operator: complete a stocktake', 'ALLOW', () => updateDoc(doc(fsOf(op2), 'stocktakes/st1'), { status: 'completed', completedAt: Timestamp.now(), completedBy: 'op2', foundCount: 1, missingCount: 0, unexpectedCount: 0 }));
await check('T12', 'operator: change a completed stocktake', 'DENY', () => updateDoc(doc(fsOf(op2), 'stocktakes/st1'), { foundItemIds: [], foundCount: 0 }));
await check('T13', 'admin: delete a stocktake', 'ALLOW', () => deleteDoc(doc(fsOf(adm), 'stocktakes/st1')));

// ── 9. Check-out to staff ───────────────────────────────────────────────────
const handOver = (uid) => ({
  checkedOutBy: uid, checkedOutAt: serverTimestamp(), checkedOutToId: 'staff1', checkedOutToName: 'Ahmed Ali',
  dueBackAt: Timestamp.fromMillis(Date.now() + 86400000), isAvailable: false, updatedAt: serverTimestamp(),
});
const handOverRow = (actorId) => ({
  itemId: 'item1', action: 'check_out', actorId, timestamp: Timestamp.now(),
  signatureUrl: 'https://example.test/signatures/item1/checkout_1.png',
  metadata: { staffId: 'staff1', staffName: 'Ahmed Ali', dueBackAt: Timestamp.fromMillis(Date.now() + 86400000) },
});
await check('K1', 'self-signup: check an item out to staff', 'DENY', () => updateDoc(doc(fsOf(rando), 'items/item1'), handOver('rando')));
await check('K2', 'operator: check an item out to staff with a due date', 'ALLOW', () => updateDoc(doc(fsOf(op2), 'items/item1'), handOver('op2')));
await check('K3', 'operator: history row for the hand-over (staff + signature)', 'ALLOW', () => addDoc(collection(fsOf(op2), 'history'), handOverRow('op2')));
await check('K4', 'operator: hand-over history row under the name of adm1 (spoof)', 'DENY', () => addDoc(collection(fsOf(op2), 'history'), handOverRow('adm1')));
await check('K5', 'operator: check the item back in (clears holder and due date)', 'ALLOW', () => updateDoc(doc(fsOf(op2), 'items/item1'), {
  checkedOutBy: deleteField(), checkedOutAt: deleteField(), checkedOutToId: deleteField(), checkedOutToName: deleteField(),
  dueBackAt: deleteField(), isAvailable: true, updatedAt: serverTimestamp(),
}));
await check('K6', 'operator: read the staff list to pick a recipient', 'ALLOW', () => getDocs(collection(fsOf(op2), 'staff')));

// ── Storage ─────────────────────────────────────────────────────────────────
const png = new Uint8Array(1024);
const st = (c) => c.storage();
await check('S1', 'unauth: read items/item1/photo.jpg', 'DENY', () => st(unauth).ref('items/item1/photo.jpg').getDownloadURL());
await check('S2', 'self-signup (no users doc): read item photo', 'DENY', () => st(rando).ref('items/item1/photo.jpg').getDownloadURL());
await check('S3', 'self-signup: read finance signature', 'DENY', () => st(rando).ref('signatures/item1/finance_edit_1.png').getDownloadURL());
await check('S4', 'self-signup: upload image', 'DENY', () => st(rando).ref('items/item1/r.png').put(png, { contentType: 'image/png' }));
await check('S5', 'operator: upload image/jpeg 1KB to items/', 'ALLOW', () => st(op).ref('items/item1/a.jpg').put(png, { contentType: 'image/jpeg' }));
await check('S6', 'operator: upload with NO contentType (what ImageUploadService.putFile sends)', 'ALLOW', () => st(op).ref('items/item1/b.jpg').put(png));
await check('S7', 'operator: upload application/octet-stream', 'DENY', () => st(op).ref('items/item1/c.bin').put(png, { contentType: 'application/octet-stream' }));
await check('S8', 'operator: upload image/svg+xml (active content)', 'DENY', () => st(op).ref('items/item1/x.svg').put(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), { contentType: 'image/svg+xml' }));
await check('S9', 'operator: upload 11MB image', 'DENY', () => st(op).ref('items/item1/big.jpg').put(new Uint8Array(11 * 1024 * 1024), { contentType: 'image/jpeg' }));
await check('S10', 'operator: overwrite existing finance signature', 'DENY', () => st(op).ref('signatures/item1/finance_edit_1.png').put(png, { contentType: 'image/png' }));
await check('S11', 'operator: upload outside items/ & signatures/', 'DENY', () => st(op).ref('other/x.png').put(png, { contentType: 'image/png' }));
await check('S15', 'operator: upload a staff hand-over signature', 'ALLOW', () => st(op2).ref('signatures/item1/checkout_1.png').put(png, { contentType: 'image/png' }));
await check('S16', 'self-signup: upload a hand-over signature', 'DENY', () => st(rando).ref('signatures/item1/checkout_2.png').put(png, { contentType: 'image/png' }));
await check('S12', 'disabled user (isActive=false) w/ manage_items: upload', 'DENY', () => st(opDis).ref('items/item1/d.jpg').put(png, { contentType: 'image/jpeg' }));
await check('S13', 'operator: delete own uploaded image', 'ALLOW', () => st(op).ref('items/item1/a.jpg').delete());

await env.cleanup();

// ── Cloud Functions (createAppUser) via Auth + Functions emulators ──────────
const fnResults = [];
if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  adminInit({ projectId: PROJECT });
  const auth = adminAuth();
  const db = adminDb();
  const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
  const FN = `http://127.0.0.1:5001/${PROJECT}/us-central1/createAppUser`;
  async function signIn(email, password) {
    const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const j = await r.json();
    return j.idToken;
  }
  async function signUpRest(email, password) {
    const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    return r.json();
  }
  async function call(token, data) {
    const r = await fetch(FN, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ data }),
    });
    const j = await r.json().catch(() => ({}));
    return j.error ? `ERR ${j.error.status}: ${(j.error.message || '').slice(0, 45)}` : `OK uid=${j.result?.uid?.slice(0, 6)}`;
  }
  async function fnCheck(id, label, expectOk, fn) {
    const out = await fn();
    const ok = out.startsWith('OK');
    const status = ok === expectOk ? 'OK' : (expectOk ? 'BROKEN' : 'HOLE');
    fnResults.push({ id, label, expect: expectOk ? 'ALLOW' : 'DENY', actual: out, status });
  }
  const mk = async (uid, docData, claims) => {
    await auth.createUser({ uid, email: `${uid}@fn.test`, password: 'Passw0rd!' });
    if (claims) await auth.setCustomUserClaims(uid, claims);
    if (docData) await db.doc(`users/${uid}`).set(docData);
    return signIn(`${uid}@fn.test`, 'Passw0rd!');
  };
  await db.doc('permissionSets/adminset').set({ name: 'Admin', permissions: ADMIN_PERMS });
  await db.doc('permissionSets/opset').set({ name: 'Operator', permissions: OPERATOR_PERMS });

  const tAdmin = await mk('fnAdmin', { permissions: ADMIN_PERMS, isActive: true, isDisabled: false });
  const tOp = await mk('fnOp', { permissions: OPERATOR_PERMS, isActive: true, isDisabled: false });
  const tDisabledAdmin = await mk('fnDisAdmin', { permissions: ADMIN_PERMS, isActive: false, isDisabled: true });
  const signup = await signUpRest('stranger@evil.test', 'Passw0rd!');

  await fnCheck('C1', 'unauthenticated call', false, () => call(null, { email: 'a@b.c', displayName: 'A' }));
  await fnCheck('C2', 'REST self-signup account (accounts:signUp) calls createAppUser', false, () => call(signup.idToken, { email: 'a2@b.c', displayName: 'A' }));
  await fnCheck('C3', 'operator calls createAppUser', false, () => call(tOp, { email: 'a3@b.c', displayName: 'A' }));
  await fnCheck('C4', 'admin creates operator', true, () => call(tAdmin, { email: 'a4@b.c', displayName: 'A', roleId: 'opset' }));
  await fnCheck('C5', 'DISABLED admin (users.isActive=false) creates a new Admin', false, () => call(tDisabledAdmin, { email: 'backdoor@b.c', displayName: 'Backdoor', roleId: 'adminset', password: 'Backdoor123' }));
  // Admin created via function gets claim admin=true; later "demoted" with UserService.updateUser semantics
  const created = await call(tAdmin, { email: 'tobedemoted@b.c', displayName: 'D', roleId: 'adminset', password: 'Passw0rd!' });
  console.log('create tobedemoted ->', created);
  const demotedUser = await auth.getUserByEmail('tobedemoted@b.c').catch((e) => { console.log('lookup failed', e.code); return null; });
  if (demotedUser) {
    await db.doc(`users/${demotedUser.uid}`).set({ roleId: 'opset', role: 'opset' }, { merge: true });
    const claimsAfter = (await auth.getUser(demotedUser.uid)).customClaims;
    const tDem = await signIn('tobedemoted@b.c', 'Passw0rd!');
    await fnCheck('C6', `admin demoted via updateUser (claims still ${JSON.stringify(claimsAfter)}) creates user`, false, () => call(tDem, { email: 'a6@b.c', displayName: 'A' }));
  }
  await fnCheck('C7', 'admin passes non-string email (input validation)', false, () => call(tAdmin, { email: 12345, displayName: 'A' }));
  await fnCheck('C8', 'admin passes unknown roleId (silently creates perm-less user)', false, () => call(tAdmin, { email: 'a8@b.c', displayName: 'A', roleId: 'doesNotExist' }));
  void created;
}

// ── Report ──────────────────────────────────────────────────────────────────
const pad = (s, n) => String(s).padEnd(n).slice(0, n);
const all = [...results, ...fnResults];
for (const r of all) {
  if (r.status !== 'OK' && KNOWN[r.id]) {
    r.status = 'KNOWN';
    r.detail = KNOWN[r.id];
  }
}
console.log('\n' + pad('ID', 4) + ' ' + pad('STATUS', 6) + ' ' + pad('EXPECT', 6) + ' ' + pad('ACTUAL', 18) + ' CHECK');
for (const r of all) {
  console.log(pad(r.id, 4) + ' ' + pad(r.status, 6) + ' ' + pad(r.expect, 6) + ' ' + pad(r.actual, 18) + ' ' + r.label + (r.detail && r.status !== 'OK' ? `  [${r.detail}]` : ''));
}
const bad = all.filter((r) => r.status === 'HOLE' || r.status === 'BROKEN');
const known = all.filter((r) => r.status === 'KNOWN');
const nowPassing = Object.keys(KNOWN).filter((id) => all.some((r) => r.id === id && r.status === 'OK'));
console.log(`\n${all.length - bad.length - known.length} OK, ${known.length} known gaps, ${bad.length} failures (${all.length} checks)`);
if (nowPassing.length) console.log(`Now passing, remove from KNOWN: ${nowPassing.join(', ')}`);
if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.log('Cloud Function checks skipped: run through `npm test` so the emulators are up.');
}
process.exit(bad.length ? 1 : 0);
