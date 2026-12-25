import { AppError } from "../errors";
import { mongoDatabase, usesMongoStorage } from "../json-db/mongo-client";

type RateLimitDoc = {
  _id: string;
  count: number;
  expiresAt: Date;
};

type MemoryBucket = {
  count: number;
  until: number;
};

const rateGlobal = globalThis as typeof globalThis & {
  cortezRateBuckets?: Map<string, MemoryBucket>;
  cortezRateIndexPromise?: Promise<void>;
};

const memoryBuckets = (rateGlobal.cortezRateBuckets ??= new Map());

async function ensureMongoRateIndex() {
  if (!rateGlobal.cortezRateIndexPromise) {
    rateGlobal.cortezRateIndexPromise = (async () => {
      const db = await mongoDatabase();
      await db
        .collection<RateLimitDoc>("rate_limits")
        .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    })().catch((err) => {
      rateGlobal.cortezRateIndexPromise = undefined;
      throw err;
    });
  }
  return rateGlobal.cortezRateIndexPromise;
}

function pruneMemory(now: number) {
  if (memoryBuckets.size < 500) return;
  for (const [k, v] of memoryBuckets) {
    if (v.until <= now) memoryBuckets.delete(k);
  }
}

async function atomicIncrementMongo(bucketKey: string, windowMs: number, now: number): Promise<number> {
  await ensureMongoRateIndex();
  const db = await mongoDatabase();
  const col = db.collection<RateLimitDoc>("rate_limits");
  const nowDate = new Date(now);
  const nextExpiry = new Date(now + windowMs);

  // Single atomic aggregation-pipeline update resets expired windows in-place without a separate deleteOne race.
  // Retry once on rare concurrent first-insert E11000 collision.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await col.findOneAndUpdate(
        { _id: bucketKey },
        [
          {
            $set: {
              count: {
                $cond: [
                  { $gt: ["$expiresAt", nowDate] },
                  { $add: [{ $ifNull: ["$count", 0] }, 1] },
                  1,
                ],
              },
              expiresAt: {
                $cond: [{ $gt: ["$expiresAt", nowDate] }, "$expiresAt", nextExpiry],
              },
            },
          },
        ],
        { upsert: true, returnDocument: "after" },
      );
      return res?.count ?? 1;
    } catch (err) {
      if (attempt === 0 && err && typeof err === "object" && "code" in err && err.code === 11000) {
        continue;
      }
      throw err;
    }
  }
  return 1;
}

export async function checkRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowMs: number,
  message = "בוצעו יותר מדי ניסיונות. יש להמתין מספר דקות ולנסות שוב.",
): Promise<void> {
  const now = Date.now();
  if (usesMongoStorage()) {
    try {
      await ensureMongoRateIndex();
      const db = await mongoDatabase();
      const col = db.collection<RateLimitDoc>("rate_limits");
      const doc = await col.findOne({ _id: bucketKey });
      if (doc && doc.expiresAt.getTime() > now && doc.count >= maxAttempts) {
        throw new AppError(429, message);
      }
      return;
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }

  pruneMemory(now);
  const entry = memoryBuckets.get(bucketKey);
  if (entry && entry.until > now && entry.count >= maxAttempts) {
    throw new AppError(429, message);
  }
}

export async function recordRateAttempt(bucketKey: string, windowMs: number): Promise<number> {
  const now = Date.now();
  if (usesMongoStorage()) {
    try {
      return await atomicIncrementMongo(bucketKey, windowMs, now);
    } catch {
      // Fall through to memory counter if DB is momentarily unreachable
    }
  }

  pruneMemory(now);
  const existing = memoryBuckets.get(bucketKey);
  if (!existing || existing.until <= now) {
    memoryBuckets.set(bucketKey, { count: 1, until: now + windowMs });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

/**
 * Atomically increments the bucket BEFORE running expensive work (such as scrypt password hashing),
 * blocking parallel burst attacks from slipping through a read-then-hash race window.
 */
export async function consumeRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowMs: number,
  message = "בוצעו יותר מדי פניות בזמן קצר. יש להמתין ולנסות שוב.",
): Promise<void> {
  const count = await recordRateAttempt(bucketKey, windowMs);
  if (count > maxAttempts) {
    throw new AppError(429, message);
  }
}

export async function refundRateAttempt(bucketKey: string): Promise<void> {
  const now = Date.now();
  const mem = memoryBuckets.get(bucketKey);
  if (mem && mem.until > now && mem.count > 0) {
    mem.count -= 1;
    if (mem.count <= 0) memoryBuckets.delete(bucketKey);
  }
  if (usesMongoStorage()) {
    try {
      const db = await mongoDatabase();
      await db
        .collection<RateLimitDoc>("rate_limits")
        .updateOne({ _id: bucketKey, count: { $gt: 0 } }, { $inc: { count: -1 } });
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function clearRateLimit(bucketKey: string): Promise<void> {
  memoryBuckets.delete(bucketKey);
  if (usesMongoStorage()) {
    try {
      const db = await mongoDatabase();
      await db.collection<RateLimitDoc>("rate_limits").deleteOne({ _id: bucketKey });
    } catch {
      // Ignore cleanup errors
    }
  }
}
