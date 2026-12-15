// SAM app.js v9 - magemu, usajili, profile, chat (kamili)

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  signInAnonymously,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  getDocs,
  addDoc,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  onSnapshot,
  increment,
  deleteField,
  limit
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  firebaseConfig,
  ADMIN_UID,
  PAYMENT_NUMBER
} from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
window.__samReady = true;
const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(e => console.error("persistence:", e));
// Hifadhi ya ndani: uthibitisho unahifadhiwa ukiwa offline na kutumwa intaneti ikirudi
let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (e) {
  console.warn("Hifadhi ya ndani haipatikani, inatumia mtandao tu:", e);
  db = getFirestore(app);
}


// Taarifa za malipo zinazoonyeshwa kwa mteja. BADILISHA hapa.
const PAY_INFO = {
  network: "Halotel",
  number: PAYMENT_NUMBER,
  name: "Dominick Kabaga"
};

const $ = s => document.querySelector(s);

// Ada ya kuweka duka (TZS). Badilisha hapa.
const STORE_FEE = 3000;
const TOKEN_PRICE = 500; // tokeni zinazohitajika kufungua game ya kulipia (mara moja kwa akaunti)

// Direct Link ya Adsterra: tangazo linalofunguka kabla ya download. Acha tupu kama hutaki.
const AD_DIRECT_URL = "";

// ---- Token na balance: badilisha hapa. Kanuni za Firestore (firestore.rules) lazima zilingane. ----
const TOKEN_SIGNUP = 10;    // token za kujisajili
const TOKEN_DAILY = 2;      // token za kudai kila siku (mara moja kwa siku)
const TOKEN_PER_VIEW = 1;   // token ya mtazamaji kwa kila game analoliangalia
const ADMIN_PER_VIEW = 1000;   // TZS kwa kila mtu anayeangalia game (mara moja kwa game)
const ADMIN_PER_SIGNUP = 1000; // TZS kwa kila mtu anayejisajili
const ADMIN_PER_DAY = 1000;    // TZS kwa kila mtu aliyesajiliwa anayeingia kwenye website kila siku


let profileUnsub = null;
let walletUnsub = null;
let walletBal = 0;
let walletView = 0;
let walletDl = 0;
let walletSignup = 0;
let walletDaily = 0;
let chatMode = "group";
let privateUnsub = null;

let currentUser = null;
let profile = null;
let games = [];
let activeFilter = "all";
let gamesUnsub = null;
let userChatUnsub = null;
let adminUnsubs = [];
let threadUnsub = null;

/* ---------- Misaada ---------- */

function toast(message) {
  const t = $("#toast");
  if (!t) {
    alert(message);
    return;
  }
  t.textContent = message;
  t.style.display = "block";
  setTimeout(() => { t.style.display = "none"; }, 3000);
}

function esc(s = "") {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function money(n) {
  return "TZS " + Number(n || 0).toLocaleString();
}

function isAdmin() {
  return !!currentUser && currentUser.uid === ADMIN_UID && !currentUser.isAnonymous;
}

function isRegistered() {
  return !!currentUser && !currentUser.isAnonymous;
}

function authErrorText(e) {
  const code = e && e.code ? e.code : "";
  const map = {
    "auth/email-already-in-use": "Email hii tayari imesajiliwa. Bonyeza INGIA badala yake.",
    "auth/invalid-email": "Email haionekani sahihi. Mfano: jina@gmail.com.",
    "auth/weak-password": "Nenosiri ni dhaifu. Tumia herufi 6 au zaidi.",
    "auth/invalid-credential": "Email au nenosiri si sahihi. Angalia tena.",
    "auth/wrong-password": "Nenosiri si sahihi. Angalia tena.",
    "auth/user-not-found": "Akaunti hii haipo. Jisajili kwanza.",
    "auth/too-many-requests": "Umejaribu mara nyingi. Subiri dakika chache kisha ujaribu tena.",
    "auth/network-request-failed": "Hakuna mtandao. Angalia intaneti yako kisha ujaribu tena.",
    "auth/operation-not-allowed": "Usajili wa email haujawashwa kwenye Firebase (Authentication → Sign-in method)."
  };
  return map[code] || ("Kuna tatizo: " + ((e && e.message) || "jaribu tena."));
}

function fmtDate(ts) {
  try {
    const d = ts && ts.toDate ? ts.toDate() : null;
    return d
      ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : "";
  } catch (e) {
    return "";
  }
}

/* ---------- Mitindo ya chat na profile (inaingizwa na JS, inafanya kazi kwenye kurasa zote) ---------- */

function injectStyles() {
  if (!$("#isAdminPage")) return; // website inatumia index.html tu
  if (document.getElementById("medico-extra-style")) return;
  const s = document.createElement("style");
  s.id = "medico-extra-style";
  s.textContent = `
    .msgs{height:55vh;max-height:430px;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px;background:rgba(7,2,26,.6);border:1px solid rgba(25,211,255,.25);border-radius:12px}
    .bub{max-width:80%;padding:8px 11px;border-radius:12px;font-size:.84rem;line-height:1.4;word-wrap:break-word;white-space:pre-wrap;align-self:flex-start;background:#1a0f40;color:#f5f7fb;border:1px solid rgba(154,147,201,.25)}
    .bub.me{align-self:flex-end;background:linear-gradient(90deg,#19d3ff,#4d6bff);color:#0d1330;border:0}
    .bub small{display:block;font-size:.6rem;letter-spacing:.08em;opacity:.85;margin-bottom:2px;font-weight:800}
    .chatform{display:flex;gap:8px;margin-top:10px;align-items:center}
    .chatform input{flex:1;margin:0!important}
    .chatform .primary{width:auto;margin:0;padding:10px 14px;white-space:nowrap}
    .threads{display:flex;flex-direction:column;gap:8px;margin:8px 0 12px;max-height:260px;overflow:auto}
    .thread-item{position:relative;text-align:left;background:rgba(255,255,255,.04);color:#f5f7fb;border:1px solid rgba(25,211,255,.25);border-radius:10px;padding:10px 12px;font-family:inherit;font-size:.8rem}
    .thread-item strong{display:block;font-size:.88rem;color:#fff}
    .thread-item small{display:block;color:#9a93c9;font-size:.72rem;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:40px}
    .thread-item:hover{border-color:#8be9ff}
    .unread{position:absolute;right:10px;top:10px;background:#8be9ff;color:#fff;border-radius:99px;padding:2px 7px;font-size:.66rem;font-weight:900}
    .pcard{background:rgba(20,10,55,.78);border:1px solid rgba(25,211,255,.25);border-radius:14px;padding:18px;max-width:520px;margin:0 auto}
    .pcard label{display:block;font-size:.72rem;color:#19d3ff;margin-top:10px}
    .pcard input{width:100%;padding:10px;margin:5px 0 8px;background:#08031d;color:#f5f7fb;border:1px solid rgba(25,211,255,.3);border-radius:8px;font-size:.85rem}
    .muted{color:#9a93c9;font-size:.8rem}
    .loginmsg{margin-top:10px;font-size:.8rem;color:#ffb3d9;min-height:1em}
    .paybox{padding:12px;margin:12px 0;background:rgba(25,211,255,.08);border:1px dashed #19d3ff;border-radius:12px;font-size:.84rem;line-height:1.5}
    .paytable{background:rgba(7,2,26,.6);border:1px solid rgba(25,211,255,.3);border-radius:14px;padding:6px 14px;margin:12px 0}
    .payrow{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:.86rem}
    .payrow:last-child{border-bottom:0}
    .payrow span{color:#9a93c9}
    .payrow b{color:#ff8aa8;font-family:ui-monospace,Menlo,Consolas,monospace;text-align:right}
    .contactrow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:14px 0;padding:12px;border:1px solid rgba(25,211,255,.3);border-radius:14px;background:rgba(7,2,26,.5)}
    .contactrow>span{flex:1 1 100%;color:#9a93c9;font-size:.76rem}
    .pill{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:99px;border:1px solid #8be9ff;color:#ff8aa8;font-weight:800;font-size:.76rem;text-decoration:none;background:none}
    .pill.wa{border-color:#25d366;color:#7ef0a6}
    .btnrow{display:grid;grid-template-columns:1fr 1.4fr;gap:10px;margin-top:6px}
    .btnrow button{padding:13px;border-radius:12px;font-weight:900;font-size:.9rem;border:0}
    .btnrow .secondary{background:#1a2a41;color:#f5f7fb;border:1px solid rgba(154,147,201,.4)}
    .btnrow .primary{background:linear-gradient(90deg,#19d3ff,#4d6bff);color:#0d1330}
    .btnrow .primary:disabled{opacity:.6}
    .shots{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
    .shots img{width:140px;max-width:100%;border-radius:10px;border:1px solid rgba(25,211,255,.3)}
    .modal-card .primary{width:100%}
    .modal-card label{display:block;margin-top:12px;color:#19d3ff;font-size:.76rem;font-weight:700}
    .modal-card input[type=file]{padding:8px;font-size:.8rem}
  `;
  document.head.appendChild(s);
}

/* ---------- Kuingia / kutoka / akaunti ---------- */

onAuthStateChanged(auth, async user => {
  currentUser = user;
  if (user && !user.isAnonymous && !$("#isAdminPage")) {
    document.body.classList.remove("locked");
  }

  if (!user && !$("#isAdminPage")) {
    try {
      await signInAnonymously(auth);
    } catch (e) {
      console.error("signInAnonymously:", e.code, e.message);
    }
  }

  await loadGames();
  await loadProfile();

  if (isAdmin() && $("#isAdminPage")) {
    adminDashboard();
  }
});

async function loadProfile() {
  if (profileUnsub) {
    profileUnsub();
    profileUnsub = null;
  }
  profile = null;

  if (isRegistered()) {
    await ensureUserDoc();
    profileUnsub = onSnapshot(doc(db, "users", currentUser.uid),
      snap => {
        profile = snap.exists()
          ? snap.data()
          : { name: currentUser.displayName || "", email: currentUser.email || "" };
        renderProfile();
        renderToken();
        checkDailyVisit();
        renderCoin();
        autoDaily();
        renderBell();
        syncBoard();
      },
      e => console.error("profile:", e)
    );
  }

  if (isAdmin()) startWallet(); else stopWallet();

  if (isRegistered()) startNotifications(); else stopNotifications();
  if (isRegistered()) startHeartbeat(); else stopHeartbeat();
  if (isRegistered()) startFavs(); else stopFavs();
  if (isRegistered()) startOwned(); else stopOwned();

  if (!$("#isAdminPage")) {
    if (isRegistered()) {
      hideWall();
      if (!isAdmin() && window.medicoShowAd) window.medicoShowAd();
    } else {
      showWall();
    }
  }

  renderProfile();
  renderCoin();
  applyRoleNav();
  renderGames();

  if ($("#view-chat") && $("#view-chat").classList.contains("active")) {
    startUserChat();
  }
}



function openAuth(mode = "login") {
  const m = $("#authModal");
  if (!m) return;
  m.classList.remove("hidden");
  renderAuth(mode);
}

function renderAuth(mode) {
  const form = $("#authForm");
  if (!form) return;

  $("#tabLogin").classList.toggle("on", mode === "login");
  $("#tabReg").classList.toggle("on", mode === "register");
  $("#tabLogin").onclick = () => renderAuth("login");
  $("#tabReg").onclick = () => renderAuth("register");

  form.innerHTML = `
    ${mode === "register" ? `
      <label>Jina</label>
      <input id="aName" placeholder="Jina lako">
    ` : ""}
    <label>Email</label>
    <input id="aEmail" type="email" placeholder="mfano@gmail.com" autocomplete="email">
    <label>Nenosiri (angalau herufi 6)</label>
    <input id="aPass" type="password" placeholder="••••••" autocomplete="${mode === "register" ? "new-password" : "current-password"}">
    <button class="primary" id="aGo" type="button">${mode === "register" ? "JISAJILI" : "INGIA"}</button>
    <div id="aMsg" class="loginmsg"></div>
  `;

  $("#aGo").onclick = () => (mode === "register" ? doRegister() : doLogin());
}

async function logout() {
  try {
    await signOut(auth);
    toast("Umetoka.");
    showView("home");
  } catch (e) {
    toast("KOSA: " + e.message);
  }
}

/* ---------- Views (Home / Chat / Profile) ---------- */

function showView(name) {
  const cur = document.querySelector(".view.active");
  if (cur && cur.id === "view-chat" && name !== "chat") { stopGroup(); stopPrivate(); }
  if (cur && cur.id === "view-store" && name !== "store") stopStore();

  document.querySelectorAll(".view").forEach(v => {
    v.classList.toggle("active", v.id === "view-" + name);
  });
  document.querySelectorAll(".bnav [data-view]").forEach(b => {
    b.classList.toggle("on", b.dataset.view === name);
  });

  if (name === "chat") { setChatSeen(); clearChatNew(); startUserChat(); }
  if (name === "store") startStore();
  if (name === "profile") renderProfile();
  window.scrollTo(0, 0);
}

function renderProfile() {
  const box = $("#profileBox");
  if (!box) return;

  if (!isRegistered()) {
    box.innerHTML = `
      <div class="pcard2 pguest">
        <div class="pavatar">MD</div>
        <div class="pname">Haujaingia</div>
        <p class="pmuted">Jisajili au ingia ili uone profile yako.</p>
        <button class="pbtn" id="pAuth" type="button">INGIA / JISAJILI</button>
      </div>`;
    $("#pAuth").onclick = () => openAuth("register");
    return;
  }

  const name = (profile && profile.name) || currentUser.displayName || "Mteja";
  const email = currentUser.email || "";
  const tokens = Number((profile && profile.tokens) || 0);
  const streak = Number((profile && profile.streak) || 0);
  const since = profile && profile.createdAt ? fmtMonthYear(profile.createdAt) : "—";
  const initials = (name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("") || "MD").toUpperCase();

  box.innerHTML = `
    <div class="pheader">
      <button class="pback" id="pBack" type="button" aria-label="Rudi">←</button>
      <div><b>Profile Yangu</b><small>Akaunti yako SAM GAMING STUDIO</small></div>
    </div>

    <div class="phero">
      <div class="pavatar">${esc(initials)}</div>
      <div class="pinfo">
        <div class="pname">${esc(name)}</div>
        <div class="pmail">${esc(email)}</div>
        <div class="pmeta">Tanzania</div>
      </div>
    </div>

    <div class="pchips">
      <button class="pchip on" data-jump="pSum" type="button">📊 Muhtasari</button>
      <button class="pchip" data-jump="pAcc" type="button">👤 Akaunti</button>
      <button class="pchip" data-jump="pOmba" type="button">🎮 Omba Game</button>
    </div>

    <div class="pcard2" id="pSum">
      <h3>📊 Takwimu Zangu</h3>
      <div class="pstats">
        <div class="pstat">
          <div class="pn">🪙 ${tokens.toLocaleString()}</div>
          <div class="pl">Tokeni zako</div>
        </div>
        <div class="pstat">
          <div class="pn">🔥 ${streak}</div>
          <div class="pl">Siku mfululizo</div>
          <button class="pmini" id="pDaily" type="button">DAI ZAWADI</button>
        </div>
      </div>
    </div>

    <div class="pcard2" id="pAcc">
      <div class="pcardhead">
        <h3>👤 Akaunti</h3>
        <button class="pedit" id="pSave" type="button">✏️ HIFADHI</button>
      </div>
      <label>Jina</label>
      <input id="pName" value="${esc(name)}">
      <div class="prow"><span>🌍 Taifa</span><b>Tanzania</b></div>
      <div class="prow"><span>✉️ Email</span><b>${esc(email)}</b></div>
      <div class="prow"><span>📅 Mwanachama tangu</span><b>${esc(since)}</b></div>
      <button class="plogout" id="pLogout" type="button">TOKA</button>
    </div>

    <div class="pcard2" id="pHist">
      <h3>📜 Historia Yangu</h3>
      <div id="histBox" class="muted">Inapakia...</div>
    </div>

    <div class="pcard2" id="pBoard">
      <h3>🏆 Walioongoza</h3>
      <div id="boardBox" class="muted">Inapakia...</div>
    </div>

    <div class="pcard2" id="pFavs">
      <h3>❤️ Vipendwa vyangu</h3>
      <div id="favBox" class="muted">Inapakia...</div>
    </div>

    <div class="pcard2" id="pOmba">
      <h3>🎮 Omba Game Unayoitaka</h3>
      <p class="pmuted">Tuambie game gani uone ikiwekwa hapa</p>
      <input id="omName" placeholder="Jina la game, mfano: GTA V">
      <button class="pbtn" id="omSend" type="button">TUMA OMBI</button>
    </div>
  `;

  $("#pBack").onclick = () => showView("home");
  $("#pSave").onclick = saveProfileName;
  $("#pDaily").onclick = openDaily;
  $("#pLogout").onclick = logout;
  $("#omSend").onclick = sendGameRequest;
  loadBoard();
  loadFavs();
  loadHistory();
  box.querySelectorAll("[data-jump]").forEach(b => {
    b.onclick = () => {
      box.querySelectorAll(".pchip").forEach(x => x.classList.remove("on"));
      b.classList.add("on");
      const target = document.getElementById(b.dataset.jump);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });
}

async function saveProfileName() {
  const name = $("#pName").value.trim();
  if (!name) return toast("Weka jina lako.");

  try {
    await setDoc(doc(db, "users", currentUser.uid), {
      name,
      email: currentUser.email || "",
      updatedAt: serverTimestamp()
    }, { merge: true });
    profile = { ...(profile || {}), name };
    toast("Jina limehifadhiwa.");
  } catch (e) {
    toast("KOSA: " + e.message);
  }
}

/* ---------- Chat: ujumbe ---------- */

function renderMessages(box, msgs, role) {
  if (!box) return;
  box.innerHTML = msgs.length
    ? msgs.map(m => {
        const mine = m.from === role;
        const label = m.from === "admin" ? "Admin" : (m.name || "Mteja");
        return `<div class="bub ${mine ? "me" : ""}"><small>${esc(label)}</small>${esc(m.text)}</div>`;
      }).join("")
    : '<div class="muted">Hakuna ujumbe bado.</div>';
  box.scrollTop = box.scrollHeight;
}

function stopUserChat() {
  if (userChatUnsub) {
    userChatUnsub();
    userChatUnsub = null;
  }
}





/* ---------- Magemu (home) ---------- */

function loadGames() {
  try {
    if (gamesUnsub) gamesUnsub();

    gamesInit = false;
    gamesUnsub = onSnapshot(collection(db, "games"), snap => {
      if (gamesInit) {
        snap.docChanges().forEach(c => {
          if (c.type === "added" && !c.doc.metadata.hasPendingWrites) {
            playPing();
            toast("🎮 Mpya imepostiwa: " + (c.doc.data().title || ""));
          }
        });
      }
      gamesInit = true;
      games = snap.docs.map(d => ({
        id: d.id,
        ...d.data()
      }));

      renderGames();

      if (isAdmin() && $("#adminGameList")) {
        renderAdminGameList();
      }
    }, e => {
      console.error("games snapshot:", e);
      if ($("#gameGrid")) {
        $("#gameGrid").innerHTML = "Imeshindikana kupakia magemu.";
      }
    });
  } catch (e) {
    console.error(e);
  }
}



async function shareGame(id) {
  const g = games.find(x => x.id === id);
  if (!g) return;
  const data = {
    title: g.title,
    text: g.title + " - SAM GAMING STUDIO",
    url: location.href.split("#")[0]
  };
  try {
    if (navigator.share) {
      await navigator.share(data);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(data.url);
      toast("Link imenakiliwa.");
    }
  } catch (e) {
    /* mtumiaji amefunga dirisha la share */
  }
}

let payUnsubs = [];
let payState = { owned: false, status: null };
let payGameId = null;

function stopPayListeners() {
  payUnsubs.forEach(u => { if (u) u(); });
  payUnsubs = [];
}

function intlPhone(n) {
  return "+255" + String(n).replace(/^0/, "");
}

function showGame(id) {
  const g = games.find(x => x.id === id);
  if (!g) return;

  stopPayListeners();
  payGameId = g.id;
  markViewed(g.id);
  payState = { owned: false, status: null };
  $("#gameModal").classList.remove("hidden");

  if (!g.paid) {
    $("#gameDetails").innerHTML = `
      <h2>${esc(g.title)}</h2>
      <p>${esc(g.description || "")}</p>
      <div class="paybox">Gemu hili ni bure.</div>
      ${gameLinksHTML(g)}`;
    bindGameActions(g);
    return;
  }

  if (!isRe
