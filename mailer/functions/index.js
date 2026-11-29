/**
 * SmoovSign mailer (29.11.2026).
 *
 * smoov-sign runs on the free Firebase plan (no Cloud Functions, no Storage), and the old
 * EmailJS route is dead (Gmail invalid_grant, every send returns 412). This function lives
 * in its own codebase ("smoovsign") inside the crazy-crm project, which is already on Blaze
 * and already holds a working Resend key with a verified sending domain. Deploying this
 * codebase never touches crazy-crm's own functions:
 *   cd mailer && npx firebase-tools deploy --only functions:smoovsign --project crazy-crm
 *
 * Trust model: the browser asks for a mail, the function decides who gets it. Every request is
 * checked against the live SmoovSign document (public "get" by id, same capability model as the
 * signing link), recipients come only from that document, and each (doc, kind, address) is sent
 * once per 24h through Resend's Idempotency-Key.
 */
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const crypto = require("crypto");

// Runs as smoovsign-mailer@crazy-crm, which holds datastore.user + firebaseauth.viewer on smoov-sign only.
const smoovApp = initializeApp({ projectId: "smoov-sign" }, "smoov");
const sdb = getFirestore(smoovApp);
const sauth = getAuth(smoovApp);

const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
const SMOOV_FROM = defineString("SMOOV_FROM", { default: "SmoovSign <smoovsign@crazycrm.app>" });

const APP_URL = "https://smoovsign.com/app.html";
const SITE_URL = "https://smoovsign.com/";
const FALLBACK_OWNER = "elchaifinn@gmail.com"; // SDK documents carry createdBy: 'sdk'
const DAY = 24 * 60 * 60 * 1000;
const MAX_PDF_B64 = 20 * 1024 * 1024; // ~15MB PDF
const DAILY_CAP = 150; // mails per owner per day

async function loadDoc(docId) {
  const snap = await sdb.collection("smoov_docs").doc(docId).get();
  return snap.exists ? snap.data() : null;
}

// The owner must be a real SmoovSign account whose email matches createdBy.
// SDK documents (createdBy "sdk") go to the system owner only, never to typed addresses.
async function verifiedOwner(doc) {
  if (!isEmail(doc.createdBy)) return { email: FALLBACK_OWNER, key: "sdk", trusted: false };
  if (!doc.ownerUid || typeof doc.ownerUid !== "string") return null;
  try {
    const u = await sauth.getUser(doc.ownerUid);
    if (!u.email || u.email.toLowerCase() !== doc.createdBy.trim().toLowerCase()) return null;
    return { email: u.email, key: u.uid, trusted: true };
  } catch (e) {
    console.warn("[smoovsign] owner lookup failed:", e && (e.code || ""), e && e.message);
    return null;
  }
}

// One send per (doc, event) ever, plus a daily cap per owner. False when already sent or over the cap.
async function claim(docId, event, ownerKey, count) {
  const logRef = sdb.collection("smoov_mail_log").doc(docId);
  const day = new Date().toISOString().slice(0, 10);
  const quotaRef = sdb.collection("smoov_mail_quota").doc(`${ownerKey}_${day}`);
  return sdb.runTransaction(async (tx) => {
    const [log, quota] = await Promise.all([tx.get(logRef), tx.get(quotaRef)]);
    if (log.exists && log.get(event)) return false;
    const used = quota.exists ? quota.get("count") || 0 : 0;
    if (used + count > DAILY_CAP) return false;
    tx.set(logRef, { [event]: new Date().toISOString() }, { merge: true });
    tx.set(quotaRef, { count: FieldValue.increment(count), day }, { merge: true });
    return true;
  });
}
async function release(docId, event) {
  await sdb.collection("smoov_mail_log").doc(docId).set({ [event]: FieldValue.delete() }, { merge: true }).catch(() => {});
}

// ---------- helpers ----------
const isEmail = (s) => typeof s === "string" && /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[a-z]{2,}$/i.test(s.trim());
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 24);
const fmtTime = (iso) => {
  try { return new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" }); } catch (e) { return ""; }
};
const ownerOf = (doc) => doc._owner.email;
const signLink = (doc, r) => `${APP_URL}#sign/${doc.id}${r && r.id != null ? "/" + r.id : ""}`;
const recipients = (doc) => (Array.isArray(doc.recipients) ? doc.recipients.filter(Boolean) : []);
const signers = (doc) => recipients(doc).filter((r) => r.type !== "cc");

function layout({ title, lines, cta, note }) {
  const body = lines.map((l) => `<p style="margin:0 0 10px;font-size:16px;line-height:1.6;color:#1e293b;">${l}</p>`).join("");
  const button = cta
    ? `<p style="margin:22px 0 8px;"><a href="${esc(cta.url)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:10px;font-size:16px;">${esc(cta.label)}</a></p>`
    : "";
  const foot = note ? `<p style="margin:16px 0 0;font-size:13px;color:#64748b;">${note}</p>` : "";
  return `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f1f5f9;font-family:Heebo,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;">
<tr><td style="background:linear-gradient(135deg,#12325e,#0a1830);padding:20px 26px;text-align:right;" dir="rtl"><span style="color:#fff;font-size:22px;font-weight:800;">SmoovSign</span></td></tr>
<tr><td style="padding:26px;text-align:right;" dir="rtl">
<h1 style="margin:0 0 16px;font-size:21px;color:#0f172a;">${esc(title)}</h1>${body}${button}${foot}
</td></tr>
<tr><td style="padding:14px 26px;background:#f8fafc;text-align:right;font-size:12px;color:#94a3b8;" dir="rtl">נשלח מ-SmoovSign, חתימה דיגיטלית פשוטה ומהירה · <a href="${SITE_URL}" style="color:#2563eb;">smoovsign.com</a></td></tr>
</table></td></tr></table></body></html>`;
}

async function send(apiKey, { to, subject, html, replyTo, attachment, key }) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({
      from: SMOOV_FROM.value(),
      to: [to],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...(attachment ? { attachments: [attachment] } : {}),
    }),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    console.error(`[smoovsign] resend ${r.status} to=${hash(to)}: ${t.slice(0, 300)}`);
    return false;
  }
  return true;
}

// Small per-instance limiter: a browser legitimately sends a handful of mails per signature.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 40;
}

// ---------- mail kinds ----------
function completedMails(doc, pdfB64) {
  const name = doc.fileName || "מסמך";
  const fileName = String(name).replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "").slice(0, 100) + " - חתום.pdf";
  const attachment = { filename: fileName, content: pdfB64 };
  const owner = ownerOf(doc);
  const list = signers(doc);
  const names = list.map((r) => esc(r.name || "נמען")).join(", ");
  const mails = [{
    to: owner,
    subject: `המסמך "${name}" נחתם על ידי כל הנמענים`,
    html: layout({
      title: "כל הנמענים חתמו",
      lines: [
        `המסמך <b>${esc(name)}</b> הושלם ב-${esc(fmtTime(doc.completedAt))}.`,
        names ? `חתמו: ${names}.` : "",
        "העתק חתום של המסמך מצורף למייל הזה, כולל עמוד אישור עם יומן הפעולות.",
      ].filter(Boolean),
      cta: { label: "לצפייה במסמך", url: `${APP_URL}#sign/${doc.id}` },
    }),
    attachment,
  }];
  const seen = new Set([owner.toLowerCase()]);
  const copyTo = [];
  for (const r of recipients(doc)) if (isEmail(r.email)) copyTo.push({ email: r.email.trim(), name: r.name, cc: r.type === "cc" });
  if (isEmail(doc.signerEmail)) copyTo.push({ email: doc.signerEmail.trim(), name: "", cc: false });
  // CC: addresses the owner typed on the send screen, they get the signed copy only.
  for (const e of (Array.isArray(doc.ccEmails) ? doc.ccEmails.slice(0, 5) : [])) {
    if (isEmail(e)) copyTo.push({ email: e.trim(), name: "", cc: true });
  }
  if (!doc._owner.trusted) copyTo.length = 0;
  for (const c of copyTo) {
    if (seen.has(c.email.toLowerCase())) continue;
    seen.add(c.email.toLowerCase());
    mails.push({
      to: c.email,
      replyTo: owner,
      subject: `העתק חתום: "${name}"`,
      html: layout({
        title: c.name ? `שלום ${c.name}` : "שלום",
        lines: [
          c.cc
            ? `המסמך <b>${esc(name)}</b> נחתם על ידי כל הנמענים, ואתם מקבלים העתק לידיעה.`
            : `תודה שחתמתם על <b>${esc(name)}</b>. כל הנמענים חתמו והמסמך הושלם.`,
          "העתק חתום מצורף למייל הזה. כדאי לשמור אותו.",
        ],
        note: "רוצים לשלוח מסמכים לחתימה בעצמכם? SmoovSign מאפשרת לעשות את זה בדקה.",
        cta: { label: "להכיר את SmoovSign", url: SITE_URL },
      }),
      attachment,
    });
  }
  return mails;
}

function signedMail(doc, r) {
  const name = doc.fileName || "מסמך";
  const list = signers(doc);
  const done = list.filter((x) => x.signed).length;
  const waiting = list.filter((x) => !x.signed).map((x) => esc(x.name || "נמען"));
  return {
    to: ownerOf(doc),
    subject: `${r.name || "נמען"} חתם/ה על "${name}"`,
    html: layout({
      title: "חתימה חדשה התקבלה",
      lines: [
        `<b>${esc(r.name || "נמען")}</b> חתם/ה על <b>${esc(name)}</b> ב-${esc(fmtTime(r.signedAt))}.`,
        `חתמו עד עכשיו ${done} מתוך ${list.length}.`,
        waiting.length ? `ממתינים לחתימה: ${waiting.join(", ")}.` : "",
        "כשכל הנמענים יחתמו, יישלח אליך העתק חתום של המסמך.",
      ].filter(Boolean),
      cta: { label: "למעקב אחרי המסמך", url: `${APP_URL}#sign/${doc.id}` },
    }),
  };
}

function refusedMail(doc) {
  const name = doc.fileName || "מסמך";
  const audit = Array.isArray(doc.audit) ? doc.audit : [];
  const last = [...audit].reverse().find((a) => a && a.action === "refused");
  return {
    to: ownerOf(doc),
    subject: `בקשת חתימה על "${name}" נדחתה`,
    html: layout({
      title: "נמען החליט שלא לחתום",
      lines: [
        last && last.detail ? esc(last.detail) + "." : "אחד הנמענים החליט שלא לחתום על המסמך.",
        `המסמך: <b>${esc(name)}</b>.`,
        "אפשר לתקן את המסמך ולשלוח אותו שוב, או ליצור קשר עם הנמען.",
      ],
      cta: { label: "לצפייה במסמך", url: `${APP_URL}#sign/${doc.id}` },
    }),
  };
}

function turnMail(doc, r) {
  const name = doc.fileName || "מסמך";
  return {
    to: r.email.trim(),
    replyTo: ownerOf(doc),
    subject: `הגיע תורך לחתום על "${name}"`,
    html: layout({
      title: r.name ? `שלום ${r.name}` : "שלום",
      lines: [
        `המסמך <b>${esc(name)}</b> ממתין לחתימתך.`,
        "החותמים הקודמים כבר חתמו, ועכשיו תורך.",
        "החתימה לוקחת דקה וזמינה מכל טלפון או מחשב.",
      ],
      cta: { label: "לחתימה על המסמך", url: signLink(doc, r) },
    }),
  };
}

// The next signer in order: everyone before them signed, they did not.
function nextInOrder(doc) {
  const list = signers(doc);
  for (const r of list) if (!r.signed) return r;
  return null;
}

exports.smoovsignMail = onRequest(
  {
    region: "europe-west1",
    serviceAccount: "smoovsign-mailer@crazy-crm.iam.gserviceaccount.com",
    secrets: [RESEND_API_KEY],
    cors: ["https://smoovsign.com", "https://www.smoovsign.com", /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/],
    memory: "512MiB",
    timeoutSeconds: 60,
    maxInstances: 5,
  },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ ok: false });
    const ip = String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
    if (limited(ip)) return res.status(429).json({ ok: false, error: "rate" });

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { docId, kind, recipientId, pdf } = body;
    if (typeof docId !== "string" || !/^[A-Za-z0-9_.-]{1,120}$/.test(docId) || docId.startsWith("tpl_")) {
      return res.status(400).json({ ok: false, error: "doc" });
    }
    const doc = await loadDoc(docId);
    if (!doc) return res.status(404).json({ ok: false, error: "missing" });
    doc.id = docId;
    doc._owner = await verifiedOwner(doc);
    if (!doc._owner) return res.status(403).json({ ok: false, error: "owner" });
    const now = Date.now();
    let event = kind;
    let mails = [];

    if (kind === "completed") {
      const at = Date.parse(doc.completedAt || "");
      if (doc.status !== "completed" || !at || now - at > 7 * DAY) return res.status(409).json({ ok: false, error: "state" });
      if (typeof pdf !== "string" || !pdf.startsWith("JVBER") || pdf.length > MAX_PDF_B64) {
        return res.status(400).json({ ok: false, error: "pdf" });
      }
      mails = completedMails(doc, pdf);
    } else if (kind === "signed") {
      const r = recipients(doc).find((x) => String(x.id) === String(recipientId));
      const at = Date.parse((r && r.signedAt) || "");
      if (!r || !r.signed || !at || now - at > DAY) return res.status(409).json({ ok: false, error: "state" });
      if (doc.status === "completed") return res.json({ ok: true, sent: 0 }); // the completed mail covers it
      mails = [signedMail(doc, r)];
      event = "signed_" + String(r.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    } else if (kind === "refused") {
      const at = Date.parse(doc.refusedAt || "");
      if (!at || now - at > DAY) return res.status(409).json({ ok: false, error: "state" });
      mails = [refusedMail(doc)];
    } else if (kind === "turn") {
      if (!doc.signingOrder || doc.status === "completed") return res.status(409).json({ ok: false, error: "state" });
      const r = nextInOrder(doc);
      if (!r || !isEmail(r.email) || !doc._owner.trusted) return res.json({ ok: true, sent: 0 });
      mails = [turnMail(doc, r)];
      mails[0].keyExtra = String(r.id);
      event = "turn_" + String(r.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    } else {
      return res.status(400).json({ ok: false, error: "kind" });
    }

    if (!(await claim(docId, event, doc._owner.key, mails.length))) return res.json({ ok: true, sent: 0, dup: true });
    let sent = 0;
    for (const m of mails) {
      const key = `ss-${hash(docId)}-${kind}-${hash(m.to.toLowerCase() + (recipientId || "") + (m.keyExtra || ""))}`;
      if (await send(RESEND_API_KEY.value(), { ...m, key })) sent++;
    }
    if (sent === 0) await release(docId, event); // nothing left the building, allow a retry
    console.log(`[smoovsign] ${kind} doc=${hash(docId)} sent=${sent}/${mails.length}`);
    return res.json({ ok: sent === mails.length, sent, total: mails.length });
  }
);
