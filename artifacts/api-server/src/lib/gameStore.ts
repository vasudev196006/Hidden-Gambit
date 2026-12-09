import { db, gamesTable } from "@workspace/db";
import { eq, or, and } from "drizzle-orm";
import type { Game } from "@workspace/db";
import { logger } from "./logger";

// Bounded in-memory cache for active games (acts as zero-downtime fallback if DB is offline/paused)
const MAX_CACHED_GAMES = 500;
const FINISHED_TTL_MS = 30 * 60 * 1000; // 30 minutes
const gameCache = new Map<string, Game>();

function setCachedGame(game: Game): void {
  if (gameCache.has(game.id)) {
    gameCache.delete(game.id);
  } else if (gameCache.size >= MAX_CACHED_GAMES) {
    const oldestKey = gameCache.keys().next().value;
    if (oldestKey) gameCache.delete(oldestKey);
  }
  gameCache.set(game.id, game);
}

// Periodically evict finished games past TTL to prevent unbounded memory growth
setInterval(() => {
  const cutoff = Date.now() - FINISHED_TTL_MS;
  for (const [id, game] of gameCache.entries()) {
    const updatedMs = game.updatedAt ? new Date(game.updatedAt).getTime() : 0;
    if (game.status === "finished" && updatedMs > 0 && updatedMs < cutoff) {
      gameCache.delete(id);
    }
  }
}, 5 * 60 * 1000).unref();

export async function getGame(gameId: string): Promise<Game | null> {
  if (gameCache.has(gameId)) {
    return gameCache.get(gameId)!;
  }
  try {
    const [game] = await db.select().from(gamesTable).where(eq(gamesTable.id, gameId));
    if (game) {
      setCachedGame(game);
    }
    return game ?? null;
  } catch (err: any) {
    logger.warn({ gameId, error: err.message }, "Database query failed, using in-memory cache fallback");
    return gameCache.get(gameId) ?? null;
  }
}

export async function saveGame(game: Game): Promise<Game> {
  // Always update in-memory cache first
  setCachedGame(game);

  try {
    const [updated] = await db
      .update(gamesTable)
      .set({
        status: game.status,
        fen: game.fen,
        turn: game.turn,
        whitePlayerId: game.whitePlayerId,
        whitePlayerName: game.whitePlayerName,
        blackPlayerId: game.blackPlayerId,
        blackPlayerName: game.blackPlayerName,
        whiteImpostorSquare: game.whiteImpostorSquare,
        blackImpostorSquare: game.blackImpostorSquare,
        whiteImpostorUsed: game.whiteImpostorUsed,
        blackImpostorUsed: game.blackImpostorUsed,
        whiteImpostorRevealed: game.whiteImpostorRevealed,
        blackImpostorRevealed: game.blackImpostorRevealed,
        whiteInvestigationUsed: game.whiteInvestigationUsed,
        blackInvestigationUsed: game.blackInvestigationUsed,
        securedSquares: game.securedSquares,
        lastEvent: game.lastEvent,
        winner: game.winner,
        penaltyTargetColor: game.penaltyTargetColor,
        moveCount: game.moveCount,
        moveHistory: game.moveHistory,
        timeControl: game.timeControl,
        whiteTimeMs: game.whiteTimeMs,
        blackTimeMs: game.blackTimeMs,
        turnStartedAt: game.turnStartedAt,
        rematchRequestedBy: game.rematchRequestedBy,
        updatedAt: new Date(),
      })
      .where(eq(gamesTable.id, game.id))
      .returning();

    if (updated) {
      setCachedGame(updated);
      return updated;
    }
  } catch (err: any) {
    logger.warn({ gameId: game.id, error: err.message }, "Database save failed, operating in in-memory mode");
  }

  return game;
}

export async function createGameRecord(gameData: {
  id: string;
  whitePlayerId: string;
  whitePlayerName: string;
  status: string;
  timeControl?: string;
}): Promise<Game> {
  const newGame: Game = {
    id: gameData.id,
    status: gameData.status as any,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    turn: "white",
    whitePlayerId: gameData.whitePlayerId,
    whitePlayerName: gameData.whitePlayerName,
    blackPlayerId: null,
    blackPlayerName: null,
    whiteImpostorSquare: null,
    blackImpostorSquare: null,
    whiteImpostorUsed: false,
    blackImpostorUsed: false,
    whiteImpostorRevealed: null,
    blackImpostorRevealed: null,
    whiteInvestigationUsed: false,
    blackInvestigationUsed: false,
    securedSquares: [],
    lastEvent: null,
    winner: null,
    penaltyTargetColor: null,
    moveCount: 0,
    moveHistory: [],
    timeControl: gameData.timeControl || "none",
    whiteTimeMs: null,
    blackTimeMs: null,
    turnStartedAt: null,
    rematchRequestedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  setCachedGame(newGame);

  try {
    const [created] = await db
      .insert(gamesTable)
      .values({
        id: gameData.id,
        whitePlayerId: gameData.whitePlayerId,
        whitePlayerName: gameData.whitePlayerName,
        status: gameData.status as any,
        timeControl: gameData.timeControl || "none",
      })
      .returning();

    if (created) {
      setCachedGame(created);
      return created;
    }
  } catch (err: any) {
    logger.warn({ gameId: newGame.id, error: err.message }, "Database insert failed, operating in in-memory mode");
  }

  return newGame;
}

export async function listActiveGames(): Promise<Game[]> {
  try {
    const games = await db
      .select()
      .from(gamesTable)
      .where(or(eq(gamesTable.status, "waiting"), eq(gamesTable.status, "active")));

    for (const g of games) {
      setCachedGame(g);
    }
    return games;
  } catch (err: any) {
    logger.warn({ error: err.message }, "Database list query failed, returning in-memory active games");
    return Array.from(gameCache.values()).filter(g => g.status === "waiting" || g.status === "active");
  }
}

export async function joinGameAtomic(
  gameId: string,
  blackPlayerId: string,
  blackPlayerName: string
): Promise<Game | null> {
  try {
    const [updated] = await db
      .update(gamesTable)
      .set({
        blackPlayerId,
        blackPlayerName,
        status: "selecting",
        updatedAt: new Date(),
      })
      .where(and(eq(gamesTable.id, gameId), eq(gamesTable.status, "waiting")))
      .returning();

    if (updated) {
      setCachedGame(updated);
      return updated;
    }
    return null;
  } catch (err: any) {
    logger.warn({ gameId, error: err.message }, "Database atomic join failed, falling back to in-memory check");
    const cached = gameCache.get(gameId);
    if (!cached || cached.status !== "waiting") return null;
    cached.blackPlayerId = blackPlayerId;
    cached.blackPlayerName = blackPlayerName;
    cached.status = "selecting" as any;
    cached.updatedAt = new Date();
    setCachedGame(cached);
    return cached;
  }
}

export function invalidateCache(gameId: string): void {
  gameCache.delete(gameId);
}
