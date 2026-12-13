// SAM GAMING STUDIO: admin.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, getDoc, addDoc, doc, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_UID } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = s => document.querySelector(s);
const DAY = 86400000;
let users = [];
let usersUnsub = null;

function esc(s = "") { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function toast(m) { const t = $("#toast"); t.textContent = m; t.style.display = "block"; setTimeout(() => t.style.display = "none", 3500); }
function fmtDate(ms) { return ms ? new Date(ms).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"; }
function isActive(u) { return Number(u.membershipUntil || 0) > Date.now(); }

/* ---------- Kuingia ---------- */

$("#aLogin").onclick = async () => {
  const email = $("#aEmail").value.trim(), pass = $("#aPass").value;
  $("#aMsg").textContent = "⏳ Subiri...";
  try {
    const r = await signInWithEmailAndPassword(auth, email, pass);
    if (r.user.uid !== ADMIN_UID) {
      await signOut(auth);
      $("#aMsg").textContent = "❌ Hii si akaunti ya admin.";
      return;
    }
    show();
  } catch (e) {
    $("#aMsg").textContent = "❌ Email au nenosiri si sahihi.";
  }
};

onAuthStateChanged(auth, u => { if (u && u.uid === ADMIN_UID) show(); });
$("#logout").onclick = () => { if (usersUnsub) usersUnsub(); signOut(auth); location.reload(); };

function show() {
  $("#gate").classList.add("hidden");
  $("#panel").classList.remove("hidden");
  listenUsers();
  loadPays();
}

/* ---------- Tabs ---------- */

document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
  document.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("on", x === b));
  ["members", "grant", "pays", "mods"].forEach(n => $("#t-" + n).classList.toggle("hidden", n !== b.dataset.t));
  if (b.dataset.t === "pays") loadPays();
});

/* ---------- Wanachama ---------- */

function listenUsers() {
  if (usersUnsub) usersUnsub();
  usersUnsub = onSnapshot(collection(db, "users"), snap => {
    users = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => ((b.createdAt?.toMillis?.()) || 0) - ((a.createdAt?.toMillis?.()) || 0));
    $("#sTotal").textContent = users.length;
    $("#sMem").textContent = users.filter(isActive).length;
    renderMembers();
  }, e => { $("#memList").innerHTML = "Kosa: " + esc(e.message); });
}

function renderMembers() {
  $("#memList").innerHTML = users.length ? users.map((u, i) => {
    const on = isActive(u);
    return `<div class="row">
      <div><b>${i + 1}. ${esc(u.name || "Bila jina")}</b> <span class="badge ${on ? "b-on" : "b-off"}">${on ? "HAI" : "HAIJAJIUNGA"}</span>
        <small>${esc(u.email || "")}</small>
        <small>Amejiunga: ${fmtDate(u.createdAt?.toMillis?.())} • Hadi: ${on ? fmtDate(u.membershipUntil) : "—"}</small></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn ok" data-add="${esc(u.id)}" type="button">+7 SIKU</button>
        <button class="btn bad" data-rm="${esc(u.id)}" type="button">FUTA UANACHAMA</button>
      </div></div>`;
  }).join("") : '<div class="muted">Bado hakuna aliyejisajili.</div>';

  document.querySelectorAll("[data-add]").forEach(b => b.onclick = () => addDays(b.dataset.add, 7));
  document.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => removeMember(b.dataset.rm));
}

async function addDays(uid, days) {
  const u = users.find(x => x.id === uid);
  const base = Math.max(Date.now(), Number((u && u.membershipUntil) || 0));
  try {
    await updateDoc(doc(db, "users", uid), { membershipUntil: base + days * DAY });
    toast("Imeongezwa siku " + days + ".");
  } catch (e) { toast("KOSA (" + (e.code || "") + "): " + e.message); }
}

async function removeMember(uid) {
  if (!confirm("Ondoa uanachama wa mtumiaji huyu?")) return;
  try {
    await updateDoc(doc(db, "users", uid), { membershipUntil: 0 });
    toast("Uanachama umeondolewa.");
  } catch (e) { toast("KOSA (" + (e.code || "") + "): " + e.message); }
}

/* ---------- Toa bure kwa email ---------- */

$("#gGo").onclick = async () => {
  const email = $("#gEmail").value.trim().toLowerCase();
  const days = Number($("#gDays").value);
  $("#gMsg").textContent = "";
  if (!email) return $("#gMsg").textContent = "❌ Andika email.";
  const u = users.find(x => (x.email || "").toLowerCase() === email);
  if (!u) return $("#gMsg").textContent = "❌ Mtumiaji huyu hajajisajili.";
  const base = Math.max(Date.now(), Number(u.membershipUntil || 0));
  try {
    await updateDoc(doc(db, "users", u.id), { membershipUntil: base + days * DAY });
    $("#gMsg").textContent = "✅ " + email + " amepewa uanachama hadi " + fmtDate(base + days * DAY);
  } catch (e) { $("#gMsg").textContent = "❌ " + (e.code || "") + " " + e.message; }
};

/* ---------- Malipo ya uanachama ---------- */

async function approvePay(id) {
  try {
    const r = await getDoc(doc(db, "paymentRequests", id));
    if (!r.exists()) return;
    const p = r.data();
    const u = users.find(x => x.id === p.uid);
    const base = Math.max(Date.now(), Number((u && u.membershipUntil) || 0));
    await updateDoc(doc(db, "users", p.uid), { membershipUntil: base + Number(p.weeks || 1) * 7 * DAY });
    await updateDoc(doc(db, "paymentRequests", id), { status: "approved", reviewedAt: serverTimestamp() });
    toast("Malipo yamethibitishwa.");
    loadPays();
  } catch (e) { toast("KOSA (" + (e.code || "") + "): " + e.message); }
}

async function rejectPay(id) {
  try {
    await updateDoc(doc(db, "paymentRequests", id), { status: "rejected", reviewedAt: serverTimestamp() });
    toast("Ombi limekataliwa.");
    loadPays();
  } catch (e) { toast("KOSA: " + e.message); }
}

async function loadPays() {
  const box = $("#payList");
  if (!box) return;
  try {
    const snap = await getDocs(query(collection(db, "paymentRequests"), where("kind", "==", "member")));
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => ((b.createdAt?.toMillis?.()) || 0) - ((a.createdAt?.toMillis?.()) || 0));
    box.innerHTML = rows.length ? rows.map(p => `
      <div class="row" style="display:block">
        <b>${esc(p.payerName || "")}</b> — ${p.weeks} wiki • TZS ${Number(p.price || 0).toLocaleString()}
        <small>Simu: ${esc(p.payerPhone || "")} • Muamala: ${esc(p.txn || "")} • ${esc(p.status)}</small>
        <div class="shots">${(p.images || []).map(s => `<img src="${s}" alt="">`).join("")}</div>
        ${p.status === "pending" ? `<div style="display:flex;gap:6px;margin-top:6px">
          <button class="btn ok" data-ap="${esc(p.id)}" type="button">THIBITISHA</button>
          <button class="btn bad" data-rj="${esc(p.id)}" type="button">KATAA</button></div>` : ""}
      </div>`).join("") : '<div class="muted">Hakuna ombi.</div>';
    box.querySelectorAll("[data-ap]").forEach(b => b.onclick = () => approvePay(b.dataset.ap));
    box.querySelectorAll("[data-rj]").forEach(b => b.onclick = () => rejectPay(b.dataset.rj));
  } catch (e) {
    box.innerHTML = "Kosa (" + esc(e.code || "") + "): " + esc(e.message);
  }
}

/* ---------- Weka mod / map ---------- */

function compressImage(file, maxW = 640, q = 0.7) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, maxW / img.width);
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      res(cv.toDataURL("image/jpeg", q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Picha haisomeki.")); };
    img.src = url;
  });
}

$("#mSave").onclick = async () => {
  const title = $("#mTitle").value.trim();
  const url = $("#mUrl").value.trim();
  const f = $("#mImg").files[0];
  if (!title || !/^https?:\/\//.test(url)) return $("#mMsg").textContent = "❌ Weka jina na link ya https.";
  $("#mMsg").textContent = "⏳ Inahifadhi...";
  try {
    const imageUrl = f ? await compressImage(f) : "";
    if (imageUrl.length > 700000) throw new Error("Picha kubwa mno.");
    const ref = await addDoc(collection(db, "mods"), {
      title, type: $("#mType").value, description: $("#mDesc").value.trim(),
      imageUrl, createdAt: serverTimestamp()
    });
    await setDoc(doc(db, "modLinks", ref.id), { url });
    $("#mMsg").textContent = "✅ Imehifadhiwa.";
    $("#mTitle").value = ""; $("#mUrl").value = ""; $("#mDesc").value = ""; $("#mImg").value = "";
  } catch (e) {
    $("#mMsg").textContent = "❌ " + (e.code || "") + " " + e.message;
  }
};
