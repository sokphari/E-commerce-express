const pool = require("../src/config/database");
const { hashPassword } = require("../src/utils/password");

function getArg(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

function readHidden(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new Error("Run this command in an interactive terminal so the password can be entered securely.");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    process.stdout.write(prompt);
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.resume();

    const finish = (error) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          finish(new Error("Password reset cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    };

    input.on("data", onData);
  });
}

async function run() {
  const email = (getArg("email") || "").trim().toLowerCase();
  if (!email) throw new Error("Provide the admin email with --email=admin@example.com.");

  const result = await pool.query(
    "SELECT id FROM users WHERE email = $1 AND role = 'ADMIN' AND deleted_at IS NULL",
    [email]
  );
  if (!result.rows[0]) throw new Error(`No admin account found for ${email}.`);

  const password = await readHidden("New password (8–100 characters): ");
  if (password.length < 8 || password.length > 100) {
    throw new Error("Password must be between 8 and 100 characters.");
  }

  const confirmation = await readHidden("Confirm new password: ");
  if (password !== confirmation) throw new Error("Passwords do not match.");

  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE users SET password_hash = $2, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1", [result.rows[0].id, passwordHash]);
    await client.query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [result.rows[0].id]);
    await client.query("INSERT INTO admin_audit_logs (target_user_id, action) VALUES ($1, 'USER_PASSWORD_RESET_CLI')", [result.rows[0].id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
  console.log(`Password updated for admin account ${email}.`);
}

run()
  .catch((error) => {
    console.error(`Password reset failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
