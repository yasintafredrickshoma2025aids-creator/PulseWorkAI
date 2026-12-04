const router = require("express").Router();
const { protect } = require("../middleware/auth");
const aiRateLimit = require("../middleware/aiRateLimit");
const { summarizeTask } = require("../controllers/aiController");

router.use(protect);
router.post("/summarize", aiRateLimit, summarizeTask);

module.exports = router;
