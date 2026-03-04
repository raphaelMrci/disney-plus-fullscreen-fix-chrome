(() => {
  const LOG_PREFIX = "[Disney+ Auto Fullscreen]";
  const RETRY_DELAY_MS = 1500;
  const MAX_RETRIES = 12;

  let lastUrl = location.href;
  let retryTimer = null;
  let retryCount = 0;
  let lastHandledUrl = "";

  function log(message, extra) {
    if (typeof extra === "undefined") {
      console.log(`${LOG_PREFIX} ${message}`);
      return;
    }
    console.log(`${LOG_PREFIX} ${message}`, extra);
  }

  function warn(message, extra) {
    if (typeof extra === "undefined") {
      console.warn(`${LOG_PREFIX} ${message}`);
      return;
    }
    console.warn(`${LOG_PREFIX} ${message}`, extra);
  }

  function error(message, extra) {
    if (typeof extra === "undefined") {
      console.error(`${LOG_PREFIX} ${message}`);
      return;
    }
    console.error(`${LOG_PREFIX} ${message}`, extra);
  }

  function isWatchPage(url) {
    // Disney+ watch pages usually contain /video/ or /play/
    return /\/(video|play)\//.test(url);
  }

  function getFullscreenTarget() {
    const selectors = [
      "video",
      '[data-testid="video-player"] video',
      ".btm-media-player video",
      ".controls-overlay-container video"
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el) return el;
    }

    return null;
  }

  function getFullscreenButton() {
    const selectors = [
      '[aria-label*="plein écran" i]',
      '[aria-label*="fullscreen" i]',
      '[data-testid*="fullscreen" i]',
      'button[title*="plein écran" i]',
      'button[title*="fullscreen" i]'
    ];

    for (const selector of selectors) {
      const btn = document.querySelector(selector);
      if (btn) return btn;
    }

    return null;
  }

  function dispatchFKey() {
    const keyboardEventInit = {
      key: "f",
      code: "KeyF",
      keyCode: 70,
      which: 70,
      bubbles: true,
      cancelable: true
    };

    const down = new KeyboardEvent("keydown", keyboardEventInit);
    const up = new KeyboardEvent("keyup", keyboardEventInit);
    document.dispatchEvent(down);
    document.dispatchEvent(up);
    log("Synthetic F key dispatched");
  }

  async function triggerFullscreen(reason) {
    if (document.fullscreenElement) {
      log(`Already fullscreen, skip (${reason})`);
      return true;
    }

    const button = getFullscreenButton();
    if (button) {
      log(`Trying fullscreen button click (${reason})`, button);
      button.click();
      return !!document.fullscreenElement;
    }

    dispatchFKey();

    const target = getFullscreenTarget();
    if (!target) {
      warn(`No fullscreen target found (${reason})`);
      return false;
    }

    if (!document.fullscreenElement && target.requestFullscreen) {
      try {
        log(`Trying requestFullscreen on target (${reason})`, target);
        await target.requestFullscreen();
        return !!document.fullscreenElement;
      } catch (e) {
        warn(`requestFullscreen failed (${reason})`, e);
      }
    }

    return !!document.fullscreenElement;
  }

  async function retryFullscreenSequence(reason) {
    const ok = await triggerFullscreen(`${reason} #${retryCount + 1}`);
    retryCount += 1;

    if (ok || document.fullscreenElement) {
      log(`Fullscreen restored after ${retryCount} attempt(s) (${reason})`);
      clearRetry();
      return;
    }

    if (retryCount >= MAX_RETRIES) {
      warn(`Failed to restore fullscreen after ${MAX_RETRIES} attempts (${reason})`);
      clearRetry();
      return;
    }

    retryTimer = window.setTimeout(() => {
      retryFullscreenSequence(reason);
    }, RETRY_DELAY_MS);
  }

  function clearRetry() {
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function startRetry(reason) {
    clearRetry();
    retryCount = 0;
    log(`Start fullscreen retry sequence (${reason})`, {
      url: location.href,
      maxRetries: MAX_RETRIES,
      delayMs: RETRY_DELAY_MS
    });
    retryFullscreenSequence(reason);
  }

  function handlePossibleNavigation(eventName) {
    const currentUrl = location.href;
    if (currentUrl === lastUrl) return;

    const previousUrl = lastUrl;
    lastUrl = currentUrl;

    log(`URL changed via ${eventName}`, { previousUrl, currentUrl });

    if (!isWatchPage(currentUrl)) {
      log("Not a Disney+ watch page, skip fullscreen handling");
      return;
    }

    if (lastHandledUrl === currentUrl) {
      log("This URL was already handled, skip duplicate run");
      return;
    }

    lastHandledUrl = currentUrl;
    startRetry(`url change (${eventName})`);
  }

  function patchHistoryMethod(methodName) {
    const original = history[methodName];
    if (typeof original !== "function") return;

    history[methodName] = function patchedHistoryMethod() {
      const result = original.apply(this, arguments);
      window.dispatchEvent(new Event(`disneyplus:${methodName}`));
      return result;
    };
  }

  function installNavigationListeners() {
    patchHistoryMethod("pushState");
    patchHistoryMethod("replaceState");

    const events = [
      "popstate",
      "hashchange",
      "disneyplus:pushState",
      "disneyplus:replaceState"
    ];

    for (const eventName of events) {
      window.addEventListener(eventName, () => handlePossibleNavigation(eventName));
    }

    // Fallback for player-driven DOM updates in SPA mode.
    const observer = new MutationObserver(() => {
      handlePossibleNavigation("mutation");
    });

    observer.observe(document.documentElement || document, {
      subtree: true,
      childList: true
    });
  }

  function installVideoListeners() {
    document.addEventListener(
      "playing",
      () => {
        if (!isWatchPage(location.href)) return;
        if (document.fullscreenElement) return;
        log("Video started playing outside fullscreen, triggering retry");
        startRetry("video playing");
      },
      true
    );
  }

  function installFullscreenDebugListener() {
    document.addEventListener("fullscreenchange", () => {
      log("fullscreenchange", {
        isFullscreen: !!document.fullscreenElement,
        fullscreenElement: document.fullscreenElement
      });
    });
  }

  function init() {
    log("Extension initialized", {
      href: location.href,
      userAgent: navigator.userAgent
    });
    installNavigationListeners();
    installVideoListeners();
    installFullscreenDebugListener();
  }

  try {
    init();
  } catch (e) {
    error("Initialization failed", e);
  }
})();
