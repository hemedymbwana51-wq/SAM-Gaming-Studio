// SAM GAMING STUDIO: app.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signOut, signInAnonymously, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, getDoc, addDoc, doc, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_UID, PAY_INFO, WEEK_PRICE } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});

const $ = s => document.querySelector(s);
const DAY = 86400000;
let currentUser = null;
let profile = null;
let mods = [];
let modFilter = "all";
let modsUnsub = null;
let profileUnsub = null;

function esc(s = "") {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function toast(m) {
  const t = $("#toast");
  if (!t) return alert(m);
  t.textContent = m; t.style.display = "block";
  setTimeout(() => { t.style.display = "none"; }, 3500);
}
function isRegistered() { return !!currentUser && !currentUser.isAnonymous; }
function isAdmin() { return isRegistered() && currentUser.uid === ADMIN_UID; }
function untilMs() { return Number((profile && profile.membershipUntil) || 0); }
function isMember() { return isRegistered() && untilMs() > Date.now(); }
function fmtDate(ms) { return ms ? new Date(ms).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"; }
function authErr(e) {
  const map = {
    "auth/invalid-email": "Email haionekani sahihi.",
    "auth/invalid-credential": "Email au nenosiri si sahihi.",
    "auth/wrong-password": "Nenosiri si sahihi.",
    "auth/user-not-found": "Akaunti haipo. Jisajili kwanza.",
    "auth/email-already-in-use": "Email hii tayari imesajiliwa. Ingia badala yake.",
    "auth/weak-password": "Nenosiri ni fupi. Liwe na herufi 6 au zaidi.",
    "auth/network-request-failed": "Hakuna mtandao. Jaribu tena."
  };
  return map[e && e.code] || ("Kuna tatizo: " + ((e && e.message) || ""));
}

/* ---------- Kuingia / kujisajili ---------- */

function showWall(on) {
  document.body.classList.toggle("locked", on);
}

async function register(name, email, pass, msg, btn) {
  if (!name || name.length < 2) return msg.textContent = "❌ Andika jina lako.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg.textContent = "❌ Email haionekani sahihi.";
  if (!pass || pass.length < 6) return msg.textContent = "❌ Nenosiri liwe herufi 6 au zaidi.";
  msg.textContent = "⏳ Subiri, unajisajili...";
  btn.disabled = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name });
    await setDoc(doc(db, "users", cred.user.uid), {
      name, email, membershipUntil: 0, createdAt: serverTimestamp(), lastSeen: serverTimestamp()
    });
    msg.textContent = "✅ Umesajiliwa. Karibu " + name + "!";
  } catch (e) {
    msg.textContent = "❌ " + authErr(e);
  } finally { btn.disabled = false; }
}

async function login(email, pass, msg, btn) {
  if (!email) return msg.textContent = "❌ Andika email.";
  if (!pass) return msg.textContent = "❌ Andika nenosiri.";
  msg.textContent = "⏳ Subiri, unaingia...";
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    msg.textContent = "";
  } catch (e) {
    msg.textContent = "❌ " + authErr(e);
  } finally { btn.disabled = false; }
}

function renderWall(mode) {
  const reg = mode === "register";
  $("#wNameRow").style.display = reg ? "block" : "none";
  $("#wTabReg").classList.toggle("on", reg);
  $("#wTabLogin").classList.toggle("on", !reg);
  $("#wGo").textContent = reg ? "JISAJILI NA UENDELEE" : "INGIA NA UENDELEE";
  $("#wMsg").textContent = "";
}

/* ---------- Mtumiaji na uanachama ---------- */

async function loadUser() {
  if (profileUnsub) { profileUnsub(); profileUnsub = null; }
  profile = null;
  if (!isRegistered()) { showWall(true); renderAll(); return; }
  showWall(false);
  profileUnsub = onSnapshot(doc(db, "users", currentUser.uid), snap => {
    profile = snap.exists() ? snap.data() : { name: currentUser.displayName || "Mteja", membershipUntil: 0 };
    renderAll();
  });
  try {
    await updateDoc(doc(db, "users", currentUser.uid), { lastSeen: serverTimestamp() });
  } catch (e) { /* kimya */ }
}

function renderAll() {
  renderMembership();
  renderMods();
}

function renderMembership() {
  const el = $("#memStatus");
  if (!el) return;
  if (!isRegistered()) { el.textContent = "Haujajiunga"; return; }
  el.textContent = isMember()
    ? "✅ Mwanachama hadi " + fmtDate(untilMs())
    : "🔒 Huna uanachama. Jiunge ili upakue.";
}

/* ---------- Mods na maps ---------- */

function listenMods() {
  if (modsUnsub) modsUnsub();
  modsUnsub = onSnapshot(query(collection(db, "mods"), orderBy("createdAt", "desc"), limit(200)),
    snap => {
      mods = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderMods();
    },
    e => { const b = $("#modList"); if (b) b.innerHTML = "Kosa: " + esc(e.message); }
  );
}

function renderMods() {
  const box = $("#modList");
  if (!box) return;
  const term = ($("#search") ? $("#search").value : "").toLowerCase();
  const list = mods.filter(m =>
    (modFilter === "all" || m.type === modFilter) &&
    (`${m.title} ${m.description}`).toLowerCase().includes(term));
  box.innerHTML = list.length ? list.map(m => `
    <article class="mcard">
      <div class="mimg">${m.imageUrl ? `<img src="${esc(m.imageUrl)}" alt="">` : ""}<span class="tag">${esc(m.type)}</span></div>
      <div class="minfo">
        <h3>${esc(m.title)}</h3>
        <p>${esc(m.description || "")}</p>
        ${isMember()
          ? `<button class="btn" data-dl="${esc(m.id)}" type="button">⬇ DOWNLOAD</button>`
          : `<button class="btn lock" data-join="1" type="button">🔒 JIUNGE KUPAKUA</button>`}
      </div>
    </article>`).join("") : '<div class="muted">Bado hakuna mods/maps.</div>';

  box.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => downloadMod(b.dataset.dl));
  box.querySelectorAll("[data-join]").forEach(b => b.onclick = () => showTab("join"));
}

async function downloadMod(id) {
  if (!isMember()) return showTab("join");
  const w = window.open("", "_blank");
  try {
    const snap = await getDoc(doc(db, "modLinks", id));
    const url = snap.exists() ? snap.data().url : "";
    if (!url) { w && w.close(); return toast("Link haipatikani."); }
    if (w) w.location.href = url; else window.open(url, "_blank");
  } catch (e) {
    w && w.close();
    toast("Huruhusiwa kupakua: " + (e.code || e.message));
  }
}

/* ---------- Jiunge: ombi la malipo ---------- */

async function submitJoin() {
  const weeks = Number($("#jWeeks").value || 1);
  const name = $("#jName").value.trim();
  const phone = $("#jPhone").value.trim();
  const txn = $("#jTxn").value.trim();
  const f = $("#jImg").files[0];
  if (!isRegistered()) return showWall(true);
  if (name.length < 3) return toast("Andika jina kama lilivyo kwenye muamala.");
  if (!/^0\d{9}$/.test(phone)) return toast("Namba ya simu sahihi, mfano 07XXXXXXXX.");
  if (txn.length < 6) return toast("Andika namba ya muamala.");
  if (!f) return toast("Pakia picha ya muamala.");
  const btn = $("#jSend");
  btn.disabled = true; btn.textContent = "INATUMA...";
  try {
    const img = await compressImage(f, 800, 0.7);
    if (img.length > 900000) throw new Error("Picha kubwa mno.");
    await addDoc(collection(db, "paymentRequests"), {
      uid: currentUser.uid, kind: "member", weeks, price: weeks * WEEK_PRICE,
      payerName: name, payerPhone: phone, txn, images: [img],
      status: "pending", createdAt: serverTimestamp()
    });
    toast("Ombi limetumwa. Admin atathibitisha.");
    $("#jTxn").value = ""; $("#jImg").value = "";
  } catch (e) {
    toast("KOSA: " + (e.message || e.code));
  } finally { btn.disabled = false; btn.textContent = "NIMELIPA ✓"; }
}

function compressImage(file, maxW = 800, q = 0.7) {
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

async function loadMyPayments() {
  const box = $("#myPays");
  if (!box || !isRegistered()) return;
  try {
    const snap = await getDocs(query(collection(db, "paymentRequests"), where("uid", "==", currentUser.uid)));
    const rows = snap.docs.map(d => d.data()).sort((a, b) => ((b.createdAt?.toMillis?.()) || 0) - ((a.createdAt?.toMillis?.()) || 0));
    const st = { pending: "⏳ Inasubiri", approved: "✅ Imethibitishwa", rejected: "❌ Imekataliwa" };
    box.innerHTML = rows.length ? rows.map(r => `<div class="row"><span>${r.weeks} wiki • TZS ${Number(r.price).toLocaleString()}</span><b>${st[r.status] || r.status}</b></div>`).join("")
      : '<div class="muted">Hakuna maombi bado.</div>';
  } catch (e) { box.innerHTML = "Kosa: " + esc(e.message); }
}

/* ---------- Tabs ---------- */

function showTab(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "v-" + name));
  document.querySelectorAll(".bnav [data-tab]").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  if (name === "join") {
    const upd = () => { const w = Number($("#jWeeks").value || 1); $("#jAmt").textContent = "TZS " + (w * WEEK_PRICE).toLocaleString(); };
    $("#jWeeks").onchange = upd; upd();
    $("#jPrice").textContent = "TZS " + WEEK_PRICE.toLocaleString() + " kwa wiki";
    $("#jNet").textContent = PAY_INFO.network;
    $("#jNum").textContent = PAY_INFO.number;
    $("#jNm").textContent = PAY_INFO.name;
    loadMyPayments();
  }
  if (name === "more") {
    const b = $("#accBox");
    if (b) b.innerHTML = isRegistered()
      ? `<div class="row"><span>Jina</span><b>${esc((profile && profile.name) || "")}</b></div>
         <div class="row"><span>Email</span><b>${esc(currentUser.email || "")}</b></div>
         <div class="row"><span>Uanachama</span><b>${isMember() ? "Hadi " + fmtDate(untilMs()) : "Hujajiunga"}</b></div>
         <button class="btn" id="logoutBtn2" type="button" style="margin-top:12px">TOKA</button>`
      : "Ingia ili uone akaunti yako.";
    const lo = $("#logoutBtn2");
    if (lo) lo.onclick = () => signOut(auth);
  }
  window.scrollTo(0, 0);
}

/* ---------- Kuanza ---------- */

onAuthStateChanged(auth, async user => {
  currentUser = user;
  if (!user) {
    try { await signInAnonymously(auth); } catch (e) { console.error(e); }
    return;
  }
  await loadUser();
  if (isAdmin()) location.href = "admin.html";
  renderMembership();
});

document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => showTab(b.dataset.tab));
document.querySelectorAll("[data-filter]").forEach(b => b.onclick = () => {
  modFilter = b.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach(x => x.classList.toggle("on", x === b));
  renderMods();
});
if ($("#search")) $("#search").oninput = renderMods;
if ($("#wTabReg")) {
  $("#wTabReg").onclick = () => renderWall("register");
  $("#wTabLogin").onclick = () => renderWall("login");
  $("#wGo").onclick = () => {
    const reg = $("#wNameRow").style.display !== "none";
    const email = $("#wEmail").value.trim(), pass = $("#wPass").value;
    if (reg) register($("#wName").value.trim(), email, pass, $("#wMsg"), $("#wGo"));
    else login(email, pass, $("#wMsg"), $("#wGo"));
  };
}
if ($("#jSend")) $("#jSend").onclick = submitJoin;
if ($("#jWeeks")) $("#jWeeks").onchange = () => {
  const w = Number($("#jWeeks").value || 1);
  $("#jPrice").textContent = "TZS " + (w * WEEK_PRICE).toLocaleString() + " kwa wiki " + w;
};
if ($("#logoutBtn")) $("#logoutBtn").onclick = () => signOut(auth);
renderWall("register");
listenMods();
showTab("home");
