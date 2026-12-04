const router = require("express").Router();
const { protect } = require("../middleware/auth");
const aiRateLimit = require("../middleware/aiRateLimit");
const { summarizeTask } = require("../controllers/aiController");

router.post(
  "/summarize",
  (req, res, next) => {
    console.info("[AI] Request received");
    next();
  },
  protect,
  (req, res, next) => {
    console.info("[AI] Authentication verified");
    next();
  },
  aiRateLimit,
  summarizeTask,
);

module.exports = router;
