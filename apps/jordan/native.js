// Native iOS and Android glue. Does nothing in a web browser.
//
// Push notifications stay off until the Apple and Firebase credentials
// exist (see mobile/README.md). Turning them on before then crashes the
// Android app, so the switch lives in config.js: PUSH_ENABLED.
import { api, session } from "./api.js";

const cap = window.Capacitor;
window.JORDAN_PUSH_READY = false;

if (cap?.isNativePlatform?.()) {
  const plugin = (name) => cap.registerPlugin ? cap.registerPlugin(name) : cap.Plugins?.[name];
  const platform = cap.getPlatform();

  plugin("SplashScreen")?.hide?.().catch?.(() => {});
  plugin("StatusBar")?.setStyle?.({ style: "DARK" }).catch?.(() => {});

  // Links like https://app.projectjordanthomas.com/#/join?code=ABCD open here.
  plugin("App")?.addListener?.("appUrlOpen", ({ url }) => {
    try {
      const target = new URL(url);
      if (target.hash) location.hash = target.hash;
    } catch {}
  });

  if (window.JORDAN?.pushEnabled) {
    const push = plugin("PushNotifications");
    const setup = async () => {
      if (!session.token) return;
      let permission = await push.checkPermissions();
      if (permission.receive === "prompt") permission = await push.requestPermissions();
      if (permission.receive !== "granted") return;
      await push.register();
    };
    push.addListener("registration", async ({ value }) => {
      try {
        const result = await api.post("/me/devices", { platform, token: value });
        window.JORDAN_PUSH_READY = result.pushConfigured;
      } catch {}
    });
    push.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const data = notification?.data ?? {};
      if (data.alertId) location.hash = "/alerts/" + data.alertId;
      else if (typeof data.link === "string" && data.link.startsWith("/")) location.hash = data.link;
    });
    if (platform === "android") {
      push.createChannel?.({ id: "jordan-emergency", name: "Emergency alerts", importance: 5, sound: "default", vibration: true, visibility: 1 }).catch(() => {});
      push.createChannel?.({ id: "jordan-alerts", name: "Safety alerts", importance: 4, vibration: true, visibility: 1 }).catch(() => {});
    }
    setup().catch(() => {});
    window.addEventListener("hashchange", () => setup().catch(() => {}), { once: true });
  }
}

// App lock: Face ID, fingerprint or the phone passcode before JORDAN opens.
// Off unless the person turns it on in Me, Security. The lock screen always
// keeps a way to call 911, and safety alerts still appear on top of it.
if (cap?.isNativePlatform?.()) {
  const plugin = (name) => cap.registerPlugin ? cap.registerPlugin(name) : cap.Plugins?.[name];
  const bio = plugin("BiometricAuthNative");
  const KEY = "jordan.appLock";
  const enabled = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
  const KIND = { 1: "Touch ID", 2: "Face ID", 3: "fingerprint", 4: "face unlock", 5: "iris" };
  let unlocking = false;
  let hiddenAt = 0;

  const unlock = async () => {
    if (unlocking) return;
    unlocking = true;
    try {
      await bio.internalAuthenticate({ reason: "Open JORDAN", cancelTitle: "Cancel", allowDeviceCredential: true, iosFallbackTitle: "Use passcode", androidTitle: "Open JORDAN", androidConfirmationRequired: false });
      document.getElementById("app-lock")?.remove();
    } catch {
      // Stay locked; the button tries again.
    } finally {
      unlocking = false;
    }
  };

  const lock = () => {
    if (!enabled() || document.getElementById("app-lock")) return;
    const cover = document.createElement("div");
    cover.id = "app-lock";
    cover.className = "app-lock";
    cover.setAttribute("role", "dialog");
    cover.setAttribute("aria-label", "JORDAN is locked");
    const title = document.createElement("p");
    title.className = "sign-title";
    title.textContent = "JORDAN is locked";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "btn block big";
    open.textContent = "Unlock";
    open.addEventListener("click", unlock);
    const call = document.createElement("a");
    call.className = "btn hazard block";
    call.href = "tel:911";
    call.textContent = "Emergency: call 911";
    cover.append(title, open, call);
    document.body.append(cover);
    unlock();
  };

  bio?.checkBiometry?.().then((info) => {
    const available = Boolean(info?.isAvailable || info?.deviceIsSecure);
    window.JORDAN_LOCK = {
      available,
      kind: KIND[info?.biometryType] ?? "your phone passcode",
      enabled,
      async setEnabled(on) {
        if (on) await bio.internalAuthenticate({ reason: "Turn on app lock", cancelTitle: "Cancel", allowDeviceCredential: true, androidTitle: "Turn on app lock" });
        try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch {}
      },
    };
    if (available && enabled()) lock();
  }).catch(() => {});

  // Lock again after a minute in the background.
  plugin("App")?.addListener?.("appStateChange", ({ isActive }) => {
    if (!isActive) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 60000) lock();
  });
}
