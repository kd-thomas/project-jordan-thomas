// Email and text messages. JORDAN works without them; each feature that can
// use them (password reset, invitations, texts to people who have not
// answered an emergency alert, the weekly summary) switches on when the
// provider's secrets are set:
//
//   Email:  EMAIL_FROM (for example "JORDAN <alerts@example.com>") and one of
//           RESEND_API_KEY (Resend) or POSTMARK_TOKEN (Postmark)
//   Texts:  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (a Twilio
//           number in +1 format, or a Messaging Service SID starting MG)
//   Links:  APP_ORIGIN (default https://app.projectjordanthomas.com)
//
// Another provider only needs its own small send function below.

import { recordServiceEvent } from "./integrations.mjs";

export const appOrigin = (env) => (env.APP_ORIGIN || "https://app.projectjordanthomas.com").replace(/\/$/, "");

const emailProviders = {
  async resend(env, fetcher, { to, subject, text }) {
    return fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
    });
  },
  async postmark(env, fetcher, { to, subject, text }) {
    return fetcher("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { "X-Postmark-Server-Token": env.POSTMARK_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ From: env.EMAIL_FROM, To: to, Subject: subject, TextBody: text, MessageStream: "outbound" }),
    });
  },
};

async function twilio(env, fetcher, { to, text }) {
  const form = new URLSearchParams({ To: to, Body: text });
  form.set(String(env.TWILIO_FROM).startsWith("MG") ? "MessagingServiceSid" : "From", env.TWILIO_FROM);
  return fetcher("https://api.twilio.com/2010-04-01/Accounts/" + env.TWILIO_ACCOUNT_SID + "/Messages.json", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(env.TWILIO_ACCOUNT_SID + ":" + env.TWILIO_AUTH_TOKEN), "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
}

function emailProvider(env) {
  if (!env.EMAIL_FROM) return null;
  if (env.RESEND_API_KEY) return "resend";
  if (env.POSTMARK_TOKEN) return "postmark";
  return null;
}

export function messagingStatus(env) {
  return {
    email: emailProvider(env),
    sms: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM ? "twilio" : null,
  };
}

// US numbers typed as (614) 555-0101 become +16145550101. Returns null when
// the number cannot be texted.
export function phoneE164(raw) {
  const digits = String(raw ?? "").replace(/[^0-9+]/g, "");
  if (/^\+[1-9][0-9]{7,14}$/.test(digits)) return digits;
  const local = digits.replace(/^\+/, "");
  if (/^[2-9][0-9]{9}$/.test(local)) return "+1" + local;
  if (/^1[2-9][0-9]{9}$/.test(local)) return "+" + local;
  return null;
}

const fetcherFor = (env) => env.MESSAGE_FETCH ?? ((...a) => fetch(...a));

// Each returns true when the provider accepted the message. Failures are
// recorded on the System health screen and never stop the feature using them.
export async function sendEmail(env, message) {
  const provider = emailProvider(env);
  if (!provider || !message.to) return false;
  try {
    const response = await emailProviders[provider](env, fetcherFor(env), message);
    if (!response.ok) throw new Error(provider + " " + response.status);
    return true;
  } catch (error) {
    await recordServiceEvent(env, "email.failed", false, null, String(error.message).slice(0, 200)).catch(() => {});
    return false;
  }
}

export async function sendText(env, { to, text }) {
  const number = phoneE164(to);
  if (!messagingStatus(env).sms || !number) return false;
  try {
    const response = await twilio(env, fetcherFor(env), { to: number, text: text.slice(0, 600) });
    if (!response.ok) throw new Error("twilio " + response.status);
    return true;
  } catch (error) {
    await recordServiceEvent(env, "sms.failed", false, null, String(error.message).slice(0, 200)).catch(() => {});
    return false;
  }
}
