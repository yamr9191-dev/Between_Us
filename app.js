import { firebaseConfig, vapidKey, functionsRegion } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, collection, addDoc, query, orderBy, limit, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

const $ = (id) => document.getElementById(id);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, functionsRegion);
const createRoom = httpsCallable(functions, "createRoom");
const joinRoom = httpsCallable(functions, "joinRoom");

let currentUser = null, myName = localStorage.getItem("bu_name") || "", roomId = localStorage.getItem("bu_room") || "";
let stopHistory = null, stopRoom = null, installPrompt = null, swRegistrationPromise = null;
const views = ["loadingView","setupView","pairView","mainView"];
function showView(id){ views.forEach(v => $(v).hidden = v !== id); }
function toast(message){ const t=$("toast"); t.textContent=message; t.classList.add("show"); setTimeout(()=>t.classList.remove("show"),2600); }
function status(message,error=false){ $("appStatus").textContent=message; $("appStatus").classList.toggle("error",error); }
function pairStatus(message,error=false){ $("pairStatus").textContent=message; $("pairStatus").classList.toggle("error",error); }
function dateText(value){ if(!value) return "Just now"; const d=value.toDate?value.toDate():new Date(value); return d.toLocaleString([], {dateStyle:"medium",timeStyle:"short"}); }
function safeText(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

async function boot(){
  try{
    await signInAnonymously(auth);
    onAuthStateChanged(auth, async user=>{
      if(!user) return;
      currentUser=user;
      if(!myName){showView("setupView");return;}
      await saveProfile();
      if(roomId){ await enterRoom(); }
      else { showView("pairView"); }
    });
  }catch(e){ showView("setupView"); toast("Could not connect. Check your internet and refresh."); console.error(e); }
}
async function saveProfile(){
  await setDoc(doc(db,"users",currentUser.uid),{name:myName,updatedAt:serverTimestamp()},{merge:true});
  localStorage.setItem("bu_name",myName);
}
$("nameForm").addEventListener("submit",async e=>{
  e.preventDefault(); const name=$("displayName").value.trim();
  if(name.length<2){toast("Please enter at least 2 characters.");return;}
  myName=name; await saveProfile(); showView("pairView");
});
$("createRoomBtn").addEventListener("click",async()=>{
  pairStatus("Creating your private space…");
  try{
    const result=await createRoom({name:myName});
    roomId=result.data.roomId; localStorage.setItem("bu_room",roomId);
    $("inviteCode").value=result.data.inviteCode;
    pairStatus("Your invitation code is "+result.data.inviteCode+". Share it with your person.");
    toast("Your space is ready ♡");
    await enterRoom();
  }catch(e){console.error(e);pairStatus(errorMessage(e),true);}
});
$("joinForm").addEventListener("submit",async e=>{
  e.preventDefault(); const code=$("inviteCode").value.trim().toUpperCase();
  if(code.length!==8){pairStatus("Please enter the full 8-character code.",true);return;}
  pairStatus("Joining your space…");
  try{
    const result=await joinRoom({inviteCode:code,name:myName});
    roomId=result.data.roomId; localStorage.setItem("bu_room",roomId);
    toast("You're connected ♡"); await enterRoom();
  }catch(e){console.error(e);pairStatus(errorMessage(e),true);}
});
function errorMessage(e){
  const code=e?.code||"";
  if(code.includes("already-exists")) return "This invitation is already full.";
  if(code.includes("not-found")) return "That code wasn't found. Check it and try again.";
  if(code.includes("unauthenticated")) return "Please refresh and try again.";
  if(code.includes("permission-denied")) return "Access denied. Check Firebase setup and security rules.";
  return e?.message?.replace("Firebase: ","") || "Something went wrong. Please try again.";
}
async function enterRoom(){
  try{
    const snap=await getDoc(doc(db,"rooms",roomId));
    if(!snap.exists() || !snap.data().memberUids?.includes(currentUser.uid)){
      roomId="";localStorage.removeItem("bu_room");showView("pairView");return;
    }
    const room=snap.data();
    $("roomInviteCode").textContent=room.inviteCode || "Ask your person";
    $("personOne").textContent=room.names?.[0]||myName;
    $("personTwo").textContent=room.names?.[1]||"Waiting for your person";
    $("helloTitle").innerHTML=`Hello, ${safeText(myName)} <span>♡</span>`;
    $("lastActivity").textContent=room.lastMessage?`${room.lastMessage.senderName}: ${room.lastMessage.text} · ${dateText(room.lastMessage.createdAt)}`:"Your story starts with the first note.";
    showView("mainView");
    if(stopHistory) stopHistory();
    const q=query(collection(db,"rooms",roomId,"messages"),orderBy("createdAt","desc"),limit(60));
    stopHistory=onSnapshot(q, snap=>{
      const msgs=snap.docs.map(d=>({id:d.id,...d.data()}));
      renderHistory(msgs);
      if(msgs.length){const m=msgs[0];$("lastActivity").textContent=`${m.senderName}: ${m.text} · ${dateText(m.createdAt)}`;}
    },err=>{console.error(err);status("Couldn't load history. Check Firestore rules.",true);});
    if(stopRoom) stopRoom();
    stopRoom=onSnapshot(doc(db,"rooms",roomId),s=>{
      if(!s.exists()) return;
      const r=s.data(), names=r.names||[];
      const mine=r.memberUids?.indexOf(currentUser.uid)??0;
      $("personOne").textContent=names[mine]||myName;
      $("personTwo").textContent=names[1-mine]||"Waiting for your person";
      $("messageCount").textContent=`${r.messageCount||0} notes`;
      if(r.lastMessage) $("lastActivity").textContent=`${r.lastMessage.senderName}: ${r.lastMessage.text} · ${dateText(r.lastMessage.createdAt)}`;
    },err=>console.warn(err));
    await setupMessaging();
  }catch(e){console.error(e);status("Couldn't open your space. Refresh and try again.",true);}
}
function renderHistory(msgs){
  $("messageCount").textContent=`${msgs.length} notes`;
  const list=$("historyList");
  if(!msgs.length){list.innerHTML='<div class="empty-state">Your little notes will live here. ♡</div>';return;}
  list.innerHTML=msgs.map(m=>`<article class="history-item"><span class="history-dot"></span><div class="history-content"><b>${safeText(m.senderName||"Someone")}</b><p>${safeText(m.text)}</p><time>${dateText(m.createdAt)}</time></div></article>`).join("");
}
async function sendNote(textValue){
  const value=String(textValue||"").trim();
  if(!value||value.length>180)return;
  try{
    await addDoc(collection(db,"rooms",roomId,"messages"),{senderUid:currentUser.uid,senderName:myName,text:value,createdAt:serverTimestamp()});
    toast("Your little note was sent ♡");
  }catch(e){console.error(e);toast("Couldn't send. Check your connection and try again.");}
}
document.querySelectorAll(".message-button").forEach(btn=>btn.addEventListener("click",()=>sendNote(btn.dataset.message)));
$("customMessageForm").addEventListener("submit",e=>{e.preventDefault();const input=$("customMessage");const v=input.value;input.value="";sendNote(v);});
async function setupMessaging(){
  if(!("Notification" in window) || !("serviceWorker" in navigator)){ $("notificationBtn").textContent="Notifications aren't supported here"; return; }
  try{
    const supported=await isSupported(); if(!supported){$("notificationBtn").textContent="Notifications aren't supported here";return;}
    const registration=await (swRegistrationPromise || (swRegistrationPromise=navigator.serviceWorker.register("./sw.js")));
    const messaging=getMessaging(app);
    onMessage(messaging,payload=>toast(payload.notification?.body||payload.data?.body||"A little note arrived ♡"));
    if(Notification.permission==="granted") await registerPush(messaging,registration);
    $("notificationBtn").onclick=async()=>{
      const permission=await Notification.requestPermission();
      if(permission!=="granted"){toast("Please allow notifications in your browser settings.");return;}
      await registerPush(messaging,registration);
    };
  }catch(e){console.warn("Push setup:",e);$("notificationBtn").textContent="Tap to retry notifications";$("notificationBtn").onclick=setupMessaging;}
}
async function registerPush(messaging,registration){
  try{
    const token=await getToken(messaging,{vapidKey,serviceWorkerRegistration:registration});
    if(token){await setDoc(doc(db,"users",currentUser.uid),{name:myName,fcmToken:token,updatedAt:serverTimestamp()},{merge:true});$("notificationBtn").textContent="Notifications are on ✓";toast("Notifications are ready ♡");}
    else toast("Couldn't register this device for notifications.");
  }catch(e){console.error(e);toast("Notification setup failed. Check Firebase Messaging settings.");}
}
async function copyInviteCode(){
  try{const r=await getDoc(doc(db,"rooms",roomId));const code=r.data()?.inviteCode;if(code){await navigator.clipboard.writeText(code);toast("Invite code copied.");}else toast("Ask the room creator to share the code again.");}
  catch(e){toast("Couldn't copy the code.");}
}
$("copyCodeBtn").addEventListener("click",copyInviteCode);
$("shareCodeBtn").addEventListener("click",copyInviteCode);
$("changeNameBtn").addEventListener("click",async()=>{
  const next=prompt("What name should appear?",myName);if(!next||next.trim().length<2)return;
  myName=next.trim().slice(0,24);await saveProfile();toast("Name updated. Refresh to update the room display.");
});
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;$("installBtn").hidden=false;});
$("installBtn").addEventListener("click",async()=>{if(!installPrompt)return;installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$("installBtn").hidden=true;});
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
boot();