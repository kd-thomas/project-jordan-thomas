// Push notifications to the JORDAN iOS and Android apps.
//
// iOS goes straight to Apple (APNs, token-based auth with a .p8 key).
// Android goes to Firebase Cloud Messaging (HTTP v1, service account).
// Each side switches on when its secrets exist:
//
//   APNS_KEY        contents of the AuthKey_XXXX.p8 file from Apple
//   APNS_KEY_ID     the key's 10-character id
//   APNS_TEAM_ID    the Apple developer team id
//   APNS_TOPIC      the app's bundle id (default com.projectjordanthomas.jordan)
//   APNS_SANDBOX    "true" for builds installed from Xcode (development)
//   FCM_SERVICE_ACCOUNT  the Firebase service-account JSON, whole
//
// Push never replaces the in-app alert and acknowledgement: it is a nudge to
// open JORDAN. Phones that Apple or Google say are gone are forgotten here.

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (text) => b64url(enc.encode(text));

function pemBytes(pem) {
  const body = String(pem).replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

async function signJwt(header, claims, pem, algorithm) {
  const input = b64urlText(JSON.stringify(header)) + "." + b64urlText(JSON.stringify(claims));
  const params = algorithm === "ES256" ? { name: "ECDSA", namedCurve: "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(pem), params, false, ["sign"]);
  const signature = await crypto.subtle.sign(algorithm === "ES256" ? { name: "ECDSA", hash: "SHA-256" } : "RSASSA-PKCS1-v1_5", key, enc.encode(input));
  return input + "." + b64url(signature); // WebCrypto ECDSA gives the raw r||s form JWT expects.
}

// Tokens are reused while fresh: Apple refuses new ones more often than every
// 20 minutes, and Google's access tokens last an hour.
const cache = new Map();
async function cached(key, maxAgeMs, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.value;
  const value = await make();
  cache.set(key, { at: Date.now(), value });
  return value;
}

export const URGENT = new Set(["emergency", "critical"]);

// ---- Apple ------------------------------------------------------------------------

function apnsToken(env) {
  return cached("apns:" + env.APNS_KEY_ID, 40 * 60e3, () =>
    signJwt({ alg: "ES256", kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }, env.APNS_KEY, "ES256"));
}

async function sendApple(env, fetcher, token, message) {
  const host = env.APNS_SANDBOX === "true" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  const urgent = URGENT.has(message.severity);
  const payload = {
    aps: { alert: { title: message.title, body: message.body }, sound: "default", "thread-id": message.alertId ? "alerts" : "jordan" },
    ...(message.link ? { link: message.link } : {}),
    ...(message.alertId ? { alertId: message.alertId } : {}),
  };
  const response = await fetcher(host + "/3/device/" + token, {
    method: "POST",
    headers: {
      authorization: "bearer " + (await apnsToken(env)),
      "apns-topic": env.APNS_TOPIC || "com.projectjordanthomas.jordan",
      "apns-push-type": "alert",
      "apns-priority": "10",
      // An alert that cannot be delivered within the hour is no longer useful as a push.
      "apns-expiration": String(Math.floor(Date.now() / 1000) + (urgent ? 3600 : 6 * 3600)),
      ...(message.alertId ? { "apns-collapse-id": message.alertId.slice(0, 64) } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (response.ok) return "sent";
  const reason = (await response.json().catch(() => null))?.reason ?? "";
  if (response.status === 410 || ["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"].includes(reason)) return "gone";
  if (response.status === 429 || response.status >= 500) return "retry";
  throw new Error("Apple refused the push: " + response.status + " " + reason);
}

// ---- Google ------------------------------------------------------------------------

function serviceAccount(env) {
  const account = typeof env.FCM_SERVICE_ACCOUNT === "string" ? JSON.parse(env.FCM_SERVICE_ACCOUNT) : env.FCM_SERVICE_ACCOUNT;
  if (!account?.client_email || !account?.private_key || !account?.project_id) throw new Error("FCM_SERVICE_ACCOUNT is missing client_email, private_key or project_id.");
  return account;
}

function googleToken(env, fetcher) {
  const account = serviceAccount(env);
  return cached("fcm:" + account.client_email, 50 * 60e3, async () => {
    const iat = Math.floor(Date.now() / 1000);
    const assertion = await signJwt({ alg: "RS256", typ: "JWT" }, {
      iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600,
    }, account.private_key, "RS256");
    const response = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + assertion,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.access_token) throw new Error("Google did not issue a push token: " + response.status + " " + (data?.error ?? ""));
    return data.access_token;
  });
}

async function sendGoogle(env, fetcher, token, message) {
  const account = serviceAccount(env);
  const urgent = URGENT.has(message.severity);
  const data = Object.fromEntries(Object.entries({ link: message.link, alertId: message.alertId, severity: message.severity }).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
  const response = await fetcher("https://fcm.googleapis.com/v1/projects/" + account.project_id + "/messages:send", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await googleToken(env, fetcher)), "Content-Type": "application/json" },
    body: JSON.stringify({ message: {
      token, data,
      notification: { title: message.title, body: message.body },
      android: {
        priority: "HIGH", ttl: (urgent ? 3600 : 6 * 3600) + "s",
        ...(message.alertId ? { collapse_key: message.alertId } : {}),
        // Channels are created by the app (see apps/jordan/native.js).
        notification: { channel_id: urgent ? "jordan-emergency" : "jordan-alerts", default_sound: true },
      },
    } }),
  });
  if (response.ok) return "sent";
  const error = (await response.json().catch(() => null))?.error;
  const code = error?.details?.find?.((d) => d.errorCode)?.errorCode ?? error?.status ?? "";
  if (response.status === 404 || code === "UNREGISTERED") return "gone";
  if (response.status === 400 && /token/i.test(error?.message ?? "")) return "gone";
  if (response.status === 429 || response.status >= 500 || code === "UNAVAILABLE" || code === "QUOTA_EXCEEDED") return "retry";
  throw new Error("Firebase refused the push: " + response.status + " " + code);
}

// ---- Sender -----------------------------------------------------------------------

export class PushRetry extends Error {
  constructor(userIds, detail) {
    super("Some pushes did not go out: " + detail);
    this.userIds = userIds;
  }
}

export function pushStatus(env) {
  return {
    ios: Boolean(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID),
    android: Boolean(env.FCM_SERVICE_ACCOUNT),
  };
}

// Returns a sender for env.PUSH, or null when neither side is set up.
export function createPushSender(env, fetcher = env.PUSH_FETCH ?? ((...a) => fetch(...a))) {
  const ready = pushStatus(env);
  if (!ready.ios && !ready.android) return null;
  return {
    ready,
    // Sends to every registered phone of these people. Resolves with counts.
    // Throws PushRetry naming only the people whose phones should be tried again.
    async send(env, userIds, message) {
      const ids = [...new Set(userIds)].filter(Boolean);
      const counts = { sent: 0, gone: 0, skipped: 0, retry: 0 };
      if (!ids.length) return counts;
      const devices = [];
      for (let i = 0; i < ids.length; i += 90) {
        const chunk = ids.slice(i, i + 90);
        const { results } = await env.DB.prepare(`SELECT id, user_id, platform, push_token FROM devices WHERE user_id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all();
        devices.push(...results);
      }
      const retryUsers = new Set();
      const problems = [];
      const gone = [];
      await Promise.all(devices.map(async (d) => {
        const send = d.platform === "ios" && ready.ios ? sendApple : d.platform === "android" && ready.android ? sendGoogle : null;
        if (!send) { counts.skipped++; return; }
        try {
          const result = await send(env, fetcher, d.push_token, message);
          counts[result]++;
          if (result === "gone") gone.push(d.id);
          if (result === "retry") retryUsers.add(d.user_id);
        } catch (error) {
          // Network trouble is worth another try; a refusal is a set-up problem.
          if (error instanceof TypeError) { counts.retry++; retryUsers.add(d.user_id); }
          else problems.push(error.message);
        }
      }));
      if (gone.length) await env.DB.batch(gone.map((deviceId) => env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(deviceId)));
      if (retryUsers.size) throw new PushRetry([...retryUsers], counts.retry + " phone(s) could not be reached");
      if (problems.length && !counts.sent) throw new Error(problems[0]);
      return counts;
    },
  };
}
