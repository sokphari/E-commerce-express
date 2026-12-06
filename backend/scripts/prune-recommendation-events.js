const pool = require("../src/config/database");
const recommendationRepository = require("../src/repositories/recommendation.repository");

async function main() {
  try {
    const deleted = await recommendationRepository.pruneExpiredEvents();
    console.log(`Removed ${deleted} expired recommendation interaction(s).`);
  } catch (error) {
    console.error("Recommendation event cleanup failed:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
