const ApiError = require("../utils/api-error");
const { hashPassword } = require("../utils/password");
const { sanitizeUser } = require("../utils/user");
const { getPagination, buildPaginationMeta } = require("../utils/pagination");
const userRepository = require("../repositories/user.repository");

function mapUserError(error) {
  if (error.code === "23505") throw new ApiError(409, "Email is already registered");
  if (error.statusCode) throw new ApiError(error.statusCode, error.message);
  throw error;
}

async function listUsers(query) {
  const pagination = getPagination({ ...query, limit: query.limit || 10 });
  const { rows, total } = await userRepository.listAdminUsers({
    ...query,
    limit: pagination.limit,
    offset: pagination.offset,
  });
  return { data: rows.map(sanitizeUser), pagination: buildPaginationMeta({ page: pagination.page, limit: pagination.limit, total }) };
}

async function getStats() {
  const stats = await userRepository.getAdminUserStats();
  return Object.fromEntries(Object.entries(stats).map(([key, value]) => [key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()), Number(value)]));
}

async function getUser(id) {
  const record = await userRepository.getAdminUserById(id);
  if (!record) throw new ApiError(404, "User not found");
  return {
    ...sanitizeUser(record),
    orderCount: Number(record.order_count),
    totalSpent: Number(record.total_spent),
  };
}

async function createUser(input, actorId) {
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await userRepository.createAdminUser({ ...input, passwordHash }, actorId);
    return sanitizeUser(user);
  } catch (error) { mapUserError(error); }
}

async function updateUser(id, input, actorId) {
  try { return sanitizeUser(await userRepository.updateAdminUser(id, input, actorId)); }
  catch (error) { mapUserError(error); }
}

async function setUserStatus(id, status, actorId) {
  return updateUser(id, { status }, actorId);
}

async function archiveUser(id, actorId) {
  try { return sanitizeUser(await userRepository.updateAdminUser(id, { archive: true }, actorId)); }
  catch (error) { mapUserError(error); }
}

async function resetPassword(id, password, actorId) {
  try { await userRepository.resetAdminUserPassword(id, await hashPassword(password), actorId); }
  catch (error) { mapUserError(error); }
}

module.exports = { listUsers, getStats, getUser, createUser, updateUser, setUserStatus, archiveUser, resetPassword };
