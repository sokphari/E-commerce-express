const { sanitizeCart } = require("../utils/cart");
const cartRepository = require("../repositories/cart.repository");

async function getCart(userId) {
  const cart = await cartRepository.getOrCreateCart(userId);
  const items = await cartRepository.listItems(cart.id);

  return sanitizeCart(cart, items);
}

async function addItem(userId, input) {
  await cartRepository.addItemForUser(userId, input.productVariantId, input.quantity);
  return getCart(userId);
}

async function updateItem(userId, itemId, input) {
  await cartRepository.updateItemForUser(userId, itemId, input.quantity);
  return getCart(userId);
}

async function removeItem(userId, itemId) {
  await cartRepository.removeItemForUser(userId, itemId);
  return getCart(userId);
}

async function clearCart(userId) {
  await cartRepository.clearCartForUser(userId);
  return getCart(userId);
}

module.exports = {
  getCart,
  addItem,
  updateItem,
  removeItem,
  clearCart,
};
