const { z } = require("zod");

const userId = z.string().uuid();
const role = z.enum(["ADMIN", "CUSTOMER"]);
const status = z.enum(["ACTIVE", "SUSPENDED", "BLOCKED"]);
const listStatus = z.enum(["ACTIVE", "SUSPENDED", "BLOCKED", "ARCHIVED"]);
const phone = z.string().trim().max(30).nullable().optional();

const adminUserListSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    search: z.string().trim().max(100).optional(),
    role: role.optional(),
    status: listStatus.optional(),
    createdFrom: z.iso.date().optional(),
    createdTo: z.iso.date().optional(),
    sort: z.enum(["newest", "oldest", "name_asc", "name_desc", "email_asc", "email_desc"]).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value), "Choose a page size of 10, 25, 50, or 100").optional(),
  }).refine((value) => !value.createdFrom || !value.createdTo || value.createdFrom <= value.createdTo, {
    message: "Registration start date must be before end date",
    path: ["createdFrom"],
  }),
});

const createAdminUserSchema = z.object({
  body: z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(255),
    phone,
    role: role.default("CUSTOMER"),
    status: status.default("ACTIVE"),
    password: z.string().min(8).max(100),
    passwordConfirmation: z.string().min(8).max(100),
  }).refine((value) => value.password === value.passwordConfirmation, {
    message: "Passwords do not match",
    path: ["passwordConfirmation"],
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const updateAdminUserSchema = z.object({
  body: z.object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().email().max(255).optional(),
    phone,
    role: role.optional(),
    status: status.optional(),
  }).refine((value) => Object.keys(value).length > 0, { message: "At least one field is required" }),
  params: z.object({ id: userId }),
  query: z.object({}).optional(),
});

const adminUserIdSchema = z.object({ body: z.object({}).optional(), params: z.object({ id: userId }), query: z.object({}).optional() });
const adminUserStatusSchema = z.object({
  body: z.object({ status }),
  params: z.object({ id: userId }),
  query: z.object({}).optional(),
});
const adminUserPasswordResetSchema = z.object({
  body: z.object({ password: z.string().min(8).max(100), passwordConfirmation: z.string().min(8).max(100) })
    .refine((value) => value.password === value.passwordConfirmation, { message: "Passwords do not match", path: ["passwordConfirmation"] }),
  params: z.object({ id: userId }),
  query: z.object({}).optional(),
});

module.exports = {
  adminUserListSchema,
  createAdminUserSchema,
  updateAdminUserSchema,
  adminUserIdSchema,
  adminUserStatusSchema,
  adminUserPasswordResetSchema,
};
