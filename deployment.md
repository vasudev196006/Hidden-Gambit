# 🛡️ Hidden Gambit — Production Deployment & Rate Limiting Guide

This document outlines the architecture, setup instructions, and necessity of **Rate Limiting** and security controls for deploying **Hidden Gambit** to production environments (e.g., Render, Railway, Fly.io, AWS, or Docker VPS).

---

## 📑 Table of Contents

1. [Why Rate Limiting is Critical](#1-why-rate-limiting-is-critical)
2. [Threat Models & Attack Vectors in Hidden Gambit](#2-threat-models--attack-vectors-in-hidden-gambit)
3. [REST API Rate Limiting Setup (Express)](#3-rest-api-rate-limiting-setup-express)
4. [WebSocket (Socket.IO) Event Throttling](#4-websocket-socketio-event-throttling)
5. [Reverse Proxy & IP Detection (`trust proxy`)](#5-reverse-proxy--ip-detection-trust-proxy)
6. [CORS & Production Environment Configuration](#6-cors--production-environment-configuration)
7. [Deployment Checklist & Validation](#7-deployment-checklist--validation)

---

## 1. Why Rate Limiting is Critical

Hidden Gambit is a real-time multiplayer board game with both REST API endpoints and stateful WebSocket connections. Without rate limiting, the backend is vulnerable to resource exhaustion, database pool saturation, denial-of-service (DoS), and cheating automation.

### Key Objectives
* **Prevent Room Spam & Resource Exhaustion:** Malicious actors or scripts creating thousands of empty game rooms per minute, consuming memory and database storage.
* **Protect Database Connection Pools:** Prevent rapid querying and connection exhaustion against PostgreSQL.
* **Mitigate Brute-Force Attacks:** Thwart automated guessing of 6-character room codes (`POST /api/games/:id/join`).
* **Enforce Turn & Move Integrity:** Stop client-side scripts from flooding Socket.IO handlers with high-frequency move/investigate payloads.

---

## 2. Threat Models & Attack Vectors in Hidden Gambit

| Layer | Endpoint / Event | Risk Level | Threat Scenario | Mitigation Strategy |
| :--- | :--- | :---: | :--- | :--- |
| **HTTP API** | `POST /api/games` | **HIGH** | Bot spamming room creations, exhausting DB rows and memory cache. | Max 10 room creations per IP per 15 minutes. |
| **HTTP API** | `POST /api/games/:id/join` | **HIGH** | Automated brute-force scanning of active 6-character room codes. | Max 30 join attempts per IP per 15 minutes. |
| **HTTP API** | `GET /api/games` / `/health` | **MEDIUM** | High-frequency polling overloading the server. | Max 100 requests per IP per minute. |
| **WebSocket** | `makeMove` / `activateImpostor` | **MEDIUM** | Malicious client flooding move events to cause race conditions or desync. | Throttling per socket connection (token bucket / timestamp interval). |
| **WebSocket** | `sendEmote` | **LOW** | Spamming reaction emojis over the opponent's HUD. | Max 1 emote per 1.5 seconds per player. |

---

## 3. REST API Rate Limiting Setup (Express)

We utilize [`express-rate-limit`](https://www.npmjs.com/package/express-rate-limit) to guard HTTP endpoints.

### 3.1 Installation

```bash
pnpm --filter @workspace/api-server add express-rate-limit
```

### 3.2 Configuration (`artifacts/api-server/src/middlewares/rateLimiter.ts`)

```typescript
import rateLimit from "express-rate-limit";

// General API Limiter: 100 requests per minute per IP
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 100,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many requests from this IP. Please wait a moment.",
  },
});

// Room Creation Limiter: 10 games per 15 minutes per IP
export const createGameLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Game creation limit reached. Please wait before creating more matches.",
  },
});

// Room Join Limiter: 30 attempts per 15 minutes (mitigates brute-force guessing)
export const joinGameLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many match join attempts. Please try again later.",
  },
});
```

### 3.3 Route Integration (`artifacts/api-server/src/routes/games.ts`)

```typescript
import { Router } from "express";
import { createGameLimiter, joinGameLimiter } from "../middlewares/rateLimiter";

const router = Router();

// Apply targeted rate limits to sensitive routes
router.post("/", createGameLimiter, handleCreateGame);
router.post("/:id/join", joinGameLimiter, handleJoinGame);

export default router;
```

---

## 4. WebSocket (Socket.IO) Event Throttling

Because Socket.IO traffic does not pass through standard Express HTTP middlewares after connection establishment, event-level throttling must be enforced in the socket layer.

### 4.1 In-Memory Connection Throttling Map

Attach timestamp trackers to `socket.data`:

```typescript
// artifacts/api-server/src/socket/gameSocket.ts

// Helper function to guard socket actions
function isEventRateLimited(socket: Socket, eventName: string, minIntervalMs: number): boolean {
  const now = Date.now();
  if (!socket.data.lastEventTimestamps) {
    socket.data.lastEventTimestamps = {};
  }

  const lastTime = socket.data.lastEventTimestamps[eventName] || 0;
  if (now - lastTime < minIntervalMs) {
    return true; // Rate limited
  }

  socket.data.lastEventTimestamps[eventName] = now;
  return false;
}
```

### 4.2 Applying Throttling to Socket Events

```typescript
// Example: Emote spam protection
socket.on("sendEmote", async (payload) => {
  if (isEventRateLimited(socket, "sendEmote", 1500)) {
    socket.emit("rateLimitWarning", { message: "Slow down with emotes!" });
    return;
  }
  // Process emote...
});

// Example: Move submission throttling (min 200ms between submissions)
socket.on("makeMove", async (payload) => {
  if (isEventRateLimited(socket, "makeMove", 200)) {
    return; // Drop duplicate rapid clicks
  }
  // Process move...
});
```

---

## 5. Reverse Proxy & IP Detection (`trust proxy`)

When deploying behind reverse proxies or load balancers (such as Cloudflare, NGINX, Render, AWS ALB, or Vercel), Express sees the proxy's IP address rather than the client's real IP unless `trust proxy` is enabled.

### Express Configuration (`artifacts/api-server/src/app.ts`)

```typescript
// Enable 'trust proxy' so express-rate-limit correctly reads the X-Forwarded-For header
app.set("trust proxy", 1);
```

> [!WARNING]
> If `trust proxy` is NOT enabled when running behind a proxy, all incoming visitors may share a single rate-limiting bucket (the proxy IP), causing legitimate users to be prematurely blocked.

---

## 6. CORS & Production Environment Configuration

In development, CORS is configured to allow all origins (`origin: "*"`). In production, origin access should be locked down to the actual frontend domain.

### Environment Variable Setup (`.env.production`)

```env
NODE_ENV=production
PORT=5000
DATABASE_URL=postgresql://user:password@host:5432/hidden_gambit?sslmode=require
CLIENT_ORIGIN=https://hiddengambit.com
```

### Server Implementation

```typescript
// artifacts/api-server/src/app.ts
import cors from "cors";

const allowedOrigins = process.env.CLIENT_ORIGIN
  ? [process.env.CLIENT_ORIGIN]
  : ["http://localhost:3000", "http://localhost:5000"];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, server-to-server)
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS policy violation: Not allowed by CORS"));
    },
    credentials: true,
  })
);
```

---

## 7. Deployment Checklist & Validation

Before launching publicly:

- [ ] **Rate Limiting Installed & Active:** `express-rate-limit` guarding `/api/games` and `/api/games/:id/join`.
- [ ] **Reverse Proxy Configured:** `app.set("trust proxy", 1)` enabled.
- [ ] **Socket Event Throttling:** Rapid spam protection on `sendEmote`, `makeMove`, and `investigate`.
- [ ] **CORS Restricted:** Replaced wildcard `*` with production domain origin.
- [ ] **SSL / WSS Enforced:** Ensure all production traffic runs over `https://` and WebSocket connections over `wss://`.
- [ ] **PostgreSQL Connection Pooling:** Configured with `sslmode=require` and pool size limits matching server RAM.
