import { invoke, isTauri } from "@tauri-apps/api/core";
import { recordIntervention } from "./authorship.js";

async function browserFingerprint(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function draftKey(bytes, saved, fingerprint = browserFingerprint) {
  return (saved ? "revisa-" : "pdf-") + await fingerprint(bytes);
}

export function reviewWithDraftText(review, edit, author, now = new Date()) {
  if (!edit || edit.value === edit.record[edit.key]) return review;
  const collection = edit.key === "text" ? "marks" : "findings";
  if (!review[collection].includes(edit.record)) return review;
  const record = { ...edit.record };
  if (edit.key === "text") record.text = edit.value;
  else {
    if (record.events) record.events = [...record.events];
    recordIntervention(record, "comment", edit.value, author, now);
  }
  return { ...review, [collection]: review[collection].map((item) => item === edit.record ? record : item) };
}

function browserStore() {
  let opening;
  function open() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = indexedDB.open("revisa-struct", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("drafts");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      opening.catch(() => { opening = null; });
    }
    return opening;
  }

  async function access(mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const store = tx.objectStore("drafts");
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error ?? Error("Armazenamento interrompido."));
      try {
        operation(store, (result) => { value = result; });
      } catch (error) {
        reject(error);
        tx.abort();
      }
    });
  }

  return {
    fingerprint: browserFingerprint,
    read(key) {
      return access("readonly", (store, result) => {
        const request = store.get(key);
        request.onsuccess = () => result(request.result);
      });
    },
    put(key, draft) {
      return access("readwrite", (store) => store.put(draft, key));
    },
    remove(key, stamp) {
      return access("readwrite", (store) => {
        const request = store.get(key);
        request.onsuccess = () => {
          if (request.result?.stamp === stamp) store.delete(key);
        };
      });
    },
  };
}

export function getDraftStore() {
  if (!isTauri()) return browserStore();
  return {
    fingerprint: (bytes) => invoke("draft_fingerprint", bytes),
    async read(key) {
      const data = await invoke("draft_read", { key });
      return data === null ? undefined : JSON.parse(data);
    },
    put: (key, draft) => invoke("draft_put", { key, data: JSON.stringify(draft) }),
    remove: (key, stamp) => invoke("draft_remove", { key, stamp }),
  };
}

export function createDraftTracker(store, onStatus, delay = 1200) {
  let session, timer, pending, queue = Promise.resolve();

  function serialize(operation) {
    const next = queue.then(operation);
    queue = next.catch(() => {});
    return next;
  }

  function warn(error) {
    const quota = error?.name === "QuotaExceededError" || String(error).includes("QuotaExceededError");
    onStatus(quota
      ? "Armazenamento local cheio. Salve a revisão em um arquivo."
      : "Rascunho local indisponível. Salve a revisão em um arquivo.");
    return false;
  }

  function clearTimer() {
    clearTimeout(timer);
    timer = null;
    pending = null;
  }

  function checkpoint() {
    const readReview = pending;
    const active = session;
    clearTimer();
    if (!active || !readReview) return Promise.resolve();
    const stamp = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const snapshot = { version: 1, stamp, updatedAt: new Date().toISOString(), review: structuredClone(readReview()) };
    return serialize(async () => {
      if (active !== session) return;
      await store.put(active.key, snapshot);
      active.stamp = stamp;
      if (active === session) onStatus("Rascunho local atualizado.");
    }).catch(warn);
  }

  return {
    get key() { return session?.key; },
    open(key, stamp) {
      clearTimer();
      session = key ? { key, stamp } : null;
    },
    read: (key) => serialize(() => store.read(key)),
    discard: (key, stamp) => serialize(() => store.remove(key, stamp)).catch(warn),
    schedule(readReview) {
      if (!session) return;
      pending = readReview;
      if (!timer) timer = setTimeout(checkpoint, delay);
    },
    checkpoint,
    clear() {
      const active = session;
      clearTimer();
      return serialize(async () => {
        if (!active?.stamp) return true;
        await store.remove(active.key, active.stamp);
        active.stamp = null;
        if (active === session) onStatus("");
        return true;
      }).catch(warn);
    },
  };
}
