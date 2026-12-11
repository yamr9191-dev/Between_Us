import { firebaseConfig, vapidKey } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  runTransaction,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getMessaging,
  getToken,
  onMessage,
  isSupported
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

const $ = id => document.getElementById(id);

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let myName = localStorage.getItem("bu_name") || "";
let roomId = localStorage.getItem("bu_room") || "";
let soundEnabled = localStorage.getItem("bu_sound") !== "off";

let stopHistory = null;
let stopRoom = null;
let installPrompt = null;
let swRegistrationPromise = null;
let stopPartnerPresence = null;
let presenceTimer = null;
let partnerLastSeen = 0;
let messageSnapshotReady = false;
let incomingBannerTimer = null;

const views = ["loadingView", "setupView", "pairView", "mainView"];

// توليد أيقونة PNG حقيقية 192 و 512 وربطها بالـ Manifest فوراً عشان Chrome يقبلها 100%
function setupDynamicAppIcons() {
  try {
    const makePng = (size) => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");

      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, "#f6dfdc");
      grad.addColorStop(1, "#e5bcc0");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size * 0.36, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 250, 247, 0.85)";
      ctx.fill();

      ctx.fillStyle = "#b9737c";
      ctx.font = `bold ${Math.round(size * 0.42)}px serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("♥", size / 2, size * 0.53);

      return canvas.toDataURL("image/png");
    };

    const icon192 = makePng(192);
    const icon512 = makePng(512);

    const iconLink = document.getElementById("dynamicIcon");
    const appleLink = document.getElementById("dynamicAppleIcon");
    if (iconLink) iconLink.href = icon192;
    if (appleLink) appleLink.href = icon192;

    const baseUrl = new URL("./", window.location.href).href;
    const manifestObj = {
      id: baseUrl,
      name: "Between Us ♡",
      short_name: "Between Us",
      description: "A little place for two.",
      start_url: baseUrl,
      scope: baseUrl,
      display: "standalone",
      orientation: "portrait",
      background_color: "#f8f1eb",
      theme_color: "#f7eee8",
      icons: [
        { src: icon192, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: icon512, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: icon512, sizes: "512x512", type: "image/png", purpose: "maskable" }
      ]
    };

    const blob = new Blob([JSON.stringify(manifestObj)], { type: "application/manifest+json" });
    const manifestUrl = URL.createObjectURL(blob);
    const manifestLink = document.getElementById("dynamicManifest");
    if (manifestLink) manifestLink.href = manifestUrl;
  } catch (e) {
    console.warn("Dynamic icon setup:", e);
  }
}

function showView(id) {
  views.forEach(v => {
    const el = $(v);
    if (el) el.hidden = v !== id;
  });
}

function toast(message) {
  const t = $("toast");
  if (!t) return;
  t.textContent = message;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}

function playSoftChime(type = "receive") {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = type === "receive" ? [523.25, 659.25, 783.99] : [587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.11);

      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.46);
    });
  } catch (e) {
    // تجاهل لو المتصفح منع الصوت قبل التفاعل
  }
}

function burstHearts(x = window.innerWidth / 2, y = window.innerHeight / 2) {
  if (navigator.vibrate) navigator.vibrate(22);
  const symbols = ["♡", "💗", "✧", "♥"];
  for (let i = 0; i < 6; i++) {
    const el = document.createElement("span");
    el.className = "burst-heart";
    el.textContent = symbols[i % symbols.length];
    const offsetX = (Math.random() - 0.5) * 90;
    const offsetY = (Math.random() - 0.5) * 30;
    el.style.left = `${x + offsetX}px`;
    el.style.top = `${y + offsetY}px`;
    el.style.animationDelay = `${i * 0.06}s`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1500);
  }
}

function updateAvatars(nameOne, nameTwo) {
  const av1 = document.querySelector(".avatar-y");
  const av2 = document.querySelector(".avatar-z");
  if (av1 && nameOne) av1.textContent = nameOne.trim().charAt(0).toUpperCase();
  if (av2 && nameTwo) av2.textContent = nameTwo.trim().charAt(0).toUpperCase();
}

function renderDaysCounter(startDateStr) {
  const label = $("daysCounterText");
  if (!label) return;
  if (!startDateStr) {
    label.textContent = "Set our special day";
    return;
  }
  const start = new Date(startDateStr + "T00:00:00");
  if (isNaN(start.getTime())) {
    label.textContent = "Set our special day";
    return;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((today - start) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    label.textContent = `Counting down: ${Math.abs(diffDays)} days`;
  } else if (diffDays === 0) {
    label.textContent = "Day 1 together ♡";
  } else {
    label.textContent = `${diffDays} days together`;
  }
}

function ensureLiveUI() {
  if (!$("liveStatus")) {
    const moodBar = document.querySelector(".mood-bar");
    const anchor = moodBar || document.querySelector(".people-strip");
    if (anchor) {
      const box = document.createElement("div");
      box.id = "liveStatus";
      box.className = "live-status";
      box.innerHTML = '<span class="live-dot"></span><span id="liveStatusText">Waiting for your person…</span>';
      anchor.insertAdjacentElement("afterend", box);
    }
  }

  if (!$("incomingBanner")) {
    const banner = document.createElement("div");
    banner.id = "incomingBanner";
    banner.className = "incoming-banner";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    document.querySelector(".app-shell")?.prepend(banner);
  }
}

function showIncomingBanner(sender, message) {
  ensureLiveUI();
  const banner = $("incomingBanner");
  if (!banner) return;
  banner.textContent = `${sender}: ${message} ♡`;
  banner.classList.add("show");
  burstHearts(window.innerWidth / 2, 120);
  playSoftChime("receive");
  clearTimeout(incomingBannerTimer);
  incomingBannerTimer = setTimeout(() => banner.classList.remove("show"), 6000);
}

function updateLiveStatus() {
  const box = $("liveStatus");
  const label = $("liveStatusText");
  if (!box || !label) return;
  const online = partnerLastSeen && (Date.now() - partnerLastSeen < 35000);
  box.classList.toggle("online", !!online);
  label.textContent = online ? "You are both here now ♡" : "Your person is offline";
}

async function writeMyPresence(online = true) {
  if (!currentUser || !roomId) return;
  try {
    await setDoc(doc(db, "rooms", roomId, "presence", currentUser.uid), {
      online,
      lastSeen: serverTimestamp()
    }, { merge: true });
  } catch (e) {
    console.warn("Presence update failed:", e);
  }
}

function startPresence(room) {
  ensureLiveUI();
  if (presenceTimer) clearInterval(presenceTimer);
  if (stopPartnerPresence) stopPartnerPresence();
  partnerLastSeen = 0;

  const partnerUid = (room.memberUids || []).find(uid => uid !== currentUser.uid);
  if (partnerUid) {
    stopPartnerPresence = onSnapshot(
      doc(db, "rooms", roomId, "presence", partnerUid),
      snap => {
        const data = snap.exists() ? snap.data() : null;
        partnerLastSeen = data?.online && data.lastSeen?.toMillis
          ? data.lastSeen.toMillis()
          : 0;
        updateLiveStatus();
      },
      err => console.warn("Presence listener:", err)
    );
  } else {
    updateLiveStatus();
  }

  writeMyPresence(true);
  presenceTimer = setInterval(() => {
    if (document.visibilityState === "visible") writeMyPresence(true);
    updateLiveStatus();
  }, 12000);

  document.addEventListener("visibilitychange", handlePresenceVisibility);
}

function handlePresenceVisibility() {
  if (document.visibilityState === "visible") writeMyPresence(true);
  updateLiveStatus();
}

function stopPresence() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  if (stopPartnerPresence) stopPartnerPresence();
  stopPartnerPresence = null;
  document.removeEventListener("visibilitychange", handlePresenceVisibility);
}

function status(message, error = false) {
  const el = $("appStatus");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("error", error);
}

function pairStatus(message, error = false) {
  const el = $("pairStatus");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("error", error);
}

function dateText(value) {
  if (!value) return "Just now";
  const d = value.toDate ? value.toDate() : new Date(value);
  return d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function safeText(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function generateInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const random = new Uint32Array(8);
  crypto.getRandomValues(random);
  return Array.from(random).map(n => chars[n % chars.length]).join("");
}

async function boot() {
  setupDynamicAppIcons();
  try {
    onAuthStateChanged(auth, async user => {
      if (!user) return;
      currentUser = user;

      if (!myName) {
        showView("setupView");
        return;
      }

      await saveProfile();

      if (roomId) {
        await enterRoom();
      } else {
        showView("pairView");
      }
    });

    await signInAnonymously(auth);
  } catch (e) {
    console.error(e);
    showView("setupView");
    toast("Connection error. Please refresh.");
  }
}

async function saveProfile() {
  await setDoc(
    doc(db, "users", currentUser.uid),
    { name: myName, updatedAt: serverTimestamp() },
    { merge: true }
  );
  localStorage.setItem("bu_name", myName);
}

$("nameForm").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("displayName").value.trim();
  if (name.length < 2) {
    toast("Enter at least 2 characters.");
    return;
  }
  myName = name;
  await saveProfile();
  showView("pairView");
});

$("createRoomBtn").addEventListener("click", async () => {
  pairStatus("Creating your private space...");
  try {
    const code = generateInviteCode();
    const roomRef = doc(collection(db, "rooms"));
    const inviteRef = doc(db, "inviteCodes", code);
    const batch = writeBatch(db);

    batch.set(roomRef, {
      memberUids: [currentUser.uid],
      names: [myName],
      inviteCode: code,
      createdAt: serverTimestamp()
    });

    batch.set(inviteRef, {
      roomId: roomRef.id,
      createdBy: currentUser.uid,
      createdAt: serverTimestamp()
    });

    await batch.commit();
    roomId = roomRef.id;
    localStorage.setItem("bu_room", roomId);
    $("inviteCode").value = code;
    toast("Your space is ready ♡");
    pairStatus("Your invitation code: " + code);
    await enterRoom();
  } catch (e) {
    console.error("CREATE ROOM ERROR:", e);
    pairStatus(errorMessage(e), true);
  }
});

$("joinForm").addEventListener("submit", async e => {
  e.preventDefault();
  const code = $("inviteCode").value.trim().toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(code)) {
    pairStatus("Enter the correct 8-character code.", true);
    return;
  }

  pairStatus("Joining your space...");
  try {
    const inviteRef = doc(db, "inviteCodes", code);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      pairStatus("Invitation code not found.", true);
      return;
    }

    const targetRoomId = inviteSnap.data().roomId;
    const targetRoomRef = doc(db, "rooms", targetRoomId);

    await runTransaction(db, async transaction => {
      const roomSnap = await transaction.get(targetRoomRef);
      if (!roomSnap.exists()) throw new Error("This space no longer exists.");
      const room = roomSnap.data();
      if (room.memberUids.includes(currentUser.uid)) return;
      if (room.memberUids.length >= 2) throw new Error("This space already has two people.");

      transaction.update(targetRoomRef, {
        memberUids: [...room.memberUids, currentUser.uid],
        names: [...(room.names || []), myName]
      });
    });

    roomId = targetRoomId;
    localStorage.setItem("bu_room", roomId);
    toast("You're connected ♡");
    await enterRoom();
  } catch (e) {
    console.error("JOIN ROOM ERROR:", e);
    pairStatus(errorMessage(e), true);
  }
});

function errorMessage(e) {
  if (e.message?.includes("two people")) return "This space already has two people.";
  if (e.message?.includes("no longer exists")) return "This space no longer exists.";
  if (e.code === "permission-denied") return "Permission denied. Check Firestore Rules.";
  return e.message || "Something went wrong. Please try again.";
}

function syncRoomUI(r) {
  const names = r.names || [];
  const moods = r.moods || {};
  const mine = (r.memberUids || []).indexOf(currentUser.uid);
  const partnerUid = (r.memberUids || []).find(uid => uid !== currentUser.uid);

  const name1 = names[mine] || myName;
  const name2 = names[1 - mine] || "Waiting for your person";

  $("personOne").textContent = name1;
  $("personTwo").textContent = name2;
  updateAvatars(name1, name2);

  const myMood = moods[currentUser.uid] || "right here";
  const partnerMood = partnerUid && moods[partnerUid] ? moods[partnerUid] : "always close";
  if ($("moodOne")) $("moodOne").textContent = myMood;
  if ($("moodTwo")) $("moodTwo").textContent = partnerMood;

  document.querySelectorAll(".mood-chip").forEach(chip => {
    chip.classList.toggle("active", chip.dataset.mood === moods[currentUser.uid]);
  });

  renderDaysCounter(r.startDate);
  if ($("specialDateInput") && r.startDate) {
    $("specialDateInput").value = r.startDate;
  }
}

async function enterRoom() {
  try {
    const snap = await getDoc(doc(db, "rooms", roomId));
    if (!snap.exists() || !snap.data().memberUids?.includes(currentUser.uid)) {
      roomId = "";
      localStorage.removeItem("bu_room");
      showView("pairView");
      return;
    }

    const room = snap.data();
    $("roomInviteCode").textContent = room.inviteCode || "Private Space";
    $("helloTitle").innerHTML = `Hello, ${safeText(myName)} <span>♡</span>`;
    $("lastActivity").textContent = "Your story starts with the first note.";
    syncRoomUI(room);

    showView("mainView");

    if (stopHistory) stopHistory();
    if (stopRoom) stopRoom();
    stopPresence();

    startPresence(room);
    messageSnapshotReady = false;

    const q = query(
      collection(db, "rooms", roomId, "messages"),
      orderBy("createdAt", "desc"),
      limit(60)
    );

    stopHistory = onSnapshot(q, snapshot => {
      const messages = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      renderHistory(messages);

      if (messageSnapshotReady) {
        snapshot.docChanges().forEach(change => {
          if (change.type !== "added") return;
          const incoming = change.doc.data();
          if (incoming.senderUid && incoming.senderUid !== currentUser.uid) {
            showIncomingBanner(incoming.senderName || "Your person", incoming.text || "A little note arrived");
          }
        });
      } else {
        messageSnapshotReady = true;
      }

      if (messages.length) {
        const m = messages[0];
        $("lastActivity").textContent = `${m.senderName}: ${m.text} · ${dateText(m.createdAt)}`;
      }
    }, err => {
      console.error(err);
      status("Couldn't load history.", true);
    });

    stopRoom = onSnapshot(doc(db, "rooms", roomId), s => {
      if (!s.exists()) return;
      const r = s.data();
      const partnerUid = (r.memberUids || []).find(uid => uid !== currentUser.uid);

      if (partnerUid && !stopPartnerPresence) startPresence(r);
      if (!partnerUid) {
        if (stopPartnerPresence) stopPartnerPresence();
        stopPartnerPresence = null;
        partnerLastSeen = 0;
        updateLiveStatus();
      }

      syncRoomUI(r);
    });

    await setupMessaging();
  } catch (e) {
    console.error(e);
    status("Couldn't open your space. Refresh and try again.", true);
  }
}

function renderHistory(messages) {
  $("messageCount").textContent = `${messages.length} notes`;
  const list = $("historyList");

  if (!messages.length) {
    list.innerHTML = '<div class="empty-state">Your little notes will live here. ♡</div>';
    return;
  }

  list.innerHTML = messages.map(m => `
    <article class="history-item">
      <span class="history-dot"></span>
      <div class="history-content">
        <b>${safeText(m.senderName || "Someone")}</b>
        <p>${safeText(m.text)}</p>
        <time>${dateText(m.createdAt)}</time>
      </div>
    </article>
  `).join("");
}

async function sendNote(textValue, event = null) {
  const value = String(textValue || "").trim();
  if (!value || value.length > 180) return;

  if (event) {
    const rect = event.currentTarget.getBoundingClientRect();
    burstHearts(rect.left + rect.width / 2, rect.top);
  } else {
    burstHearts();
  }
  playSoftChime("send");

  try {
    await addDoc(collection(db, "rooms", roomId, "messages"), {
      senderUid: currentUser.uid,
      senderName: myName,
      text: value,
      createdAt: serverTimestamp()
    });
    toast("Your little note was sent ♡");
  } catch (e) {
    console.error(e);
    toast("Couldn't send. Check your connection.");
  }
}

document.querySelectorAll(".message-button").forEach(btn => {
  btn.addEventListener("click", e => sendNote(btn.dataset.message, e));
});

$("customMessageForm").addEventListener("submit", e => {
  e.preventDefault();
  const input = $("customMessage");
  const value = input.value;
  input.value = "";
  sendNote(value);
});

document.querySelectorAll(".mood-chip").forEach(chip => {
  chip.addEventListener("click", async () => {
    if (!roomId || !currentUser) return;
    const selectedMood = chip.dataset.mood;
    try {
      await runTransaction(db, async transaction => {
        const roomRef = doc(db, "rooms", roomId);
        const snap = await transaction.get(roomRef);
        if (!snap.exists()) return;
        const currentMoods = snap.data().moods || {};
        const nextMood = currentMoods[currentUser.uid] === selectedMood ? "" : selectedMood;
        transaction.update(roomRef, {
          moods: { ...currentMoods, [currentUser.uid]: nextMood }
        });
      });
      if (navigator.vibrate) navigator.vibrate(15);
    } catch (e) {
      console.warn("Mood update failed:", e);
      toast("Couldn't update mood. Update Firestore Rules.");
    }
  });
});

if ($("daysBadge") && $("specialDateInput")) {
  $("daysBadge").addEventListener("click", () => {
    const picker = $("specialDateInput");
    if (picker.showPicker) {
      picker.showPicker();
    } else {
      picker.hidden = false;
      picker.focus();
      picker.click();
    }
  });

  $("specialDateInput").addEventListener("change", async e => {
    const chosen = e.target.value;
    e.target.hidden = true;
    if (!chosen || !roomId) return;
    try {
      await runTransaction(db, async transaction => {
        const roomRef = doc(db, "rooms", roomId);
        const snap = await transaction.get(roomRef);
        if (!snap.exists()) return;
        transaction.update(roomRef, { startDate: chosen });
      });
      toast("Special day saved ♡");
    } catch (err) {
      console.warn("Start date update failed:", err);
      toast("Couldn't save date. Update Firestore Rules.");
    }
  });
}

if ($("soundToggleBtn")) {
  const updateSoundLabel = () => {
    $("soundToggleBtn").textContent = soundEnabled ? "Sound effects: On 🔔" : "Sound effects: Off 🔕";
  };
  updateSoundLabel();
  $("soundToggleBtn").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    localStorage.setItem("bu_sound", soundEnabled ? "on" : "off");
    updateSoundLabel();
    if (soundEnabled) playSoftChime("send");
  });
}

async function setupMessaging() {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    $("notificationBtn").textContent = "Notifications aren't supported here";
    return;
  }

  try {
    const supported = await isSupported();
    if (!supported) return;

    const registration = await (
      swRegistrationPromise ||
      (swRegistrationPromise = navigator.serviceWorker.register("./sw.js"))
    );

    const messaging = getMessaging(app);
    onMessage(messaging, payload => {
      toast(payload.notification?.body || payload.data?.body || "A little note arrived ♡");
    });

    if (Notification.permission === "granted") {
      await registerPush(messaging, registration);
    }

    $("notificationBtn").onclick = async () => {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Please allow notifications.");
        return;
      }
      await registerPush(messaging, registration);
    };
  } catch (e) {
    console.warn(e);
    $("notificationBtn").textContent = "Tap to retry notifications";
    $("notificationBtn").onclick = setupMessaging;
  }
}

async function registerPush(messaging, registration) {
  try {
    const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
    if (token) {
      await setDoc(
        doc(db, "users", currentUser.uid),
        { name: myName, fcmToken: token, updatedAt: serverTimestamp() },
        { merge: true }
      );
      $("notificationBtn").textContent = "Notifications are on ✓";
      toast("Notifications are ready ♡");
    }
  } catch (e) {
    console.error(e);
    toast("Notification setup failed.");
  }
}

async function copyInviteCode() {
  try {
    const r = await getDoc(doc(db, "rooms", roomId));
    const code = r.data()?.inviteCode;
    if (code) {
      await navigator.clipboard.writeText(code);
      $("shareCodeBtn").textContent = "Copied ✓";
      setTimeout(() => { $("shareCodeBtn").textContent = "Copy invite code"; }, 2000);
      toast("Invite code copied.");
    }
  } catch (e) {
    toast("Couldn't copy the code.");
  }
}

$("copyCodeBtn").addEventListener("click", copyInviteCode);
$("shareCodeBtn").addEventListener("click", copyInviteCode);
$("roomInviteCode").addEventListener("click", copyInviteCode);

$("changeNameBtn").addEventListener("click", async () => {
  const next = prompt("What name should appear?", myName);
  if (!next || next.trim().length < 2) return;

  myName = next.trim().slice(0, 24);
  await saveProfile();

  if (roomId && currentUser) {
    try {
      await runTransaction(db, async transaction => {
        const roomRef = doc(db, "rooms", roomId);
        const snap = await transaction.get(roomRef);
        if (!snap.exists()) return;
        const room = snap.data();
        const idx = (room.memberUids || []).indexOf(currentUser.uid);
        if (idx >= 0) {
          const nextNames = [...(room.names || [])];
          nextNames[idx] = myName;
          transaction.update(roomRef, { names: nextNames });
        }
      });
    } catch (e) {
      console.warn("Room name sync failed:", e);
    }
  }

  $("helloTitle").innerHTML = `Hello, ${safeText(myName)} <span>♡</span>`;
  toast("Name updated ♡");
});

function createLogoutButton() {
  const container = document.querySelector(".bottom-tools");
  const button = document.createElement("button");
  button.className = "text-button";
  button.textContent = "Log out";
  button.style.color = "#b85b70";

  button.addEventListener("click", async () => {
    const confirmed = confirm("Are you sure you want to log out? This will free your place in the room.");
    if (!confirmed) return;

    try {
      if (roomId && currentUser) {
        await runTransaction(db, async transaction => {
          const roomRef = doc(db, "rooms", roomId);
          const snap = await transaction.get(roomRef);
          if (!snap.exists()) return;
          const room = snap.data();
          const index = (room.memberUids || []).indexOf(currentUser.uid);
          if (index < 0) return;
          const nextUids = room.memberUids.filter((_, i) => i !== index);
          const nextNames = (room.names || []).filter((_, i) => i !== index);
          transaction.update(roomRef, { memberUids: nextUids, names: nextNames });
        });
        await deleteDoc(doc(db, "rooms", roomId, "presence", currentUser.uid)).catch(() => {});
      }
    } catch (e) {
      console.error("LOGOUT ROOM CLEANUP ERROR:", e);
      toast("Couldn't safely leave the room. Please try again.");
      return;
    }

    stopPresence();
    localStorage.removeItem("bu_name");
    localStorage.removeItem("bu_room");
    myName = "";
    roomId = "";
    if (stopHistory) stopHistory();
    if (stopRoom) stopRoom();
    await signOut(auth);
    location.reload();
  });

  container.appendChild(button);
}

createLogoutButton();

window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  installPrompt = e;
  $("installBtn").hidden = false;
});

$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});

window.addEventListener("pagehide", () => {
  writeMyPresence(false);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(console.warn);
  });
}

boot();
