#!/usr/bin/env node
// הפעלת מנוי SmoovSign ידנית (9.12.2026). אין סליקה: מי שמשלם לאלחי מקבל plan "full" מכאן.
//   node scripts/activate.mjs <email>            מפעיל מנוי (plan: full, ללא מגבלת מסמכים)
//   node scripts/activate.mjs <email> --off      מחזיר לניסיון (plan: trial)
//   node scripts/activate.mjs <email> --status   מציג מסלול ומונה מסמכים
// הרשאה: gcloud מחובר בחשבון בעלים של הפרויקט smoov-sign (gcloud auth login). הכתיבה עוקפת את כללי Firestore
// בכוונה: את השדה plan המשתמש עצמו לא יכול לשנות (firestore.rules), רק אדמין.
import { execSync } from "node:child_process";

const PROJECT = "smoov-sign";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const [email, flag] = process.argv.slice(2);
if (!email || !email.includes("@")) {
  console.error("usage: node scripts/activate.mjs <email> [--off|--status]");
  process.exit(1);
}
const token = execSync("gcloud auth print-access-token", { shell: true }).toString().trim();
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

async function findUser(addr) {
  for (const value of [addr, addr.toLowerCase()]) {
    const r = await fetch(`${BASE}:runQuery`, {
      method: "POST", headers: H,
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "smoov_users" }], where: { fieldFilter: { field: { fieldPath: "email" }, op: "EQUAL", value: { stringValue: value } } }, limit: 1 } }),
    });
    const rows = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(rows).slice(0, 300));
    const hit = rows.find((x) => x.document);
    if (hit) return hit.document;
  }
  return null;
}

const doc = await findUser(email.trim());
if (!doc) {
  console.error(`לא נמצא משתמש SmoovSign עם המייל ${email}. הוא צריך להתחבר לאפליקציה פעם אחת קודם.`);
  process.exit(2);
}
const f = doc.fields || {};
const val = (k) => (f[k] ? Object.values(f[k])[0] : undefined);
if (flag === "--status") {
  console.log(`${val("email")} · מסלול: ${val("plan") || "trial"} · מסמכים שנשלחו: ${val("sendCount") || 0} · טלפון: ${val("phone") || "-"}`);
  process.exit(0);
}
const plan = flag === "--off" ? "trial" : "full";
const r = await fetch(`https://firestore.googleapis.com/v1/${doc.name}?updateMask.fieldPaths=plan&updateMask.fieldPaths=planUpdatedAt`, {
  method: "PATCH", headers: H,
  body: JSON.stringify({ fields: { plan: { stringValue: plan }, planUpdatedAt: { stringValue: new Date().toISOString() } } }),
});
if (!r.ok) { console.error(await r.text()); process.exit(3); }
console.log(plan === "full" ? `המנוי של ${val("email")} הופעל. אפשר לשלוח מסמכים בלי הגבלה.` : `${val("email")} חזר למסלול ניסיון.`);
