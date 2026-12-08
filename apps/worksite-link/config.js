// Where the JORDAN service lives.
//
// On the web, pages and the API share one origin, so links and requests
// stay relative to the page. Inside the iOS and Android app the pages are
// bundled on the device, so API requests and the crew and edit links that
// foremen share must point at the hosted service instead.
//
// Change PUBLIC_ORIGIN before a store build if the service moves.
(() => {
  const PUBLIC_ORIGIN = "https://app.projectjordanthomas.com";
  // Turn on only after Apple push and Firebase are set up (mobile/README.md).
  const PUSH_ENABLED = false;

  const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
  const origin = isNative ? PUBLIC_ORIGIN : window.location.origin;

  window.JORDAN = Object.freeze({
    isNative,
    pushEnabled: PUSH_ENABLED,
    // Origin used for links people share and for API requests.
    origin,
    // Accepts links from this origin and from the hosted service.
    trustedOrigins: Object.freeze([...new Set([window.location.origin, origin, PUBLIC_ORIGIN])]),
    api(path) {
      return new URL(path, origin).href;
    },
    publicUrl(path) {
      return new URL(path, origin);
    },
    // Bundled app files cannot rely on the worker's routes, so pages are
    // opened by file name there.
    page(name) {
      if (name === "editor") return isNative ? "/worksite/editor.html" : "/worksite/?panel=editor";
      if (name === "crew") return "/worksite/crew.html";
      throw new Error("Unknown page: " + name);
    },
  });

  // Installable web app: keep the app shell available without signal.
  if (!isNative && "serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Served without the JORDAN worker (for example the public site). Pages still work online.
      });
    });
  }
})();
