// Adds a few more demo records to the LOCAL emulators (project demo-qa) on top
// of admin-portal/scripts/seed-emulators.mjs, so the store screenshots show a
// working day: more staff, some items out with due dates, open issues and
// reminders. Emulator only: refuses to run unless the hosts are local.
const { createRequire } = require('module');
const req = createRequire(require('path').join(__dirname, '..', '..', '..', 'admin-portal', 'package.json'));

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const { initializeApp } = req('firebase-admin/app');
const { getFirestore, Timestamp } = req('firebase-admin/firestore');

initializeApp({ projectId: 'demo-qa' });
const db = getFirestore();

const ts = (d) => Timestamp.fromDate(d);
const now = new Date();
const day = (offset, h = 0, m = 0, s = 0) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m, s);
  return d;
};
const endOfDay = (offset) => day(offset, 23, 59, 59);

const extraStaff = {
  'staff-maryam': { displayName: 'Maryam Hassan', email: 'maryam@qauto.test', departmentId: 'dept-workshop', role: 'Technician' },
  'staff-rashid': { displayName: 'Rashid Saleh', email: 'rashid@qauto.test', departmentId: 'dept-fleet', role: 'Driver' },
  'staff-noor': { displayName: 'Noor Ibrahim', email: 'noor@qauto.test', departmentId: 'dept-finance', role: 'Accountant' },
  'staff-tariq': { displayName: 'Tariq Mansour', email: 'tariq@qauto.test', departmentId: 'dept-workshop', role: 'Mechanic' },
  'staff-hana': { displayName: 'Hana Youssef', email: 'hana@qauto.test', departmentId: 'dept-fleet', role: 'Fleet coordinator' },
  'staff-joseph': { displayName: 'Joseph Effiong', email: 'joseph@qauto.test', departmentId: 'dept-workshop', role: 'Technician' },
  'staff-faisal': { displayName: 'Faisal Rahman', email: 'faisal@qauto.test', departmentId: 'dept-workshop', role: 'Mechanic' },
};

const checkouts = [
  { itemId: 'item-007', staffId: 'staff-ahmed', staffName: 'Ahmed Khan', out: day(-3, 9, 10), due: endOfDay(-1) },
  { itemId: 'item-009', staffId: 'staff-sara', staffName: 'Sara Ali', out: day(0, 8, 30), due: endOfDay(0) },
  { itemId: 'item-014', staffId: 'staff-maryam', staffName: 'Maryam Hassan', out: day(0, 10, 15), due: endOfDay(0) },
  { itemId: 'item-015', staffId: 'staff-rashid', staffName: 'Rashid Saleh', out: day(-1, 14, 5), due: endOfDay(1) },
  { itemId: 'item-021', staffId: 'staff-tariq', staffName: 'Tariq Mansour', out: day(0, 7, 45), due: endOfDay(2) },
  { itemId: 'item-022', staffId: 'staff-noor', staffName: 'Noor Ibrahim', out: day(-2, 11, 20), due: endOfDay(5) },
];

const issues = [
  { id: 'issue-demo-1', itemId: 'item-011', title: 'Brake warning light on', description: 'Light comes on after 10 minutes of driving.', priority: 'high', created: day(-1, 16, 40) },
  { id: 'issue-demo-2', itemId: 'item-016', title: 'Hydraulic fluid leak', description: 'Small leak at the left cylinder seal.', priority: 'medium', created: day(-2, 9, 5) },
];

const reminders = [
  { itemId: 'item-016', reminders: [{ title: 'Annual safety inspection', date: ts(day(3, 9)), notes: 'Book the certified inspector.' }] },
  { itemId: 'item-023', reminders: [{ title: 'Registration renewal', date: ts(day(9, 9)), notes: 'Traffic department, bring insurance.' }] },
  { itemId: 'item-018', reminders: [{ title: 'Software licence renewal', date: ts(day(14, 9)) }] },
];

// Photos for the demo items, one or two per kind: generated stock-style
// pictures in play/demo-photos, not photos of real assets. They are copied
// next to the web build so the app served at 127.0.0.1:8090 can load them.
const path = require('path');
const fs = require('fs');
const PHOTOS = {
  'Pickup truck': ['pickup-truck-1.jpg', 'pickup-truck-2.jpg'],
  'Diagnostic scanner': ['diagnostic-scanner-1.jpg', 'diagnostic-scanner-2.jpg'],
  Laptop: ['laptop-1.jpg'],
  'Hydraulic lift': ['hydraulic-lift-1.jpg'],
  'Air compressor': ['air-compressor-1.jpg'],
  'Battery charger': ['battery-charger-1.jpg'],
  'Cordless drill': ['cordless-drill-1.jpg'],
  'Engine hoist': ['engine-hoist-1.jpg'],
  'Floor jack': ['floor-jack-1.jpg'],
};

// The seed has four kinds of item; these renames (emulator only) give the
// list a mix of workshop assets. The names sort first in the Active list.
const RENAMES = {
  'item-008': 'Air compressor 8',
  'item-028': 'Battery charger 28',
  'item-021': 'Cordless drill 21',
  'item-037': 'Engine hoist 37',
  'item-029': 'Floor jack 29',
};
const PHOTO_BASE = 'http://127.0.0.1:8090/demo-photos/';

function installPhotos() {
  const src = path.join(__dirname, 'demo-photos');
  const dest = path.join(__dirname, '..', 'build', 'web', 'demo-photos');
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(src)) fs.copyFileSync(path.join(src, file), path.join(dest, file));
  return true;
}

function photoFor(name) {
  const kind = Object.keys(PHOTOS).find((k) => name.startsWith(k));
  if (!kind) return null;
  // The seed numbers each kind every fourth item, so alternate per eight.
  const n = Number(name.slice(kind.length).trim()) || 0;
  return PHOTO_BASE + PHOTOS[kind][Math.floor(n / 8) % PHOTOS[kind].length];
}

(async () => {
  const batch = db.batch();
  if (installPhotos()) {
    const items = await db.collection('items').get();
    for (const doc of items.docs) {
      const name = RENAMES[doc.id] || String(doc.get('name') || '');
      const url = photoFor(name);
      const change = {};
      if (RENAMES[doc.id]) change.name = name;
      if (url) change.thumbnailUrl = url;
      if (Object.keys(change).length) batch.update(doc.ref, change);
    }
  } else {
    console.log('No play/demo-photos folder: items keep their placeholder icon.');
  }
  for (const [id, data] of Object.entries(extraStaff)) {
    batch.set(db.doc(`staff/${id}`), { ...data, isActive: true, createdAt: ts(now) });
  }
  for (const c of checkouts) {
    batch.update(db.doc(`items/${c.itemId}`), {
      checkedOutBy: 'seed-operator',
      checkedOutAt: ts(c.out),
      checkedOutToId: c.staffId,
      checkedOutToName: c.staffName,
      dueBackAt: ts(c.due),
      isAvailable: false,
      updatedAt: ts(c.out),
    });
    batch.set(db.collection('history').doc(), {
      itemId: c.itemId,
      action: 'check_out',
      actorId: 'seed-operator',
      metadata: { staffId: c.staffId, staffName: c.staffName, dueBackAt: ts(c.due) },
      timestamp: ts(c.out),
    });
  }
  for (const i of issues) {
    batch.set(db.doc(`issues/${i.id}`), {
      itemId: i.itemId,
      title: i.title,
      description: i.description,
      status: 'open',
      priority: i.priority,
      reportedBy: 'seed-operator',
      createdAt: ts(i.created),
      updatedAt: ts(i.created),
    });
  }
  for (const r of reminders) {
    batch.update(db.doc(`items/${r.itemId}`), { 'customFields.reminders': r.reminders });
  }
  await batch.commit();
  console.log('Extra demo data written to the emulators.');
})().catch((e) => { console.error(e); process.exit(1); });
