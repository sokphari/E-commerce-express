require("dotenv").config({ quiet: process.env.NODE_ENV === "test" });

const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  db: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 5432,
    name: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || "dev_access_secret_change_me",
    refreshSecret: process.env.JWT_REFRESH_SECRET || "dev_refresh_secret_change_me",
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  },
  redis: {
    url:
      process.env.REDIS_URL ||
      `redis://${process.env.REDIS_HOST || "localhost"}:${process.env.REDIS_PORT || 6379}`,
  },
  inventoryReservationMinutes: Math.max(5, Number(process.env.INVENTORY_RESERVATION_MINUTES) || 30),
  businessTimezone: process.env.BUSINESS_TIMEZONE || "Asia/Phnom_Penh",
  paymentMediaDir: process.env.PAYMENT_MEDIA_DIR || "./storage/payment-media",
  reviewMediaDir: process.env.REVIEW_MEDIA_DIR || "./storage/review-media",
};

module.exports = env;
