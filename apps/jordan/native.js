// Native iOS and Android glue. Does nothing in a web browser.
//
// Push notifications stay off until Kay's Apple and Firebase credentials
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
      const alertId = notification?.data?.alertId;
      if (alertId) location.hash = "/alerts/" + alertId;
    });
    if (platform === "android") {
      push.createChannel?.({ id: "jordan-emergency", name: "Emergency alerts", importance: 5, sound: "default", vibration: true, visibility: 1 }).catch(() => {});
      push.createChannel?.({ id: "jordan-alerts", name: "Safety alerts", importance: 4, vibration: true, visibility: 1 }).catch(() => {});
    }
    setup().catch(() => {});
    window.addEventListener("hashchange", () => setup().catch(() => {}), { once: true });
  }
}
