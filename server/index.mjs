import http from 'node:http';
import crypto from 'node:crypto';
import webpush from 'web-push';

const PORT = Number(process.env.PORT || 3001);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';
const PUSH_ADMIN_SECRET = process.env.PUSH_ADMIN_SECRET || '';
const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@cigma.app';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_STORE_ENTRIES = 1000;

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

// shortcut: in-memory stores + rate limit map for single-instance start; swap to Postgres/Redis for multi-instance prod.
const statsStore = new Map();
const pushSubscriptions = new Set();
const rateLimitMap = new Map();

const CRISIS_REGEX = /\b(suicide|kill myself|self[- ]?harm|end my life|want to die|hurt myself)\b/i;

function isRateLimited(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const maxReq = 60;
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    if (rateLimitMap.size > MAX_STORE_ENTRIES) rateLimitMap.clear();
    rateLimitMap.set(ip, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > maxReq;
}

function timingSafeBearerMatch(authHeader, secret) {
  if (!secret || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return false;
  const provided = Buffer.from(authHeader.slice(7));
  const expected = Buffer.from(secret);
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(req, res, status, data, allowPublicGet = false) {
  const origin = req.headers.origin;
  const corsOrigin = allowPublicGet ? '*' : origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return sendJson(req, res, 204, {});

    const ip = req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      return sendJson(req, res, 429, { error: 'Too many requests' });
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    // Read-only stats endpoint for iOS Scriptable widget (require 16+ char high-entropy token)
    const statsMatch = url.pathname.match(/^\/api\/stats\/([a-zA-Z0-9_-]{12,64})$/);
    if (statsMatch) {
      const token = statsMatch[1];
      if (req.method === 'GET') {
        const data = statsStore.get(token) || {
          logDate: new Date().toISOString().slice(0, 10),
          smokedToday: 0,
          daysSmokeFree: 0,
          moneySaved: 0,
          currency: 'RM',
          cigarettesAvoided: 0,
          todayLimit: 0,
          daysUntilQuit: 0,
          nextMilestone: '24 Hours Free',
          updatedAt: new Date().toISOString()
        };
        return sendJson(req, res, 200, data, true);
      }
      if (req.method === 'POST') {
        const body = await readJson(req);
        if (statsStore.size >= MAX_STORE_ENTRIES && !statsStore.has(token)) {
          return sendJson(req, res, 507, { error: 'Stats store capacity reached' });
        }
        const record = {
          logDate: typeof body.logDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.logDate)
            ? body.logDate
            : new Date().toISOString().slice(0, 10),
          smokedToday: Math.max(0, Math.min(200, Number(body.smokedToday ?? 0))),
          daysSmokeFree: Math.max(0, Math.min(36500, Number(body.daysSmokeFree || 0))),
          moneySaved: Math.max(0, Math.min(1_000_000, Number(body.moneySaved || 0))),
          currency: String(body.currency || 'RM').slice(0, 4),
          cigarettesAvoided: Math.max(0, Math.min(10_000_000, Number(body.cigarettesAvoided || 0))),
          todayLimit: Math.max(0, Math.min(200, Number(body.todayLimit ?? 0))),
          daysUntilQuit: Math.max(0, Math.min(3650, Number(body.daysUntilQuit ?? 0))),
          nextMilestone: String(body.nextMilestone || '24 Hours Free').slice(0, 60),
          updatedAt: new Date().toISOString()
        };
        statsStore.set(token, record);
        return sendJson(req, res, 200, { ok: true, ...record });
      }
    }

    // Expose VAPID public key for browser PushManager.subscribe
    if (url.pathname === '/api/push/vapid-public-key' && req.method === 'GET') {
      return sendJson(req, res, 200, { publicKey: VAPID_PUBLIC });
    }

    // Web Push subscription
    if (url.pathname === '/api/push/subscribe' && req.method === 'POST') {
      const sub = await readJson(req);
      if (typeof sub?.endpoint !== 'string' || !sub.endpoint.startsWith('https://')) {
        return sendJson(req, res, 400, { error: 'Invalid HTTPS push subscription' });
      }
      if (pushSubscriptions.size >= MAX_STORE_ENTRIES) {
        return sendJson(req, res, 507, { error: 'Subscription capacity reached' });
      }
      pushSubscriptions.add(JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys }));
      return sendJson(req, res, 201, { ok: true });
    }

    // Send a single test push to the caller's own subscription
    if (url.pathname === '/api/push/test' && req.method === 'POST') {
      if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
        return sendJson(req, res, 400, { error: 'VAPID keys not configured on server' });
      }
      const { subscription, title = 'CigMa Daily Plan', body = 'Your iPhone notifications are active.' } = await readJson(req);
      if (typeof subscription?.endpoint !== 'string' || !subscription.endpoint.startsWith('https://')) {
        return sendJson(req, res, 400, { error: 'Invalid HTTPS push subscription' });
      }
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: subscription.keys },
        JSON.stringify({ title: String(title).slice(0, 100), body: String(body).slice(0, 240), url: './' })
      );
      return sendJson(req, res, 200, { ok: true });
    }

    // Trigger morning push notification (protected by admin secret)
    if (url.pathname === '/api/push/send-daily' && req.method === 'POST') {
      if (!timingSafeBearerMatch(req.headers.authorization, PUSH_ADMIN_SECRET)) {
        return sendJson(req, res, 401, { error: 'Unauthorized' });
      }
      const { title = 'CigMa Morning Breath', body = 'A fresh tip is waiting for you. Keep going gently.' } = await readJson(req);
      if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
        return sendJson(req, res, 400, { error: 'VAPID keys not configured' });
      }
      let sent = 0;
      for (const raw of pushSubscriptions) {
        try {
          await webpush.sendNotification(
            JSON.parse(raw),
            JSON.stringify({ title: String(title).slice(0, 100), body: String(body).slice(0, 240), url: '/' })
          );
          sent++;
        } catch {
          pushSubscriptions.delete(raw);
        }
      }
      return sendJson(req, res, 200, { ok: true, sent });
    }

    // Calm Therapist AI proxy (no API keys in frontend)
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      const { message = '', context = {} } = await readJson(req);
      if (typeof message !== 'string' || message.trim().length === 0 || message.length > 1000) {
        return sendJson(req, res, 400, { error: 'Message must be 1-1000 characters' });
      }
      if (CRISIS_REGEX.test(message)) {
        return sendJson(req, res, 200, {
          reply:
            'If you are in distress or thinking about self-harm, please reach out right now: Befrienders KL 03-7627 2929 (Malaysia), Talian HEAL 15555, call or text 988 (US/Canada), 111 / 116 123 (UK), or visit findahelpline.com.'
        });
      }
      if (!OPENAI_API_KEY) {
        return sendJson(req, res, 503, { error: 'LLM key not configured; client fallback active.' });
      }
      const safeName = String(context?.name || 'Friend').slice(0, 40);
      const safeWhy = String(context?.whyQuitting || 'health').slice(0, 200);
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.7,
          max_tokens: 220,
          messages: [
            {
              role: 'system',
              content:
                'You are CigMa, a calm, warm, non-judgmental quit-smoking companion using motivational interviewing and CBT. Never shame or use fear. Keep replies concise (2-4 sentences). You are not a medical professional; advise consulting a doctor for NRT or medication.'
            },
            {
              role: 'user',
              content: `User: ${safeName} (Why: ${safeWhy}). Message: ${message.trim()}`
            }
          ]
        })
      });
      if (!resp.ok) {
        return sendJson(req, res, 502, { error: 'Upstream AI service unavailable' });
      }
      const data = await resp.json();
      const reply = data?.choices?.[0]?.message?.content?.trim() || 'Take one slow breath with me. What feels hardest right now?';
      return sendJson(req, res, 200, { reply });
    }

    sendJson(req, res, 404, { error: 'Not found' });
  } catch (err) {
    const status = err?.statusCode || 500;
    sendJson(req, res, status, { error: status === 500 ? 'Internal server error' : err.message });
  }
});

server.listen(PORT, () => {
  console.log(`CigMa API running on http://localhost:${PORT}`);
});
