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

let stopHistory = null;
let stopRoom = null;
let installPrompt = null;
let swRegistrationPromise = null;
let stopPartnerPresence = null;
let presenceTimer = null;
let partnerLastSeen = 0;
let messageSnapshotReady = false;
let incomingBannerTimer = null;

const views = [
  "loadingView",
  "setupView",
  "pairView",
  "mainView"
];


function showView(id) {
  views.forEach(v => {
    $(v).hidden = v !== id;
  });
}


function toast(message) {
  const t = $("toast");
  t.textContent = message;
  t.classList.add("show");

  setTimeout(() => {
    t.classList.remove("show");
  }, 2600);
}


function ensureLiveUI() {
  if (!$('liveStatus')) {
    const strip = document.querySelector('.people-strip');
    const box = document.createElement('div');
    box.id = 'liveStatus';
    box.className = 'live-status';
    box.innerHTML = '<span class="live-dot"></span><span id="liveStatusText">Waiting for your person…</span>';
    strip.insertAdjacentElement('afterend', box);
  }

  if (!$('incomingBanner')) {
    const banner = document.createElement('div');
    banner.id = 'incomingBanner';
    banner.className = 'incoming-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    document.querySelector('.app-shell').prepend(banner);
  }

  if (!$('betweenUsLiveStyles')) {
    const style = document.createElement('style');
    style.id = 'betweenUsLiveStyles';
    style.textContent = `
      .live-status{display:flex;align-items:center;justify-content:center;gap:9px;margin:-8px 0 18px;padding:10px 14px;border-radius:30px;background:rgba(255,255,255,.72);color:#6e625f;font-size:13px;font-weight:600}
      .live-dot{width:11px;height:11px;border-radius:50%;background:#e05252;box-shadow:0 0 0 4px rgba(224,82,82,.12);display:inline-block;flex:none}
      .live-status.online .live-dot{background:#26ae68;box-shadow:0 0 0 4px rgba(38,174,104,.13)}
      .incoming-banner{position:sticky;top:8px;z-index:50;display:none;margin:8px auto 14px;padding:14px 18px;max-width:560px;border:1px solid rgba(220,150,160,.35);border-radius:16px;background:rgba(255,250,248,.97);box-shadow:0 8px 28px rgba(80,45,50,.14);color:#654b50;text-align:center;font-weight:650;backdrop-filter:blur(12px)}
      .incoming-banner.show{display:block;animation:buSlideIn .25s ease-out}
      @keyframes buSlideIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
    `;
    document.head.appendChild(style);
  }
}

function showIncomingBanner(sender, message) {
  ensureLiveUI();
  const banner = $('incomingBanner');
  banner.textContent = `${sender}: ${message} ♡`;
  banner.classList.add('show');
  clearTimeout(incomingBannerTimer);
  incomingBannerTimer = setTimeout(() => banner.classList.remove('show'), 6000);
}

function updateLiveStatus() {
  const box = $('liveStatus');
  const label = $('liveStatusText');
  if (!box || !label) return;
  const online = partnerLastSeen && (Date.now() - partnerLastSeen < 35000);
  box.classList.toggle('online', !!online);
  label.textContent = online ? 'You are both here now ♡' : 'Your person is offline';
}

async function writeMyPresence(online = true) {
  if (!currentUser || !roomId) return;
  try {
    await setDoc(doc(db, 'rooms', roomId, 'presence', currentUser.uid), {
      online,
      lastSeen: serverTimestamp()
    }, { merge: true });
  } catch (e) {
    console.warn('Presence update failed:', e);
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
      doc(db, 'rooms', roomId, 'presence', partnerUid),
      snap => {
        const data = snap.exists() ? snap.data() : null;
        partnerLastSeen = data?.online && data.lastSeen?.toMillis
          ? data.lastSeen.toMillis()
          : 0;
        updateLiveStatus();
      },
      err => console.warn('Presence listener:', err)
    );
  } else {
    updateLiveStatus();
  }

  writeMyPresence(true);
  presenceTimer = setInterval(() => {
    if (document.visibilityState === 'visible') writeMyPresence(true);
    updateLiveStatus();
  }, 12000);

  document.addEventListener('visibilitychange', handlePresenceVisibility);
}

function handlePresenceVisibility() {
  if (document.visibilityState === 'visible') writeMyPresence(true);
  updateLiveStatus();
}

function stopPresence() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  if (stopPartnerPresence) stopPartnerPresence();
  stopPartnerPresence = null;
  document.removeEventListener('visibilitychange', handlePresenceVisibility);
}


function status(message, error = false) {
  $("appStatus").textContent = message;
  $("appStatus").classList.toggle("error", error);
}


function pairStatus(message, error = false) {
  $("pairStatus").textContent = message;
  $("pairStatus").classList.toggle("error", error);
}


function dateText(value) {
  if (!value) return "Just now";

  const d = value.toDate
    ? value.toDate()
    : new Date(value);

  return d.toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short"
  });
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


// إنشاء كود عشوائي من 8 أحرف
function generateInviteCode() {

  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  const random = new Uint32Array(8);

  crypto.getRandomValues(random);

  return Array.from(random)
    .map(n => chars[n % chars.length])
    .join("");
}


// تسجيل الدخول التلقائي
async function boot() {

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


// حفظ الاسم
async function saveProfile() {

  await setDoc(
    doc(db, "users", currentUser.uid),
    {
      name: myName,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  localStorage.setItem("bu_name", myName);
}


// تسجيل الاسم لأول مرة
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


// إنشاء غرفة جديدة بدون Cloud Functions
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


// الانضمام باستخدام الكود
$("joinForm").addEventListener("submit", async e => {

  e.preventDefault();

  const code = $("inviteCode").value
    .trim()
    .toUpperCase();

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

      if (!roomSnap.exists()) {
        throw new Error("This space no longer exists.");
      }

      const room = roomSnap.data();

      if (room.memberUids.includes(currentUser.uid)) {
        return;
      }

      if (room.memberUids.length >= 2) {
        throw new Error("This space already has two people.");
      }

      transaction.update(targetRoomRef, {

        memberUids: [
          ...room.memberUids,
          currentUser.uid
        ],

        names: [
          ...(room.names || []),
          myName
        ]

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

  if (e.message?.includes("two people")) {
    return "This space already has two people.";
  }

  if (e.message?.includes("no longer exists")) {
    return "This space no longer exists.";
  }

  if (e.code === "permission-denied") {
    return "Permission denied. Check Firestore Rules.";
  }

  return e.message || "Something went wrong. Please try again.";

}


// فتح الغرفة
async function enterRoom() {

  try {

    const snap = await getDoc(
      doc(db, "rooms", roomId)
    );

    if (
      !snap.exists() ||
      !snap.data().memberUids?.includes(currentUser.uid)
    ) {

      roomId = "";

      localStorage.removeItem("bu_room");

      showView("pairView");

      return;

    }

    const room = snap.data();

    $("roomInviteCode").textContent =
      room.inviteCode || "Private Space";

    $("helloTitle").innerHTML =
      `Hello, ${safeText(myName)} <span>♡</span>`;

    $("personOne").textContent =
      room.names?.[0] || myName;

    $("personTwo").textContent =
      room.names?.[1] || "Waiting for your person";

    $("lastActivity").textContent =
      "Your story starts with the first note.";

    showView("mainView");

    if (stopHistory) stopHistory();

    if (stopRoom) stopRoom();
    stopPresence();


    // حالة الاتصال المباشرة للطرفين
    startPresence(room);
    messageSnapshotReady = false;

    // متابعة الرسائل
    const q = query(
      collection(db, "rooms", roomId, "messages"),
      orderBy("createdAt", "desc"),
      limit(60)
    );

    stopHistory = onSnapshot(q, snapshot => {

      const messages = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      }));

      renderHistory(messages);

      if (messageSnapshotReady) {
        snapshot.docChanges().forEach(change => {
          if (change.type !== 'added') return;
          const incoming = change.doc.data();
          if (incoming.senderUid && incoming.senderUid !== currentUser.uid) {
            showIncomingBanner(incoming.senderName || 'Your person', incoming.text || 'A little note arrived');
          }
        });
      } else {
        messageSnapshotReady = true;
      }

      if (messages.length) {

        const m = messages[0];

        $("lastActivity").textContent =
          `${m.senderName}: ${m.text} · ${dateText(m.createdAt)}`;

      }

    }, err => {

      console.error(err);

      status("Couldn't load history.", true);

    });


    // متابعة الغرفة
    stopRoom = onSnapshot(
      doc(db, "rooms", roomId),
      s => {

        if (!s.exists()) return;

        const r = s.data();

        const names = r.names || [];

        const mine = r.memberUids.indexOf(currentUser.uid);
        const partnerUid = (r.memberUids || []).find(uid => uid !== currentUser.uid);
        if (partnerUid && !stopPartnerPresence) startPresence(r);
        if (!partnerUid) {
          if (stopPartnerPresence) stopPartnerPresence();
          stopPartnerPresence = null;
          partnerLastSeen = 0;
          updateLiveStatus();
        }

        $("personOne").textContent =
          names[mine] || myName;

        $("personTwo").textContent =
          names[1 - mine] || "Waiting for your person";

      }
    );

    await setupMessaging();

  } catch (e) {

    console.error(e);

    status("Couldn't open your space. Refresh and try again.", true);

  }

}


// عرض سجل الرسائل
function renderHistory(messages) {

  $("messageCount").textContent =
    `${messages.length} notes`;

  const list = $("historyList");

  if (!messages.length) {

    list.innerHTML =
      '<div class="empty-state">Your little notes will live here. ♡</div>';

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


// إرسال رسالة
async function sendNote(textValue) {

  const value = String(textValue || "").trim();

  if (!value || value.length > 180) return;

  try {

    await addDoc(
      collection(db, "rooms", roomId, "messages"),
      {

        senderUid: currentUser.uid,

        senderName: myName,

        text: value,

        createdAt: serverTimestamp()

      }
    );

    toast("Your little note was sent ♡");

  } catch (e) {

    console.error(e);

    toast("Couldn't send. Check your connection.");

  }

}


document.querySelectorAll(".message-button")
  .forEach(btn => {

    btn.addEventListener("click", () => {

      sendNote(btn.dataset.message);

    });

  });


$("customMessageForm").addEventListener("submit", e => {

  e.preventDefault();

  const input = $("customMessage");

  const value = input.value;

  input.value = "";

  sendNote(value);

});


// إعداد الإشعارات الموجودة في المشروع
async function setupMessaging() {

  if (
    !("Notification" in window) ||
    !("serviceWorker" in navigator)
  ) {

    $("notificationBtn").textContent =
      "Notifications aren't supported here";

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

      toast(
        payload.notification?.body ||
        payload.data?.body ||
        "A little note arrived ♡"
      );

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

    $("notificationBtn").textContent =
      "Tap to retry notifications";

    $("notificationBtn").onclick = setupMessaging;

  }

}


async function registerPush(messaging, registration) {

  try {

    const token = await getToken(messaging, {

      vapidKey,

      serviceWorkerRegistration: registration

    });

    if (token) {

      await setDoc(
        doc(db, "users", currentUser.uid),

        {

          name: myName,

          fcmToken: token,

          updatedAt: serverTimestamp()

        },

        { merge: true }

      );

      $("notificationBtn").textContent =
        "Notifications are on ✓";

      toast("Notifications are ready ♡");

    }

  } catch (e) {

    console.error(e);

    toast("Notification setup failed.");

  }

}


// نسخ كود الغرفة
async function copyInviteCode() {

  try {

    const r = await getDoc(
      doc(db, "rooms", roomId)
    );

    const code = r.data()?.inviteCode;

    if (code) {

      await navigator.clipboard.writeText(code);

      toast("Invite code copied.");

    }

  } catch (e) {

    toast("Couldn't copy the code.");

  }

}


$("copyCodeBtn").addEventListener("click", copyInviteCode);

$("shareCodeBtn").addEventListener("click", copyInviteCode);


// تغيير الاسم
$("changeNameBtn").addEventListener("click", async () => {

  const next = prompt(
    "What name should appear?",
    myName
  );

  if (!next || next.trim().length < 2) return;

  myName = next.trim().slice(0, 24);

  await saveProfile();

  toast("Name updated.");

});


// زر تسجيل الخروج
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
          const nextUids = room.memberUids.filter((uid, i) => i !== index);
          const nextNames = (room.names || []).filter((name, i) => i !== index);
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


// تثبيت التطبيق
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
  // The next heartbeat timeout marks this device offline if the browser closes abruptly.
  writeMyPresence(false);
});

if ("serviceWorker" in navigator) {

  window.addEventListener("load", () => {

    navigator.serviceWorker
      .register("./sw.js")
      .catch(console.warn);

  });

}


boot();
