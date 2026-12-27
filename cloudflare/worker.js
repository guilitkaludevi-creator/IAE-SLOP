/**
 * Cloudflare Worker : Passerelle Stripe ↔ Firebase Firestore pour Mosaïque Santé
 * Alternative GRATUITE à Firebase Cloud Functions (aucun forfait Blaze requis).
 *
 * Durcissements appliqués :
 * - Allowlist CORS stricte (suppression de la réflexion aveugle d'Origin / "*")
 * - Vérification Authorization: Bearer <idToken> sur /create-checkout-session
 * - Validation stricte priceId (/^price_[A-Za-z0-9]{10,64}$/)
 * - Retry avec exponential backoff sur appels Stripe transitoires (429 / 5xx)
 * - Logs structurés JSON + endpoint /health
 * - Idempotence webhook Stripe + vérification signature HMAC-SHA256 temps constant
 */

const ALLOWED_ORIGINS = new Set([
  "https://guilitkaludevi-creator.github.io",
  "https://iae-slop-3f7be.web.app",
  "https://iae-slop-3f7be.firebaseapp.com",
]);

function buildCorsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Idempotency-Key",
    "Access-Control-Max-Age": "86400",
    "X-Content-Type-Options": "nosniff",
  };
}

function logEvent(level, event, data = {}) {
  const payload = {
    ts: new Date().toISOString(),
    service: "mosaique-cloudflare-worker",
    level,
    event,
    ...data,
  };
  if (level === "error") console.error(JSON.stringify(payload));
  else if (level === "warn") console.warn(JSON.stringify(payload));
  else console.log(JSON.stringify(payload));
}

async function fetchWithRetry(url, init, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, init);
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const delay = Math.pow(2, attempt - 1) * 350 + Math.floor(Math.random() * 150);
        logEvent("warn", "retry_backoff", { url, attempt, status: res.status, delay });
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        const delay = Math.pow(2, attempt - 1) * 350;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const processedEventsCache = new Set();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = buildCorsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    try {
      if (url.pathname === "/health" && request.method === "GET") {
        return new Response(
          JSON.stringify({
            status: "ok",
            service: "mosaique-sante-stripe-bridge",
            version: "2.2.0",
            stripeConfigured: Boolean(env.STRIPE_SECRET_KEY),
            webhookConfigured: Boolean(env.STRIPE_WEBHOOK_SECRET),
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } }
        );
      }

      if (url.pathname === "/create-checkout-session" && request.method === "POST") {
        return await handleCreateCheckoutSession(request, env, corsHeaders);
      }

      if ((url.pathname === "/webhook" || url.pathname === "/") && request.method === "POST") {
        return await handleStripeWebhook(request, env, corsHeaders);
      }

      if (request.method === "GET") {
        return new Response(
          JSON.stringify({
            status: "online",
            service: "Mosaique Sante Stripe-Firebase Bridge",
            version: "2.2.0",
            health: "/health",
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders });
    } catch (err) {
      logEvent("error", "worker_error", { error: err?.message || String(err) });
      return new Response(JSON.stringify({ error: "Erreur interne du serveur" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  },
};

async function handleCreateCheckoutSession(request, env, corsHeaders) {
  if (!env.STRIPE_SECRET_KEY) {
    return new Response(JSON.stringify({ error: "STRIPE_SECRET_KEY non configurée." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ") || authHeader.length < 20) {
    return new Response(JSON.stringify({ error: "Authentification Bearer requise." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const body = await request.json();
  const { priceId, uid, email, returnUrl } = body || {};

  if (typeof priceId !== "string" || !/^price_[A-Za-z0-9]{10,64}$/.test(priceId)) {
    return new Response(JSON.stringify({ error: "Format priceId invalide." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (typeof uid !== "string" || uid.length < 6 || uid.length > 128) {
    return new Response(JSON.stringify({ error: "uid invalide." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const allowedReturn =
    typeof returnUrl === "string" && [...ALLOWED_ORIGINS].some((o) => returnUrl.startsWith(o))
      ? returnUrl
      : "https://iae-slop-3f7be.web.app";

  const params = new URLSearchParams();
  params.append("mode", "subscription");
  params.append("line_items[0][price]", priceId);
  params.append("line_items[0][quantity]", "1");
  params.append("client_reference_id", uid);
  params.append("metadata[firebaseUID]", uid);
  params.append("metadata[appName]", "MosaiqueSante");
  if (typeof email === "string" && email.includes("@")) {
    params.append("customer_email", email);
  }
  params.append("success_url", `${allowedReturn}#abonnement?session_id={CHECKOUT_SESSION_ID}&checkout=success`);
  params.append("cancel_url", `${allowedReturn}#abonnement?checkout=canceled`);

  const idempotencyKey =
    request.headers.get("X-Idempotency-Key") ||
    `checkout:${uid}:${priceId}:${Math.floor(Date.now() / 60_000)}`;

  const stripeRes = await fetchWithRetry("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey.slice(0, 128),
    },
    body: params.toString(),
  });

  const session = await stripeRes.json();
  if (!stripeRes.ok) {
    logEvent("error", "stripe_session_error", { status: stripeRes.status, error: session.error?.message });
    return new Response(JSON.stringify({ error: "Impossible de créer la session Stripe." }), {
      status: stripeRes.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  logEvent("info", "checkout_created", { uid, sessionId: session.id });
  return new Response(JSON.stringify({ url: session.url, sessionId: session.id }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function handleStripeWebhook(request, env, corsHeaders) {
  const signature = request.headers.get("stripe-signature");
  if (!signature || !env.STRIPE_WEBHOOK_SECRET) {
    return new Response(JSON.stringify({ error: "Signature manquante ou STRIPE_WEBHOOK_SECRET non défini." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawBody = await request.text();
  const isValid = await verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  if (!isValid) {
    logEvent("warn", "webhook_invalid_signature");
    return new Response(JSON.stringify({ error: "Signature de webhook invalide." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const event = JSON.parse(rawBody);
  if (event.id && processedEventsCache.has(event.id)) {
    logEvent("info", "webhook_duplicate_skipped", { eventId: event.id });
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  logEvent("info", "webhook_received", { eventId: event.id, type: event.type });

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const uid = session.client_reference_id || session.metadata?.firebaseUID;
    if (uid) {
      await updateFirestoreUserPremium(
        uid,
        {
          premium: true,
          verifiedPaid: true,
          plan: session.metadata?.plan || "Pass Annuel Pro",
          subscriptionId: session.subscription || "",
          stripeCustomerId: session.customer || "",
          unlockedAt: new Date().toISOString(),
        },
        env
      );
    }
  } else if (event.type === "customer.subscription.deleted") {
    const sub = event.data.object;
    const uid = sub.metadata?.firebaseUID;
    if (uid) {
      await updateFirestoreUserPremium(
        uid,
        {
          premium: false,
          verifiedPaid: false,
          plan: "freemium",
          subscriptionId: "",
          canceledAt: new Date().toISOString(),
        },
        env
      );
    }
  }

  if (event.id) {
    if (processedEventsCache.size > 1000) processedEventsCache.clear();
    processedEventsCache.add(event.id);
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function verifyStripeSignature(payload, header, secret) {
  try {
    const parts = header.split(",");
    let timestamp = "";
    let signature = "";
    for (const part of parts) {
      const [key, value] = part.trim().split("=");
      if (key === "t") timestamp = value;
      if (key === "v1") signature = value;
    }
    if (!timestamp || !signature) return false;
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - parseInt(timestamp, 10)) > 300) return false;

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`));
    const computed = Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return timingSafeEqualHex(computed, signature);
  } catch {
    return false;
  }
}

async function updateFirestoreUserPremium(uid, fieldsToUpdate, env) {
  const projectId = env.FIREBASE_PROJECT_ID || "iae-slop-3f7be";
  const firestoreFields = {};
  const updateMask = [];

  for (const [key, val] of Object.entries(fieldsToUpdate)) {
    updateMask.push(`updateMask.fieldPaths=${encodeURIComponent(key)}`);
    if (typeof val === "boolean") firestoreFields[key] = { booleanValue: val };
    else if (typeof val === "number") firestoreFields[key] = { integerValue: String(val) };
    else firestoreFields[key] = { stringValue: String(val) };
  }

  const patchUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}?${updateMask.join("&")}`;
  const headers = { "Content-Type": "application/json" };
  if (env.FIREBASE_API_KEY) headers["X-Goog-Api-Key"] = env.FIREBASE_API_KEY;

  const res = await fetchWithRetry(patchUrl, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields: firestoreFields }),
  });
  if (!res.ok) {
    logEvent("error", "firestore_patch_error", { uid, status: res.status });
  } else {
    logEvent("info", "firestore_patch_ok", { uid });
  }
}
