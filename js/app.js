import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getFirestore,
  collection as firestoreCollection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { startScene } from "./scene.js";

const firebaseConfig = {
  apiKey: "AIzaSyD6hDRITqJ24ceM-HSHDgYnX9XtNRkh6i0",
  authDomain: "athena-c093d.firebaseapp.com",
  databaseURL: "https://athena-c093d-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "athena-c093d",
  storageBucket: "athena-c093d.firebasestorage.app",
  messagingSenderId: "370761527154",
  appId: "1:370761527154:web:aa31aad3226b10a4c0f7eb",
  measurementId: "G-EP8B4LH4WK"
};

const ALLOWED_EMAILS = new Set([
  "stimeur@gmail.com",
  "danieldo92400@gmail.com",
  "llc.athenais@gmail.com"
]);

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);
const googleProvider = new GoogleAuthProvider();
const wishesCol = firestoreCollection(db, "wishes");

const STORAGE_KEY = "clairiere-souhaits-v1";
const field = document.querySelector("#field");
const items = document.querySelector("#items");
const list = document.querySelector("#list");
const recap = document.querySelector(".recap");
const recapDragHandle = document.querySelector("#recap-drag-handle");
const recapAddButton = document.querySelector("#recap-add");
const authButton = document.querySelector("#auth-btn");
const connText = document.querySelector("#conn");
const backdrop = document.querySelector("#modal-backdrop");
const panel = document.querySelector("#wish-panel");
const dragHandle = document.querySelector("#panel-drag-handle");
const form = document.querySelector("#f");
const input = document.querySelector("#w");
const detail = document.querySelector("#wish-detail");
const elements = new Map();

let wishes = [];
let mode = "local";
let ready = false;
let currentUser = null;
let activeWishId = null;
let removeConfirmationId = null;
let returnFocus = null;
let drag = null;
let noteDrag = null;
let recapDrag = null;
let suppressNoteClick = null;

function canEdit() {
  if (mode !== "shared") return true;
  const email = currentUser?.email?.toLowerCase();
  return Boolean(email && ALLOWED_EMAILS.has(email));
}

function normalize(wish) {
  const x = Number.isFinite(+wish.x) ? +wish.x : 50;
  const y = Number.isFinite(+wish.y) ? +wish.y : 80;
  return {
    id: String(wish.id),
    text: String(wish.text || "").slice(0, 90),
    done: !!wish.done,
    x: clamp(x, 0, 100),
    y: clamp(y, 0, 100),
    at: +wish.at || 0
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function setStatus(message) {
  document.querySelector("#st").textContent = message;
}

function updateAuthUI() {
  const editable = ready && canEdit();
  document.querySelector("#go").disabled = !editable;
  recapAddButton.disabled = !editable;

  if (mode === "shared") {
    authButton.hidden = false;
    if (currentUser) {
      authButton.textContent = "Se déconnecter";
      connText.textContent = canEdit()
        ? `Clairière partagée · Connecté (${currentUser.email})`
        : `Lecture seule · ${currentUser.email} n’est pas autorisé à modifier.`;
    } else {
      authButton.textContent = "Se connecter avec Google";
      connText.textContent = "Clairière partagée (lecture seule) · Connecte-toi pour modifier.";
    }
  } else {
    authButton.hidden = true;
    connText.textContent = "Clairière enregistrée sur cet appareil.";
  }
}

function loadLocal() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) throw new TypeError("La liste sauvegardée n’est pas valide.");
    return stored.map(normalize);
  } catch (error) {
    setStatus("La liste locale n’a pas pu être lue. Vérifie les données enregistrées dans ce navigateur.");
    console.error("Impossible de charger la liste locale.", error);
    return [];
  }
}

function saveLocal(nextWishes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextWishes));
  } catch (error) {
    setStatus("Enregistrement impossible. Vérifie l’espace disponible et les autorisations du navigateur.");
    console.error("Impossible d’enregistrer la liste locale.", error);
    throw error;
  }
}

function pickPosition() {
  const activeWishes = wishes.filter(wish => !wish.done);
  const center = { x: 50, y: +((innerHeight / 2 + 44) / innerHeight * 100).toFixed(1) };
  const centerIsFree = activeWishes.every(wish => Math.hypot(
    (wish.x - center.x) * innerWidth / 100,
    (wish.y - center.y) * innerHeight / 100
  ) > 140);
  if (centerIsFree) return center;

  let best = center;
  let bestDistance = -1;
  for (let i = 0; i < 40; i++) {
    const x = 8 + Math.random() * 78;
    const y = 72 + Math.random() * 18;
    const distance = Math.min(
      999,
      ...activeWishes.map(wish => Math.hypot(
        (wish.x - x) * innerWidth / 100,
        (wish.y - y) * innerHeight / 100
      ))
    );
    if (distance > bestDistance) {
      bestDistance = distance;
      best = { x: +x.toFixed(1), y: +y.toFixed(1) };
    }
  }
  return best;
}

async function put(wish) {
  if (!canEdit()) {
    throw new Error("Connexion avec un compte autorisé requise.");
  }
  const previous = wishes.find(item => item.id === wish.id);
  if (mode === "shared") {
    await setDoc(doc(db, "wishes", wish.id), wish);
  } else {
    const index = wishes.findIndex(item => item.id === wish.id);
    const nextWishes = [...wishes];
    if (index < 0) nextWishes.push(wish);
    else nextWishes[index] = wish;
    saveLocal(nextWishes);
    wishes = nextWishes;
    render();
  }
  if (wish.done && !previous?.done) {
    window.dispatchEvent(new CustomEvent("wish:completed", { detail: { x: wish.x, y: wish.y } }));
  }
}

async function removeWish(id) {
  if (!canEdit()) {
    throw new Error("Connexion avec un compte autorisé requise.");
  }
  if (mode === "shared") {
    await deleteDoc(doc(db, "wishes", id));
    return;
  }
  const nextWishes = wishes.filter(wish => wish.id !== id);
  saveLocal(nextWishes);
  wishes = nextWishes;
  render();
}

function openPanel(type, wish = null, trigger = document.activeElement) {
  if (type === "add" && !canEdit()) return;
  returnFocus = trigger instanceof HTMLElement ? trigger : null;
  activeWishId = wish?.id ?? null;
  removeConfirmationId = null;
  const isDetail = type === "detail";
  form.hidden = isDetail;
  detail.hidden = !isDetail;
  setStatus("");
  document.querySelector("#panel-title").textContent = isDetail ? "Détail du souhait" : "Ajouter un souhait";
  backdrop.hidden = false;
  panel.hidden = false;
  resetPanelPosition();
  renderDetail();
  if (isDetail) {
    const focusTarget = canEdit() ? document.querySelector("#detail-done") : document.querySelector("#panel-close");
    focusTarget.focus();
  } else {
    input.focus();
  }
}

function closePanel() {
  backdrop.hidden = true;
  panel.hidden = true;
  drag = null;
  if (returnFocus?.isConnected) returnFocus.focus();
}

function resetPanelPosition() {
  panel.style.left = "50%";
  panel.style.top = "50%";
  panel.style.transform = "translate(-50%, -50%)";
}

function renderDetail() {
  const wish = wishes.find(item => item.id === activeWishId);
  if (!wish || detail.hidden) return;
  const editable = canEdit();
  document.querySelector("#detail-text").textContent = wish.text;
  document.querySelector("#detail-meta").textContent =
    `${wish.at ? `Ajouté le ${new Date(wish.at).toLocaleDateString("fr-FR")}` : ""}${wish.done ? " · réalisé" : ""}`;
  const doneButton = document.querySelector("#detail-done");
  const deleteButton = document.querySelector("#detail-delete");
  doneButton.textContent = wish.done ? "À refaire" : "C’est fait !";
  deleteButton.textContent = removeConfirmationId === wish.id ? "Confirmer le retrait" : "Retirer";
  doneButton.disabled = !editable;
  deleteButton.disabled = !editable;
}

function render() {
  const seen = new Set();
  const bounds = field.getBoundingClientRect();
  const editable = canEdit();

  for (const wish of wishes) {
    seen.add(wish.id);
    let button = elements.get(wish.id);
    if (wish.done) {
      button?.remove();
      elements.delete(wish.id);
      continue;
    }
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "wish-note";
      button.dataset.id = wish.id;
      const noteText = document.createElement("span");
      noteText.className = "wish-note__text";
      button.append(noteText);
      button.addEventListener("pointerdown", beginNoteDrag);
      button.addEventListener("pointermove", moveNote);
      button.addEventListener("pointerup", finishNoteDrag);
      button.addEventListener("pointercancel", finishNoteDrag);
      button.addEventListener("click", () => {
        if (suppressNoteClick === button.dataset.id) {
          suppressNoteClick = null;
          return;
        }
        const currentWish = wishes.find(item => item.id === button.dataset.id);
        if (currentWish) openPanel("detail", currentWish, button);
      });
      elements.set(wish.id, button);
      items.append(button);
    }
    const tilt = (([...wish.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 7) - 3) * 0.8;
    button.style.setProperty("--tilt", `${tilt}deg`);
    button.setAttribute(
      "aria-label",
      editable
        ? `Post-it : ${wish.text}. Fais glisser pour déplacer.`
        : `Post-it : ${wish.text}. Clique pour voir le détail.`
    );
    button.title = editable ? "Fais glisser pour déplacer" : "Clique pour voir le détail";
    button.querySelector(".wish-note__text").textContent = wish.text;
    const centerX = clamp(wish.x / 100 * bounds.width, button.offsetWidth / 2, bounds.width - button.offsetWidth / 2);
    const bottom = clamp(wish.y / 100 * bounds.height, button.offsetHeight, bounds.height);
    button.style.setProperty("--note-x", `${centerX}px`);
    button.style.top = `${bottom / bounds.height * 100}%`;
    button.style.zIndex = String(Math.round(wish.y * 10));
  }

  for (const [id, button] of elements) {
    if (!seen.has(id)) {
      button.remove();
      elements.delete(id);
    }
  }

  list.replaceChildren();
  [...wishes].sort((a, b) => a.at - b.at).forEach(wish => {
    const row = document.createElement("li");
    row.className = "wish-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = wish.done;
    checkbox.disabled = !editable;
    checkbox.setAttribute("aria-label", `Marquer « ${wish.text} » comme ${wish.done ? "à faire" : "réalisé"}`);
    checkbox.addEventListener("change", () => {
      put({ ...wish, done: checkbox.checked }).catch(error => {
        checkbox.checked = wish.done;
        setStatus("La modification n’a pas pu être enregistrée.");
        console.error("Impossible de modifier le souhait.", error);
      });
    });

    const text = document.createElement("span");
    text.className = `wish-text${wish.done ? " done" : ""}`;
    text.textContent = wish.text;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "wish-remove";
    removeButton.hidden = !editable;
    removeButton.textContent = removeConfirmationId === wish.id ? "Oui ?" : "×";
    removeButton.setAttribute("aria-label", `Retirer « ${wish.text} »`);
    removeButton.addEventListener("click", async () => {
      if (removeConfirmationId !== wish.id) {
        removeConfirmationId = wish.id;
        render();
        return;
      }
      try {
        await removeWish(wish.id);
        removeConfirmationId = null;
        setStatus("Souhait retiré de la clairière.");
      } catch (error) {
        setStatus("Le souhait n’a pas pu être retiré.");
        console.error("Impossible de retirer le souhait.", error);
      }
    });
    row.append(checkbox, text, removeButton);
    list.append(row);
  });

  const complete = wishes.filter(wish => wish.done).length;
  const total = wishes.length;
  document.querySelector("#cnt").textContent = total ? `(${complete}/${total})` : "";
  document.querySelector("#progress").style.width = total ? `${complete / total * 100}%` : "0%";
  document.querySelector("#empty").hidden = total > 0;
  list.hidden = total === 0;
  renderDetail();
}

function startMode(nextMode) {
  mode = nextMode;
  ready = true;
  updateAuthUI();
}

function startLocal() {
  wishes = loadLocal();
  startMode("local");
  render();
}

function beginDrag(event) {
  if (event.button !== 0 || event.target.closest("button")) return;
  event.preventDefault();
  const rect = panel.getBoundingClientRect();
  panel.style.left = `${rect.left}px`;
  panel.style.top = `${rect.top}px`;
  panel.style.transform = "none";
  drag = {
    pointerId: event.pointerId,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top
  };
  dragHandle.setPointerCapture(event.pointerId);
}

function movePanel(event) {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const maxLeft = Math.max(8, innerWidth - panel.offsetWidth - 8);
  const maxTop = Math.max(8, innerHeight - panel.offsetHeight - 8);
  const left = Math.max(8, Math.min(maxLeft, event.clientX - drag.offsetX));
  const top = Math.max(8, Math.min(maxTop, event.clientY - drag.offsetY));
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}

function movePanelWithKeyboard(event) {
  if (event.target !== dragHandle) return;
  const distances = { ArrowUp: [0, -12], ArrowDown: [0, 12], ArrowLeft: [-12, 0], ArrowRight: [12, 0] };
  const delta = distances[event.key];
  if (!delta || backdrop.hidden) return;
  event.preventDefault();
  const rect = panel.getBoundingClientRect();
  const maxLeft = Math.max(8, innerWidth - rect.width - 8);
  const maxTop = Math.max(8, innerHeight - rect.height - 8);
  panel.style.transform = "none";
  panel.style.left = `${Math.max(8, Math.min(maxLeft, rect.left + delta[0]))}px`;
  panel.style.top = `${Math.max(8, Math.min(maxTop, rect.top + delta[1]))}px`;
}

function beginNoteDrag(event) {
  if (!canEdit() || event.button !== 0 || noteDrag) return;
  const note = event.currentTarget;
  const rect = note.getBoundingClientRect();
  noteDrag = {
    pointerId: event.pointerId,
    id: note.dataset.id,
    note,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    position: null
  };
  note.setPointerCapture(event.pointerId);
}

function moveNote(event) {
  if (!noteDrag || noteDrag.pointerId !== event.pointerId) return;
  if (!noteDrag.moved && Math.hypot(event.clientX - noteDrag.startX, event.clientY - noteDrag.startY) < 4) return;
  if (!noteDrag.moved) {
    noteDrag.moved = true;
    noteDrag.note.classList.add("is-dragging");
    const rect = noteDrag.note.getBoundingClientRect();
    noteDrag.offsetX = event.clientX - rect.left;
    noteDrag.offsetY = event.clientY - rect.top;
  }

  const bounds = field.getBoundingClientRect();
  const width = noteDrag.note.offsetWidth;
  const height = noteDrag.note.offsetHeight;
  const centerX = clamp(event.clientX - noteDrag.offsetX + width / 2, bounds.left + width / 2, bounds.right - width / 2);
  const top = clamp(event.clientY - noteDrag.offsetY, bounds.top, bounds.bottom - height);
  const x = (centerX - bounds.left) / bounds.width * 100;
  const y = (top + height - bounds.top) / bounds.height * 100;
  noteDrag.note.style.setProperty("--note-x", `${x}%`);
  noteDrag.note.style.top = `${y}%`;
  noteDrag.note.style.zIndex = "10000";
  noteDrag.position = { x, y };
}

function finishNoteDrag(event) {
  if (!noteDrag || noteDrag.pointerId !== event.pointerId) return;
  const completedDrag = noteDrag;
  noteDrag = null;
  completedDrag.note.classList.remove("is-dragging");
  if (!completedDrag.moved || !completedDrag.position) return;

  const { x, y } = completedDrag.position;
  completedDrag.note.style.zIndex = String(Math.round(y * 10));
  suppressNoteClick = completedDrag.id;
  setTimeout(() => {
    if (suppressNoteClick === completedDrag.id) suppressNoteClick = null;
  }, 0);

  const wish = wishes.find(item => item.id === completedDrag.id);
  if (!wish) return;
  put({ ...wish, x: +x.toFixed(2), y: +y.toFixed(2) }).catch(error => {
    render();
    setStatus("La position du post-it n’a pas pu être enregistrée.");
    console.error("Impossible d’enregistrer la position du post-it.", error);
  });
}

function placeRecap(left, top) {
  const maxLeft = Math.max(8, innerWidth - recap.offsetWidth - 8);
  const maxTop = Math.max(8, innerHeight - recap.offsetHeight - 8);
  recap.style.left = `${clamp(left, 8, maxLeft)}px`;
  recap.style.top = `${clamp(top, 8, maxTop)}px`;
  recap.style.right = "auto";
  recap.style.bottom = "auto";
  recap.style.transform = "none";
}

function beginRecapDrag(event) {
  if (event.button !== 0 || event.target.closest("button") || recapDrag) return;
  const rect = recap.getBoundingClientRect();
  placeRecap(rect.left, rect.top);
  recapDrag = {
    pointerId: event.pointerId,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top
  };
  recapDragHandle.setPointerCapture(event.pointerId);
}

function moveRecap(event) {
  if (!recapDrag || recapDrag.pointerId !== event.pointerId) return;
  placeRecap(event.clientX - recapDrag.offsetX, event.clientY - recapDrag.offsetY);
}

function moveRecapWithKeyboard(event) {
  if (event.target !== recapDragHandle) return;
  const distances = { ArrowUp: [0, -12], ArrowDown: [0, 12], ArrowLeft: [-12, 0], ArrowRight: [12, 0] };
  const delta = distances[event.key];
  if (!delta) return;
  event.preventDefault();
  const rect = recap.getBoundingClientRect();
  placeRecap(rect.left + delta[0], rect.top + delta[1]);
}

authButton.addEventListener("click", async () => {
  try {
    if (currentUser) {
      await signOut(auth);
    } else {
      await signInWithPopup(auth, googleProvider);
    }
  } catch (error) {
    if (error.code === "auth/popup-closed-by-user") return;
    if (error.code === "auth/unauthorized-domain") {
      connText.textContent = "Domaine non autorisé dans Firebase Authentication.";
    } else if (error.code === "auth/popup-blocked") {
      connText.textContent = "Autorise les fenêtres pop-up pour te connecter.";
    } else {
      connText.textContent = "Connexion impossible. Vérifie la console.";
    }
    console.error("Erreur d’authentification Google.", error);
  }
});

recapAddButton.addEventListener("click", event => openPanel("add", null, event.currentTarget));
document.querySelector("#panel-close").addEventListener("click", closePanel);
document.querySelector("#cancel").addEventListener("click", closePanel);
backdrop.addEventListener("click", event => {
  if (event.target === backdrop) closePanel();
});
dragHandle.addEventListener("pointerdown", beginDrag);
dragHandle.addEventListener("pointermove", movePanel);
dragHandle.addEventListener("pointerup", () => { drag = null; });
dragHandle.addEventListener("pointercancel", () => { drag = null; });
dragHandle.addEventListener("keydown", movePanelWithKeyboard);
recapDragHandle.addEventListener("pointerdown", beginRecapDrag);
recapDragHandle.addEventListener("pointermove", moveRecap);
recapDragHandle.addEventListener("pointerup", () => { recapDrag = null; });
recapDragHandle.addEventListener("pointercancel", () => { recapDrag = null; });
recapDragHandle.addEventListener("keydown", moveRecapWithKeyboard);

document.querySelector("#detail-done").addEventListener("click", async () => {
  const wish = wishes.find(item => item.id === activeWishId);
  if (!wish || !canEdit()) return;
  try {
    await put({ ...wish, done: !wish.done });
    setStatus(wish.done ? "Souhait remis dans la liste." : "Un souhait réalisé de plus !");
  } catch (error) {
    setStatus("La modification n’a pas pu être enregistrée.");
    console.error("Impossible de modifier le souhait.", error);
  }
});

document.querySelector("#detail-delete").addEventListener("click", async () => {
  if (!activeWishId || !canEdit()) return;
  if (removeConfirmationId !== activeWishId) {
    removeConfirmationId = activeWishId;
    renderDetail();
    return;
  }
  try {
    await removeWish(activeWishId);
    activeWishId = null;
    removeConfirmationId = null;
    closePanel();
    setStatus("Souhait retiré de la clairière.");
  } catch (error) {
    setStatus("Le souhait n’a pas pu être retiré.");
    console.error("Impossible de retirer le souhait.", error);
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !backdrop.hidden) closePanel();
  if (event.key === "Tab" && !backdrop.hidden) {
    const focusable = [...panel.querySelectorAll("button:not(:disabled), input:not(:disabled)")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || !ready || !canEdit()) return;
  const position = pickPosition();
  const wish = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: text.slice(0, 90),
    done: false,
    x: position.x,
    y: position.y,
    at: Date.now()
  };
  try {
    await put(wish);
    input.value = "";
    closePanel();
  } catch (error) {
    setStatus("Le souhait n’a pas pu être enregistré. Réessaie.");
    console.error("Impossible d’ajouter le souhait.", error);
  }
});

function start() {
  startScene();

  onAuthStateChanged(auth, user => {
    currentUser = user;
    updateAuthUI();
    render();
  });

  let receivedSnapshot = false;
  try {
    onSnapshot(
      wishesCol,
      snapshot => {
        wishes = snapshot.docs.map(item => normalize({ ...item.data(), id: item.id }));
        if (!receivedSnapshot) {
          receivedSnapshot = true;
          startMode("shared");
        }
        render();
      },
      error => {
        console.error("Connexion à la clairière partagée perdue.", error);
        if (!receivedSnapshot) {
          receivedSnapshot = true;
          startLocal();
        } else {
          connText.textContent = "Connexion perdue. Recharge la page pour reprendre.";
        }
      }
    );
  } catch (error) {
    console.error("Impossible de démarrer la clairière partagée.", error);
    startLocal();
  }

  setTimeout(() => {
    if (!receivedSnapshot) {
      receivedSnapshot = true;
      startLocal();
    }
  }, 8000);
}

start();