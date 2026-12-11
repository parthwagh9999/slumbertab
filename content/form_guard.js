// SlumberTab — Passive Form-Dirty Guardian
(() => {
  if (window.__stFormGuard) return;
  window.__stFormGuard = true;

  const IGNORED_INPUT_TYPES = /^(hidden|checkbox|radio|button|submit|reset|image|file|range|color|search)$/i;
  const dirtyEls = new Set();
  let dirty = false;
  let lastHref = location.href;

  function isTrackable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName === "INPUT") return !IGNORED_INPUT_TYPES.test(el.type || "text");
    return Boolean(el.isContentEditable);
  }

  function hasText(el) {
    if (!el || !el.isConnected) return false;
    const raw = el.isContentEditable ? (el.innerText || el.textContent || "") : (el.value || "");
    return raw.trim() !== "";
  }

  function syncDirtyState() {
    for (const el of dirtyEls) {
      if (!el.isConnected || !hasText(el)) {
        dirtyEls.delete(el);
      }
    }
    const nextDirty = dirtyEls.size > 0;
    if (nextDirty !== dirty) {
      dirty = nextDirty;
      chrome.runtime.sendMessage({ type: "FORM_DIRTY", dirty }).catch(() => {});
    }
  }

  function resetAll() {
    dirtyEls.clear();
    if (dirty) {
      dirty = false;
      chrome.runtime.sendMessage({ type: "FORM_DIRTY", dirty: false }).catch(() => {});
    }
  }

  function checkNavigation() {
    if (location.href !== lastHref) {
      lastHref = location.href;
      resetAll();
    }
  }

  document.addEventListener("input", (e) => {
    checkNavigation();
    const el = e.target;
    if (!isTrackable(el)) return;
    if (hasText(el)) {
      dirtyEls.add(el);
    } else {
      dirtyEls.delete(el);
    }
    syncDirtyState();
  }, { passive: true, capture: true });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!isTrackable(el)) return;
    if (hasText(el)) {
      dirtyEls.add(el);
    } else {
      dirtyEls.delete(el);
    }
    syncDirtyState();
  }, { passive: true, capture: true });

  document.addEventListener("submit", () => {
    setTimeout(resetAll, 0);
  }, { passive: true, capture: true });

  document.addEventListener("reset", () => {
    setTimeout(resetAll, 0);
  }, { passive: true, capture: true });

  window.addEventListener("popstate", () => {
    lastHref = location.href;
    resetAll();
  });

  window.addEventListener("hashchange", () => {
    lastHref = location.href;
    resetAll();
  });

  window.addEventListener("pageshow", (e) => {
    if (e.persisted || location.href !== lastHref) {
      lastHref = location.href;
      resetAll();
    } else {
      syncDirtyState();
    }
  });
})();
