const repository = require("../../repositories/admin-report.repository");

async function getBusinessOverview(range) {
  return repository.getDashboard(range);
}
module.exports = { getBusinessOverview };
