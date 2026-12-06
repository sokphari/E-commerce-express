const app = require("./src/app");
const env = require("./src/config/env");
const inventoryOperations = require("./src/services/inventory-operations.service");

app.listen(env.port, () => {
  console.log(`Server running http://localhost:${env.port}`);
});

const reservationExpiryTimer = setInterval(() => {
  inventoryOperations.expireDueReservations().catch((error) => {
    console.error("Failed to expire inventory reservations:", error.message);
  });
}, 60_000);
reservationExpiryTimer.unref();
