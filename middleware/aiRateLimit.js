const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 5;
const buckets = new Map();

function aiRateLimit(req, res, next) {
  const userId = req.user?._id || req.user?.id || req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Authentication required." });
  }

  const now = Date.now();
  const key = String(userId);
  let bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(key, bucket);
  }

  bucket.count += 1;
  const remaining = Math.max(0, MAX_REQUESTS - bucket.count);
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  res.setHeader("RateLimit-Limit", String(MAX_REQUESTS));
  res.setHeader("RateLimit-Remaining", String(remaining));
  res.setHeader("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

  if (buckets.size > 10000) {
    for (const [bucketKey, value] of buckets) {
      if (now >= value.resetAt) buckets.delete(bucketKey);
    }
  }

  if (bucket.count > MAX_REQUESTS) {
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({
      message: "AI summary limit reached. Please try again after the rate-limit window resets.",
      retryAfterSeconds: retryAfter,
    });
  }

  return next();
}

module.exports = aiRateLimit;
