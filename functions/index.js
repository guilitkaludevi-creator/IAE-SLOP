const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { logger } = require("firebase-functions");
const admin = require("firebase-admin");
const crypto = require("crypto");

admin.initializeApp();

const stripeSecret = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");

// Allowlist stricte des origines CORS (suppression de Access-Control-Allow-Origin: "*")
const ALLOWED_ORIGINS = new Set([
  "https://guilitkaludevi-creator.github.io",
  "https://iae-slop-3f7be.web.app",
  "https://iae-slop-3f7be.firebaseapp.com",
]);

const PRIMARY_ORIGIN = "https://guilitkaludevi-creator.github.io";

// Métriques runtime structurées (en mémoire par instance)
const metrics = {
  startedAt: new Date().toISOString(),
  requests: 0,
  errors: 0,
  rateLimited: 0,
  webhookDuplicates: 0,
  webhookProcessed: 0,
};

// Rate limiter fenêtre glissante (mémoire bornée anti-DoS)
const rateBuckets = new Map();
const MAX_BUCKETS = 2000;

function checkRateLimit(key, maxRequests = 20, windowMs = 60_000) {
  const now = Date.now();
  if (rateBuckets.size > MAX_BUCKETS) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now - v.start > windowMs) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start > windowMs) {
    rateBuckets.set(key, { start: now, count: 1 });
    return { allowed: true, remaining: maxRequests - 1 };
  }
  bucket.count += 1;
  if (bucket.count > maxRequests) {
    metrics.rateLimited += 1;
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((bucket.start + windowMs - now) / 1000) };
  }
  return { allowed: true, remaining: maxRequests - bucket.count };
}

function getClientIp(req) {
  const xff = String(req.headers["x-forwarded-for"] || "");
  return (xff.split(",")[0] || req.ip || "unknown").trim();
}

function structuredLog(level, event, data = {}) {
  const payload = {
    ts: new Date().toISOString(),
    service: "mosaique-sante-functions",
    event,
    ...data,
  };
  if (level === "error") logger.error(event, payload);
  else if (level === "warn") logger.warn(event, payload);
  else logger.info(event, payload);
}

function emitAlert(event, data = {}) {
  structuredLog("error", event, { severity: "CRITICAL", alert: true, ...data });
}

function corsHeaders(origin) {
  const safeOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": safeOrigin,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Idempotency-Key",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "X-Content-Type-Options": "nosniff",
  };
}

async function withRetryBackoff(fn, label, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const transient =
        err?.statusCode === 429 ||
        (typeof err?.statusCode === "number" && err.statusCode >= 500) ||
        err?.type === "StripeConnectionError";
      if (!transient || attempt === retries) break;
      const delayMs = Math.pow(2, attempt - 1) * 350 + Math.floor(Math.random() * 150);
      structuredLog("warn", "retry_backoff", { label, attempt, delayMs, error: err?.message });
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

function isAllowedPriceId(priceId) {
  if (!/^price_[A-Za-z0-9]{10,64}$/.test(priceId)) return false;
  const rawList = String(process.env.ALLOWED_STRIPE_PRICE_IDS || "").trim();
  if (!rawList) return true; // format strict validé si allowlist non renseignée en env
  const allowed = new Set(rawList.split(",").map((s) => s.trim()).filter(Boolean));
  return allowed.has(priceId);
}

/**
 * 1. Health Check & Métriques (Vidéo 11.19.42)
 */
exports.health = onRequest({ cors: false }, async (req, res) => {
  const started = Date.now();
  res.set(corsHeaders(req.headers.origin));
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée" });

  let firestoreOk = false;
  try {
    await admin.firestore().collection("_health").doc("ping").get();
    firestoreOk = true;
  } catch (err) {
    structuredLog("warn", "health_firestore_warn", { error: err?.message });
  }

  const body = {
    status: firestoreOk ? "ok" : "degraded",
    service: "mosaique-sante-functions",
    timestamp: new Date().toISOString(),
    latencyMs: Date.now() - started,
    checks: { firestore: firestoreOk ? "ok" : "unreachable" },
    metrics: { ...metrics },
  };
  return res.status(firestoreOk ? 200 : 503).json(body);
});

/**
 * 2. Création de session Stripe Checkout (auth + rate limit + allowlist priceId + retry + idempotence)
 */
exports.createCheckoutSession = onRequest({ cors: false, secrets: [stripeSecret] }, async (req, res) => {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  metrics.requests += 1;
  res.set(corsHeaders(req.headers.origin));
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).json({ error: "Méthode non autorisée" });

  const ip = getClientIp(req);
  const rlIp = checkRateLimit(`checkout:ip:${ip}`, 15, 60_000);
  if (!rlIp.allowed) {
    res.set("Retry-After", String(rlIp.retryAfterSec));
    emitAlert("rate_limit_exceeded", { route: "createCheckoutSession", requestId, scope: "ip" });
    return res.status(429).json({ error: "Trop de requêtes. Veuillez patienter." });
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return res.status(401).json({ error: "Authentification requise" });

  let decoded;
  try {
    decoded = await admin.auth().verifyIdToken(authHeader.slice(7));
  } catch {
    return res.status(401).json({ error: "Session Firebase invalide" });
  }

  const rlUid = checkRateLimit(`checkout:uid:${decoded.uid}`, 8, 60_000);
  if (!rlUid.allowed) {
    res.set("Retry-After", String(rlUid.retryAfterSec));
    return res.status(429).json({ error: "Trop de tentatives de paiement. Patientez 1 minute." });
  }

  const priceId = typeof req.body?.priceId === "string" ? req.body.priceId.trim() : "";
  if (!isAllowedPriceId(priceId)) {
    return res.status(400).json({ error: "Price ID Stripe manquant ou non autorisé" });
  }

  const stripe = require("stripe")(stripeSecret.value());
  const idempotencyKey =
    typeof req.headers["x-idempotency-key"] === "string" && req.headers["x-idempotency-key"].length >= 8
      ? req.headers["x-idempotency-key"].slice(0, 128)
      : `checkout:${decoded.uid}:${priceId}:${Math.floor(Date.now() / 60_000)}`;

  const successUrl = `${PRIMARY_ORIGIN}/IAE-SLOP/?checkout=success&session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${PRIMARY_ORIGIN}/IAE-SLOP/?checkout=cancel`;

  try {
    const customerSearch = await withRetryBackoff(
      () => stripe.customers.search({ query: `metadata["firebase_uid"]:"${decoded.uid}"` }),
      "stripe_customer_search"
    );
    let customerId = customerSearch.data[0]?.id;
    if (!customerId) {
      const customer = await withRetryBackoff(
        () => stripe.customers.create({ email: decoded.email, metadata: { firebase_uid: decoded.uid } }),
        "stripe_customer_create"
      );
      customerId = customer.id;
    }

    const session = await withRetryBackoff(
      () =>
        stripe.checkout.sessions.create(
          {
            mode: "subscription",
            customer: customerId,
            line_items: [{ price: priceId, quantity: 1 }],
            success_url: successUrl,
            cancel_url: cancelUrl,
            allow_promotion_codes: true,
            metadata: { firebase_uid: decoded.uid },
            subscription_data: { metadata: { firebase_uid: decoded.uid } },
          },
          { idempotencyKey }
        ),
      "stripe_checkout_create"
    );

    structuredLog("info", "checkout_created", {
      requestId,
      uid: decoded.uid,
      latencyMs: Date.now() - started,
      status: 200,
    });
    return res.status(200).json({ url: session.url });
  } catch (error) {
    metrics.errors += 1;
    emitAlert("checkout_error", { requestId, uid: decoded.uid, error: error?.message });
    return res.status(500).json({ error: "Impossible d'ouvrir Stripe Checkout" });
  }
});

/**
 * 3. Activation code Premium — CORRIGÉ : exportée au top-level (était imbriquée dans stripeWebhook !)
 */
exports.redeemPremiumCode = onRequest({ cors: false }, async (req, res) => {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  metrics.requests += 1;
  res.set(corsHeaders(req.headers.origin));
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).json({ error: "Méthode non autorisée" });

  const ip = getClientIp(req);
  const rl = checkRateLimit(`redeem:ip:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    res.set("Retry-After", String(rl.retryAfterSec));
    emitAlert("rate_limit_exceeded", { route: "redeemPremiumCode", requestId, scope: "ip" });
    return res.status(429).json({ error: "Trop de tentatives. Patientez 1 minute." });
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return res.status(401).json({ error: "Connexion requise" });

  let decoded;
  try {
    decoded = await admin.auth().verifyIdToken(authHeader.slice(7));
  } catch {
    return res.status(401).json({ error: "Session invalide" });
  }
  if (!decoded.email_verified) {
    return res.status(403).json({ error: "Veuillez valider votre adresse email." });
  }

  const code = String(req.body?.code || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{6,40}$/.test(code)) {
    return res.status(400).json({ error: "Format de code invalide." });
  }

  const codeHash = crypto.createHash("sha256").update(code).digest("hex");
  const db = admin.firestore();
  const codeRef = db.collection("access_codes").doc(codeHash);

  try {
    let expiresAtMs = null;
    let alreadyRedeemed = false;

    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(codeRef);
      if (!snap.exists) {
        const err = new Error("CODE_NOT_FOUND");
        err.status = 404;
        throw err;
      }
      const data = snap.data();
      if (data.active !== true) {
        const err = new Error("CODE_DISABLED");
        err.status = 403;
        throw err;
      }
      if (data.expiresAt && data.expiresAt.toMillis() < Date.now()) {
        const err = new Error("CODE_EXPIRED");
        err.status = 410;
        throw err;
      }
      expiresAtMs = data.expiresAt ? data.expiresAt.toMillis() : null;

      // Idempotence : si déjà activé par ce même UID, ne pas incrémenter une 2e fois
      if (data.usedBy && data.usedBy[decoded.uid] === true) {
        alreadyRedeemed = true;
        return;
      }

      const used = Number(data.usedCount || 0);
      if (typeof data.maxUses === "number" && used >= data.maxUses) {
        const err = new Error("LIMIT_REACHED");
        err.status = 409;
        throw err;
      }

      transaction.set(
        codeRef,
        {
          usedCount: used + 1,
          usedBy: { [decoded.uid]: true },
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    await admin.auth().setCustomUserClaims(decoded.uid, {
      premium: true,
      verifiedPaid: false,
      premiumSource: "access-code",
      premiumUntil: expiresAtMs,
      plan: "premium",
    });

    await db.collection("premium_activations").doc(decoded.uid).set(
      {
        source: "access-code",
        codeHash,
        activatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    structuredLog("info", "redeem_success", {
      requestId,
      uid: decoded.uid,
      alreadyRedeemed,
      latencyMs: Date.now() - started,
      status: 200,
    });
    return res.status(200).json({ success: true, alreadyRedeemed, expiresAt: expiresAtMs });
  } catch (err) {
    if (err?.status === 404) return res.status(404).json({ error: "Code Premium inconnu." });
    if (err?.status === 403) return res.status(403).json({ error: "Ce code est désactivé." });
    if (err?.status === 410) return res.status(410).json({ error: "Ce code est expiré." });
    if (err?.status === 409) return res.status(409).json({ error: "Ce code a atteint sa limite d’utilisation." });
    metrics.errors += 1;
    emitAlert("redeem_error", { requestId, uid: decoded.uid, error: err?.message });
    return res.status(500).json({ error: "Erreur lors de l'activation du code." });
  }
});

/**
 * 4. Webhook Stripe avec vérification de signature + déduplication atomique (idempotence)
 */
exports.stripeWebhook = onRequest({ secrets: [stripeSecret, stripeWebhookSecret] }, async (req, res) => {
  const started = Date.now();
  metrics.requests += 1;
  const stripe = require("stripe")(stripeSecret.value());
  const signature = req.headers["stripe-signature"];

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, signature, stripeWebhookSecret.value());
  } catch (error) {
    emitAlert("stripe_webhook_invalid_signature", { error: error?.message });
    return res.status(400).send("Signature invalide");
  }

  const db = admin.firestore();
  const eventRef = db.collection("processed_stripe_events").doc(event.id);

  try {
    // Idempotence stricte : ignorer un événement Stripe déjà traité
    let isDuplicate = false;
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(eventRef);
      if (existing.exists) {
        isDuplicate = true;
        return;
      }
      tx.set(eventRef, {
        type: event.type,
        receivedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    if (isDuplicate) {
      metrics.webhookDuplicates += 1;
      structuredLog("info", "webhook_duplicate_skipped", { eventId: event.id, type: event.type });
      return res.status(200).send("Already processed");
    }

    if (
      [
        "checkout.session.completed",
        "invoice.paid",
        "customer.subscription.updated",
        "customer.subscription.deleted",
      ].includes(event.type)
    ) {
      const object = event.data.object;
      const subscription =
        event.type === "checkout.session.completed"
          ? await withRetryBackoff(
              () => stripe.subscriptions.retrieve(object.subscription),
              "stripe_subscription_retrieve"
            )
          : object;

      let firebaseUid = subscription.metadata?.firebase_uid || object.metadata?.firebase_uid;
      if (!firebaseUid && object.customer) {
        const customer = await withRetryBackoff(
          () => stripe.customers.retrieve(object.customer),
          "stripe_customer_retrieve"
        );
        firebaseUid = customer.metadata?.firebase_uid;
      }
      if (!firebaseUid) {
        structuredLog("warn", "webhook_missing_uid", { eventId: event.id, type: event.type });
        return res.status(200).send("Aucun UID associé");
      }

      const active = ["active", "trialing"].includes(subscription.status);
      await admin.auth().setCustomUserClaims(firebaseUid, {
        premium: active,
        premiumUntil: active && subscription.current_period_end ? subscription.current_period_end * 1000 : null,
        plan: active ? "premium" : "freemium",
      });

      await db.collection("subscriptions").doc(firebaseUid).set(
        {
          status: subscription.status,
          customerId: typeof object.customer === "string" ? object.customer : null,
          subscriptionId: subscription.id,
          priceId: subscription.items?.data?.[0]?.price?.id || null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    metrics.webhookProcessed += 1;
    structuredLog("info", "webhook_processed", {
      eventId: event.id,
      type: event.type,
      latencyMs: Date.now() - started,
    });
    return res.status(200).send("OK");
  } catch (error) {
    metrics.errors += 1;
    // Libérer le verrou d'idempotence pour permettre le retry Stripe légitime
    await eventRef.delete().catch(() => {});
    emitAlert("stripe_webhook_error", { eventId: event.id, type: event.type, error: error?.message });
    return res.status(500).send("Erreur interne");
  }
});
