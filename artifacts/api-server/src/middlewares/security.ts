import type { Request, Response, NextFunction } from "express";
import type { CorsOptions } from "cors";

/**
 * Sets baseline HTTP security headers on all responses.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}

/**
 * Builds CORS options from ALLOWED_ORIGIN (comma-separated).
 * In non-production, localhost origins are permitted when ALLOWED_ORIGIN is unset.
 */
export function getCorsOptions(): CorsOptions {
  const raw = process.env["ALLOWED_ORIGIN"];
  if (raw) {
    const allowed = raw.split(",").map((s) => s.trim()).filter(Boolean);
    return {
      origin: (origin, callback) => {
        if (!origin || allowed.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("CORS origin not allowed"));
        }
      },
      methods: ["GET", "POST"],
    };
  }

  const isProd = process.env["NODE_ENV"] === "production";
  return {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("CORS origin not allowed"));
    },
    methods: ["GET", "POST"],
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const httpBuckets = new Map<string, RateBucket>();

// Periodically prune expired HTTP rate-limit buckets to bound memory
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of httpBuckets.entries()) {
    if (bucket.resetAt <= now) {
      httpBuckets.delete(key);
    }
  }
}, 60_000).unref();

/**
 * Lightweight fixed-window rate limiter middleware for Express routes.
 */
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const existing = httpBuckets.get(key);

    if (!existing || existing.resetAt <= now) {
      httpBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
      res.status(429).json({ error: "Too many requests. Please slow down." });
      return;
    }

    existing.count += 1;
    next();
  };
}

const socketBuckets = new Map<string, RateBucket>();

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of socketBuckets.entries()) {
    if (bucket.resetAt <= now) {
      socketBuckets.delete(key);
    }
  }
}, 60_000).unref();

/**
 * Per-socket event rate limiter. Returns true if the event should be blocked.
 */
export function isSocketRateLimited(
  socketId: string,
  event: string,
  maxPerWindow: number,
  windowMs: number
): boolean {
  const key = `${socketId}:${event}`;
  const now = Date.now();
  const existing = socketBuckets.get(key);

  if (!existing || existing.resetAt <= now) {
    socketBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }

  if (existing.count >= maxPerWindow) {
    return true;
  }

  existing.count += 1;
  return false;
}

