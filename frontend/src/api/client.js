const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1";
let refreshInFlight = null;
let transientRecommendationSessionId = null;

function expireSession() {
  const hadSession = Boolean(localStorage.getItem("phonehub_access_token") || localStorage.getItem("phonehub_user"));
  setStoredSession(null);
  if (hadSession) window.dispatchEvent(new CustomEvent("phonehub:session-expired"));
}

async function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = localStorage.getItem("phonehub_refresh_token");
      if (!refreshToken) { const error = new Error("No refresh token is available"); error.status = 401; throw error; }
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.data?.tokens?.accessToken) {
        const error = new Error(payload.message || "Session refresh failed");
        error.status = response.status || 500;
        throw error;
      }
      setStoredSession(payload.data);
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

function getToken() {
  return localStorage.getItem("phonehub_access_token");
}

export function getRecommendationSessionId() {
  try {
    let sessionId = sessionStorage.getItem("phonehub.recommendation.session");
    if (!sessionId) { sessionId = crypto.randomUUID(); sessionStorage.setItem("phonehub.recommendation.session", sessionId); }
    return sessionId;
  } catch { transientRecommendationSessionId ||= crypto.randomUUID(); return transientRecommendationSessionId; }
}

export function setLocalPersonalizationEnabled(enabled) {
  try { sessionStorage.setItem("phonehub.personalization.enabled", enabled ? "true" : "false"); } catch { /* Recommendation UI remains usable without storage. */ }
}

export function isLocalPersonalizationEnabled() {
  try { return sessionStorage.getItem("phonehub.personalization.enabled") === "true"; } catch { return false; }
}

function recommendationHeaders() {
  const headers = { "X-PhoneHub-Session-Id": getRecommendationSessionId() };
  if (isLocalPersonalizationEnabled()) headers["X-PhoneHub-Personalization"] = "enabled";
  return headers;
}

export function setStoredSession(session) {
  if (!session) {
    localStorage.removeItem("phonehub_access_token");
    localStorage.removeItem("phonehub_refresh_token");
    localStorage.removeItem("phonehub_user");
    return;
  }

  localStorage.setItem("phonehub_access_token", session.tokens.accessToken);
  localStorage.setItem("phonehub_refresh_token", session.tokens.refreshToken);
  localStorage.setItem("phonehub_user", JSON.stringify(session.user));
}

export function getStoredUser() {
  const raw = localStorage.getItem("phonehub_user");
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { setStoredSession(null); return null; }
}

export async function apiRequest(path, options = {}, allowRefresh = true) {
  const headers = new Headers(options.headers);

  if (!(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const isAuthEndpoint = path.startsWith("/auth/login") || path.startsWith("/auth/register") || path.startsWith("/auth/refresh");
    if (response.status === 401 && allowRefresh && !isAuthEndpoint && getToken()) {
      try {
        await refreshSession();
        return apiRequest(path, options, false);
      } catch (refreshError) {
        if (refreshError.status === 401 || refreshError.status === 403) {
          expireSession();
          const expiredError = new Error("Your session has expired. Please sign in again.");
          expiredError.status = 401;
          throw expiredError;
        }
        throw refreshError;
      }
    }
    if (response.status === 401 && !isAuthEndpoint) expireSession();
    const error = new Error(payload.message || (response.status === 403 ? "You do not have permission to perform this action." : "Request failed"));
    error.status = response.status;
    error.errors = payload.errors || [];
    throw error;
  }

  return payload;
}

export async function downloadAdminSalesReport(query = "") {
  const request = async () => fetch(`${API_BASE_URL}/admin/reports/sales/export.csv${query}`, {
    headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
  });
  let response = await request();
  if (response.status === 401 && getToken()) {
    try { await refreshSession(); response = await request(); }
    catch (error) {
      if (error.status === 401 || error.status === 403) expireSession();
      throw error;
    }
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.message || "Report export failed");
    error.status = response.status;
    throw error;
  }
  return response.blob();
}

export const api = {
  getProducts: (query = "") => apiRequest(`/products${query}`),
  getBudgetRecommendations: (query = "") => apiRequest(`/products/budget-recommendations${query}`),
  getBrands: (query = "") => apiRequest(`/brands${query}`),
  getCategories: (query = "") => apiRequest(`/categories${query}`),
  getProduct: (slug) => apiRequest(`/products/${slug}`),
  getProductRecommendations: (slug, recentIds = []) => {
    const query = recentIds.length ? `?recentIds=${encodeURIComponent(recentIds.join(","))}` : "";
    return apiRequest(`/products/${slug}/recommendations${query}`);
  },
  trackInteraction: (input) => apiRequest("/interactions", { method: "POST", headers: recommendationHeaders(), body: JSON.stringify(input) }),
  getPersonalizedRecommendations: (query = "") => apiRequest(`/recommendations/personalized${query}`, { headers: recommendationHeaders() }),
  getRecentlyViewedRecommendations: (query = "") => apiRequest(`/recommendations/recently-viewed${query}`, { headers: recommendationHeaders() }),
  getTrendingRecommendations: (query = "") => apiRequest(`/recommendations/trending${query}`, { headers: recommendationHeaders() }),
  getContinueShopping: (query = "") => apiRequest(`/recommendations/continue-shopping${query}`, { headers: recommendationHeaders() }),
  getWishlistRecommendations: (query = "") => apiRequest(`/recommendations/wishlist${query}`, { headers: recommendationHeaders() }),
  getSimilarProducts: (id, query = "") => apiRequest(`/products/${id}/similar${query}`, { headers: recommendationHeaders() }),
  getFrequentlyBoughtTogether: (id, query = "") => apiRequest(`/products/${id}/frequently-bought-together${query}`, { headers: recommendationHeaders() }),
  getRecommendationPreferences: () => apiRequest("/account/preferences"),
  updateRecommendationPreferences: (input) => apiRequest("/account/preferences", { method: "PATCH", body: JSON.stringify(input) }),
  clearRecommendationHistory: () => apiRequest("/account/browsing-history", { method: "DELETE", headers: recommendationHeaders() }),
  compareProducts: (items, budget) => apiRequest("/products/compare", {
    method: "POST",
    body: JSON.stringify({ items, ...(budget !== undefined && budget !== "" ? { budget: String(budget) } : {}) }),
  }),
  login: (input) => apiRequest("/auth/login", { method: "POST", body: JSON.stringify(input) }),
  register: (input) => apiRequest("/auth/register", { method: "POST", body: JSON.stringify(input) }),
  getCart: () => apiRequest("/cart"),
  addToCart: (input) => apiRequest("/cart/items", { method: "POST", body: JSON.stringify(input) }),
  updateCartItem: (id, input) => apiRequest(`/cart/items/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  removeCartItem: (id) => apiRequest(`/cart/items/${id}`, { method: "DELETE" }),
  clearCart: () => apiRequest("/cart", { method: "DELETE" }),
  getAddresses: () => apiRequest("/addresses"),
  createAddress: (input) => apiRequest("/addresses", { method: "POST", body: JSON.stringify(input) }),
  updateAddress: (id, input) => apiRequest(`/addresses/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  setDefaultAddress: (id) => apiRequest(`/addresses/${id}/default`, { method: "PATCH" }),
  deleteAddress: (id) => apiRequest(`/addresses/${id}`, { method: "DELETE" }),
  checkout: (input, idempotencyKey) => apiRequest("/checkout", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  getWishlist: () => apiRequest("/wishlist"),
  addToWishlist: (productId) => apiRequest(`/wishlist/${productId}`, { method: "POST" }),
  removeFromWishlist: (productId) => apiRequest(`/wishlist/${productId}`, { method: "DELETE" }),
  getOrders: (query = "") => apiRequest(`/orders${query}`),
  getPaymentMethods: () => apiRequest("/payment-methods"),
  getOrderPayments: (id) => apiRequest(`/orders/${id}/payments`),
  getCustomerReturns: (query = "") => apiRequest(`/returns${query}`),
  getReturnEligibility: (orderId) => apiRequest(`/returns/eligibility/${orderId}`),
  createReturn: (input, key) => apiRequest("/returns", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getCustomerReturn: (id) => apiRequest(`/returns/${id}`),
  cancelCustomerReturn: (id, key) => apiRequest(`/returns/${id}/cancel`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({}) }),
  getAdminAfterSalesStats: () => apiRequest("/admin/after-sales/stats"),
  getAdminReturns: (query = "") => apiRequest(`/admin/after-sales/returns${query}`),
  getAdminReturn: (id) => apiRequest(`/admin/after-sales/returns/${id}`),
  transitionAdminReturn: (id, action, input, key) => apiRequest(`/admin/after-sales/returns/${id}/${action}`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  receiveAdminReturn: (id, input, key) => apiRequest(`/admin/after-sales/returns/${id}/receive`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  inspectAdminReturn: (id, input, key) => apiRequest(`/admin/after-sales/returns/${id}/inspect`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminReturnPolicies: () => apiRequest("/admin/after-sales/policies/returns"),
  createAdminReturnPolicy: (input) => apiRequest("/admin/after-sales/policies/returns", { method: "POST", body: JSON.stringify(input) }),
  updateAdminReturnPolicy: (id, input) => apiRequest(`/admin/after-sales/policies/returns/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  getCustomerWarranties: () => apiRequest("/warranties"),
  getCustomerWarranty: (id) => apiRequest(`/warranties/${id}`),
  getCustomerWarrantyClaims: (query = "") => apiRequest(`/warranty-claims${query}`),
  createCustomerWarrantyClaim: (input, key) => apiRequest("/warranty-claims", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getCustomerWarrantyClaim: (id) => apiRequest(`/warranty-claims/${id}`),
  confirmWarrantyDeviceReceived: (id, key) => apiRequest(`/warranty-claims/${id}/received`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({}) }),
  getAdminWarranties: (query = "") => apiRequest(`/admin/after-sales/warranties${query}`),
  getAdminWarrantyClaims: (query = "") => apiRequest(`/admin/after-sales/warranty-claims${query}`),
  getAdminWarrantyClaim: (id) => apiRequest(`/admin/after-sales/warranty-claims/${id}`),
  transitionAdminWarrantyClaim: (id, action, input, key) => apiRequest(`/admin/after-sales/warranty-claims/${id}/${action}`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminWarrantyPolicies: () => apiRequest("/admin/after-sales/policies/warranties"),
  createAdminWarrantyPolicy: (input) => apiRequest("/admin/after-sales/policies/warranties", { method: "POST", body: JSON.stringify(input) }),
  updateAdminWarrantyPolicy: (id, input) => apiRequest(`/admin/after-sales/policies/warranties/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  submitPaymentReference: (id, input, idempotencyKey = crypto.randomUUID()) => apiRequest(`/payments/${id}/reference`, { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  getOrderPaymentStatus: (id) => apiRequest(`/orders/${id}/payments`),
  getPaymentReceipt: (id) => apiRequest(`/payments/${id}/receipt`),
  getCustomerPaymentQr: (id) => apiRequest(`/payments/${id}/qr`),
  getAdminPaymentStats: (query = "") => apiRequest(`/admin/payments/stats${query}`),
  exportAdminPayments: (query = "") => apiRequest(`/admin/payments/export${query}`),
  getAdminVerifications: (query = "") => apiRequest(`/admin/payments/verifications${query}`),
  getAdminVerificationEvidence: (verificationId) => apiRequest(`/admin/payments/verifications/${verificationId}/evidence`),
  reviewAdminVerification: (id, action, input, key) => apiRequest(`/admin/payments/verifications/${id}/${action}`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminRefunds: (query = "") => apiRequest(`/admin/payments/refunds${query}`),
  createAdminRefund: (input, key) => apiRequest("/admin/payments/refunds", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminRefund: (id) => apiRequest(`/admin/payments/refunds/${id}`),
  transitionAdminRefund: (id, action, input, key) => apiRequest(`/admin/payments/refunds/${id}/${action}`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminPaymentMethods: () => apiRequest("/admin/payments/methods"),
  getAdminKhqr: () => apiRequest("/admin/payments/methods/khqr"),
  updateAdminKhqr: (input) => apiRequest("/admin/payments/methods/khqr", { method: "PATCH", body: JSON.stringify(input) }),
  uploadAdminKhqrImage: (id, imageDataUrl) => apiRequest(`/admin/payments/methods/${id}/khqr-image`, { method: "POST", body: JSON.stringify({ imageDataUrl }) }),
  updateAdminPaymentMethod: (id, input) => apiRequest(`/admin/payments/methods/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  getAdminReconciliations: (query = "") => apiRequest(`/admin/payments/reconciliations${query}`),
  createAdminReconciliation: (input, key) => apiRequest("/admin/payments/reconciliations", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminReconciliation: (id) => apiRequest(`/admin/payments/reconciliations/${id}`),
  addAdminReconciliationItem: (id, input, key) => apiRequest(`/admin/payments/reconciliations/${id}/items`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  resolveAdminReconciliationItem: (id, itemId, note, key) => apiRequest(`/admin/payments/reconciliations/${id}/items/${itemId}/resolve`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ note }) }),
  completeAdminReconciliation: (id, reason, key) => apiRequest(`/admin/payments/reconciliations/${id}/complete`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ reason }) }),
  getAdminPayments: (query = "") => apiRequest(`/admin/payments${query}`),
  getAdminPayment: (id) => apiRequest(`/admin/payments/${id}`),
  getAdminPaymentReceipt: (id) => apiRequest(`/admin/payments/${id}/receipt`),
  updateAdminPaymentStatus: (id, input) => apiRequest(`/admin/payments/${id}/status`, { method: "PATCH", body: JSON.stringify(input) }),
  getOrder: (id) => apiRequest(`/orders/${id}`),
  cancelOrder: (id) => apiRequest(`/orders/${id}/cancel`, { method: "POST" }),
  getProductReviews: (productId, query = "") => apiRequest(`/products/${productId}/reviews${query}`),
  getProductReviewSummary: (productId) => apiRequest(`/products/${productId}/reviews/summary`),
  getProductReviewEligibility: (productId) => apiRequest(`/products/${productId}/review-eligibility`),
  getOrderReviewEligibility: (orderId) => apiRequest(`/orders/${orderId}/review-eligibility`),
  getCustomerReviews: (query = "") => apiRequest(`/account/reviews${query}`),
  getCustomerReview: (id) => apiRequest(`/account/reviews/${id}`),
  createReview: (productId, input) => apiRequest(`/products/${productId}/reviews`, { method: "POST", body: JSON.stringify(input) }),
  updateReview: (id, input) => apiRequest(`/reviews/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  withdrawReview: (id) => apiRequest(`/reviews/${id}/withdraw`, { method: "POST", body: JSON.stringify({}) }),
  uploadReviewMedia: (id, input) => apiRequest(`/reviews/${id}/media`, { method: "POST", body: JSON.stringify(input) }),
  addHelpfulVote: (id) => apiRequest(`/reviews/${id}/helpful`, { method: "POST", body: JSON.stringify({}) }),
  removeHelpfulVote: (id) => apiRequest(`/reviews/${id}/helpful`, { method: "DELETE" }),
  reportReview: (id, input) => apiRequest(`/reviews/${id}/report`, { method: "POST", body: JSON.stringify(input) }),
  getAdminProducts: (query = "") => apiRequest(`/admin/products${query}`),
  getAdminRecommendations: () => apiRequest("/admin/recommendations"),
  updateAdminRecommendationSettings: (input) => apiRequest("/admin/recommendations/settings", { method: "PATCH", body: JSON.stringify(input) }),
  createAdminRecommendationAssociation: (input) => apiRequest("/admin/recommendations/associations", { method: "POST", body: JSON.stringify(input) }),
  deleteAdminRecommendationAssociation: (id) => apiRequest(`/admin/recommendations/associations/${id}`, { method: "DELETE" }),
  getAdminUsers: (query = "") => apiRequest(`/admin/users${query}`),
  getAdminUserStats: () => apiRequest("/admin/users/stats"),
  getAdminUser: (id) => apiRequest(`/admin/users/${id}`),
  createAdminUser: (input) => apiRequest("/admin/users", { method: "POST", body: JSON.stringify(input) }),
  updateAdminUser: (id, input) => apiRequest(`/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  updateAdminUserStatus: (id, status) => apiRequest(`/admin/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  archiveAdminUser: (id) => apiRequest(`/admin/users/${id}`, { method: "DELETE" }),
  resetAdminUserPassword: (id, input) => apiRequest(`/admin/users/${id}/password-reset`, { method: "POST", body: JSON.stringify(input) }),
  getAdminProduct: (id) => apiRequest(`/admin/products/${id}`),
  createAdminProduct: (input) => apiRequest("/admin/products", { method: "POST", body: JSON.stringify(input) }),
  updateAdminProduct: (id, input) => apiRequest(`/admin/products/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  archiveAdminProduct: (id) => apiRequest(`/admin/products/${id}`, { method: "DELETE" }),
  getAdminVariants: (query = "") => apiRequest(`/admin/variants${query}`),
  getAdminInventory: (query = "") => apiRequest(`/admin/inventory${query}`),
  getAdminInventoryStats: () => apiRequest("/admin/inventory/stats"),
  getAdminInventoryMovements: (query = "") => apiRequest(`/admin/inventory/movements${query}`),
  getAdminInventoryAdjustments: (query = "") => apiRequest(`/admin/inventory/adjustments${query}`),
  getAdminInventoryReservations: (query = "") => apiRequest(`/admin/inventory/reservations${query}`),
  receiveAdminInventoryReturn: (input, idempotencyKey) => apiRequest("/admin/inventory/returns/receive", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  createAdminInventoryAdjustment: (input, idempotencyKey) => apiRequest("/admin/inventory/adjustments", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  createAdminVariant: (productId, input) => apiRequest(`/admin/products/${productId}/variants`, { method: "POST", body: JSON.stringify(input) }),
  updateAdminVariant: (id, input) => apiRequest(`/admin/variants/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  archiveAdminVariant: (id) => apiRequest(`/admin/variants/${id}`, { method: "DELETE" }),
  adjustAdminVariantStock: (id, input, idempotencyKey) => apiRequest(`/admin/variants/${id}/stock`, { method: "PATCH", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  getAdminVariantMovements: (id, query = "") => apiRequest(`/admin/variants/${id}/inventory-movements${query}`),
  getAdminBrands: (query = "") => apiRequest(`/admin/brands${query}`),
  getAdminBrand: (id) => apiRequest(`/admin/brands/${id}`),
  createAdminBrand: (input) => apiRequest("/admin/brands", { method: "POST", body: JSON.stringify(input) }),
  updateAdminBrand: (id, input) => apiRequest(`/admin/brands/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  archiveAdminBrand: (id) => apiRequest(`/admin/brands/${id}`, { method: "DELETE" }),
  getAdminCategories: (query = "") => apiRequest(`/admin/categories${query}`),
  getAdminCategoryComparisonAttributes: (categoryId) => apiRequest(`/admin/categories/${categoryId}/comparison-attributes`),
  createAdminCategoryComparisonAttribute: (categoryId, input) => apiRequest(`/admin/categories/${categoryId}/comparison-attributes`, { method: "POST", body: JSON.stringify(input) }),
  updateAdminCategoryComparisonAttribute: (categoryId, id, input) => apiRequest(`/admin/categories/${categoryId}/comparison-attributes/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteAdminCategoryComparisonAttribute: (categoryId, id) => apiRequest(`/admin/categories/${categoryId}/comparison-attributes/${id}`, { method: "DELETE" }),
  getAdminCategory: (id) => apiRequest(`/admin/categories/${id}`),
  createAdminCategory: (input) => apiRequest("/admin/categories", { method: "POST", body: JSON.stringify(input) }),
  updateAdminCategory: (id, input) => apiRequest(`/admin/categories/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  archiveAdminCategory: (id) => apiRequest(`/admin/categories/${id}`, { method: "DELETE" }),
  getAdminOrders: (query = "") => apiRequest(`/admin/orders${query}`),
  getAdminOrderStats: () => apiRequest("/admin/orders/stats"),
  getAdminOrder: (id) => apiRequest(`/admin/orders/${id}`),
  getAdminOrderActions: (id) => apiRequest(`/admin/orders/${id}/available-actions`),
  performAdminOrderAction: (id, action, input, idempotencyKey) => apiRequest(`/admin/orders/${id}/actions/${action}`, { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  addAdminOrderNote: (id, note) => apiRequest(`/admin/orders/${id}/notes`, { method: "POST", body: JSON.stringify({ note }) }),
  getAdminOrderInvoice: (id) => apiRequest(`/admin/orders/${id}/invoice`),
  updateAdminOrderStatus: (id, input, idempotencyKey) => apiRequest(`/admin/orders/${id}/status`, { method: "PATCH", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input) }),
  updateAdminOrderFulfillment: (id, input) => apiRequest(`/admin/orders/${id}/fulfillment`, { method: "PATCH", body: JSON.stringify(input) }),
  getAdminFulfillmentStats: () => apiRequest("/admin/fulfillment/stats"),
  getAdminFulfillmentQueue: (query = "") => apiRequest(`/admin/fulfillment/queue${query}`),
  startAdminPicking: (orderId, key) => apiRequest(`/admin/fulfillment/orders/${orderId}/start-picking`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({}) }),
  getAdminFulfillment: (id) => apiRequest(`/admin/fulfillment/fulfillments/${id}`),
  updateAdminPickItem: (id, itemId, input) => apiRequest(`/admin/fulfillment/fulfillments/${id}/items/${itemId}`, { method: "PATCH", body: JSON.stringify(input) }),
  completeAdminPicking: (id, key) => apiRequest(`/admin/fulfillment/fulfillments/${id}/complete-picking`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({}) }),
  packAdminFulfillment: (id, input, key) => apiRequest(`/admin/fulfillment/fulfillments/${id}/pack`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminShipments: (query = "") => apiRequest(`/admin/fulfillment/shipments${query}`),
  createAdminShipment: (input, key) => apiRequest("/admin/fulfillment/shipments", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminShipment: (id) => apiRequest(`/admin/fulfillment/shipments/${id}`),
  assignAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/assign`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  dispatchAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/dispatch`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  setAdminShipmentOutForDelivery: (id, key) => apiRequest(`/admin/fulfillment/shipments/${id}/out-for-delivery`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({}) }),
  deliverAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/deliver`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  failAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/fail`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  retryAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/retry`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  requestAdminShipmentReturn: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/return-to-warehouse`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  confirmAdminShipmentReturn: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/confirm-return`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  cancelAdminShipment: (id, input, key) => apiRequest(`/admin/fulfillment/shipments/${id}/cancel`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminDrivers: (query = "") => apiRequest(`/admin/fulfillment/drivers${query}`),
  createAdminDriver: (input) => apiRequest("/admin/fulfillment/drivers", { method: "POST", body: JSON.stringify(input) }),
  getAdminDriver: (id) => apiRequest(`/admin/fulfillment/drivers/${id}`),
  updateAdminDriver: (id, input) => apiRequest(`/admin/fulfillment/drivers/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  setAdminDriverStatus: (id, status) => apiRequest(`/admin/fulfillment/drivers/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  getAdminCodCollections: (query = "") => apiRequest(`/admin/fulfillment/cod/collections${query}`),
  collectAdminCod: (shipmentId, input, key) => apiRequest(`/admin/fulfillment/cod/shipments/${shipmentId}/collect`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getAdminCodSettlements: (query = "") => apiRequest(`/admin/fulfillment/cod/settlements${query}`),
  createAdminCodSettlement: (input, key) => apiRequest("/admin/fulfillment/cod/settlements", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  confirmAdminCodSettlement: (id, input, key) => apiRequest(`/admin/fulfillment/cod/settlements/${id}/confirm`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(input) }),
  getOrderTracking: (id) => apiRequest(`/orders/${id}/tracking`),
  getAdminReviews: (query = "") => apiRequest(`/admin/reviews${query}`),
  getAdminReviewStats: () => apiRequest("/admin/reviews/stats"),
  getAdminReview: (id) => apiRequest(`/admin/reviews/${id}`),
  getAdminReviewHistory: (id) => apiRequest(`/admin/reviews/${id}/history`),
  moderateAdminReview: (id, action, input) => apiRequest(`/admin/reviews/${id}/${action}`, { method: "POST", body: JSON.stringify(input) }),
  replyToReview: (id, input) => apiRequest(`/admin/reviews/${id}/reply`, { method: "POST", body: JSON.stringify(input) }),
  getAdminReviewReports: (query = "") => apiRequest(`/admin/reviews/reports${query}`),
  resolveAdminReviewReport: (id, input) => apiRequest(`/admin/reviews/reports/${id}/resolve`, { method: "POST", body: JSON.stringify(input) }),
  getAdminReviewSettings: () => apiRequest("/admin/reviews/settings"),
  updateAdminReviewSettings: (input) => apiRequest("/admin/reviews/settings", { method: "PATCH", body: JSON.stringify(input) }),
  reconcileAdminReviewSummaries: () => apiRequest("/admin/reviews/summaries/reconcile", { method: "POST", body: JSON.stringify({}) }),
  updateAdminReviewStatus: (id, input) => apiRequest(`/admin/reviews/${id}/status`, { method: "PATCH", body: JSON.stringify(input) }),
  getAdminReports: (query = "") => apiRequest(`/admin/reports${query}`),
  getAdminSalesReport: (path, query = "") => apiRequest(`/admin/reports/sales/${path}${query}`),
  getAdminOrderReport: (path, query = "") => apiRequest(`/admin/reports/orders/${path}${query}`),
};
