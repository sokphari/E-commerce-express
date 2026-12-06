const userService = require("../services/admin-user.service");

async function listUsers(req, res, next) {
  try {
    const result = await userService.listUsers(req.validated.query);
    res.status(200).json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) { next(error); }
}

async function getStats(req, res, next) {
  try { res.status(200).json({ success: true, data: { stats: await userService.getStats() } }); }
  catch (error) { next(error); }
}

async function getUser(req, res, next) {
  try { res.status(200).json({ success: true, data: { user: await userService.getUser(req.validated.params.id) } }); }
  catch (error) { next(error); }
}

async function createUser(req, res, next) {
  try {
    const user = await userService.createUser(req.validated.body, req.user.id);
    res.status(201).json({ success: true, message: "User created successfully", data: { user } });
  } catch (error) { next(error); }
}

async function updateUser(req, res, next) {
  try {
    const user = await userService.updateUser(req.validated.params.id, req.validated.body, req.user.id);
    res.status(200).json({ success: true, message: "User updated successfully", data: { user } });
  } catch (error) { next(error); }
}

async function setStatus(req, res, next) {
  try {
    const user = await userService.setUserStatus(req.validated.params.id, req.validated.body.status, req.user.id);
    res.status(200).json({ success: true, message: "User status updated", data: { user } });
  } catch (error) { next(error); }
}

async function archiveUser(req, res, next) {
  try {
    const user = await userService.archiveUser(req.validated.params.id, req.user.id);
    res.status(200).json({ success: true, message: "User archived; order history was retained", data: { user } });
  } catch (error) { next(error); }
}

async function resetPassword(req, res, next) {
  try {
    await userService.resetPassword(req.validated.params.id, req.validated.body.password, req.user.id);
    res.status(200).json({ success: true, message: "Password reset and active sessions revoked" });
  } catch (error) { next(error); }
}

module.exports = { listUsers, getStats, getUser, createUser, updateUser, setStatus, archiveUser, resetPassword };
