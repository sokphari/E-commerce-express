import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "./components/AppLayout";
import { AuthProvider } from "./context/AuthContext";
import { ComparisonProvider } from "./context/ComparisonContext";
import AccountPage from "./pages/AccountPage";
import RecommendationPreferencesPage from "./pages/RecommendationPreferencesPage";
import AdminRecommendationsPage from "./pages/AdminRecommendationsPage";
import AdminDashboardPage from "./pages/AdminDashboardPage";
import AdminProductsPage from "./pages/AdminProductsPage";
import AdminProductFormPage from "./pages/AdminProductFormPage";
import AdminProductDetailPage from "./pages/AdminProductDetailPage";
import AdminTaxonomyListPage from "./pages/AdminTaxonomyListPage";
import AdminTaxonomyFormPage from "./pages/AdminTaxonomyFormPage";
import AdminTaxonomyDetailPage from "./pages/AdminTaxonomyDetailPage";
import AdminComparisonAttributesPage from "./pages/AdminComparisonAttributesPage";
import AdminInventoryPage from "./pages/AdminInventoryPage";
import AdminInventoryMovementsPage from "./pages/AdminInventoryMovementsPage";
import AdminInventoryAdjustmentsPage from "./pages/AdminInventoryAdjustmentsPage";
import AdminInventoryReservationsPage from "./pages/AdminInventoryReservationsPage";
import AdminOrdersPage from "./pages/AdminOrdersPage";
import AdminOrderDetailPage from "./pages/AdminOrderDetailPage";
import AdminOrderInvoicePage from "./pages/AdminOrderInvoicePage";
import AdminPaymentManagementPage from "./pages/AdminPaymentManagementPage";
import { AdminReviewOverviewPage, AdminReviewListPage, AdminReviewDetailPage, AdminReportedReviewsPage, AdminReviewSettingsPage } from "./pages/AdminReviewPages";
import { CustomerReviewsPage, CustomerReviewDetailPage } from "./pages/CustomerReviewsPage";
import AdminReportsPage from "./pages/AdminReportsPage";
import SalesOrderReportsPage from "./pages/SalesOrderReportsPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminUserFormPage from "./pages/AdminUserFormPage";
import AdminUserDetailPage from "./pages/AdminUserDetailPage";
import CartPage from "./pages/CartPage";
import CheckoutPage from "./pages/CheckoutPage";
import KhqrPaymentPage from "./pages/KhqrPaymentPage";
import CatalogPage from "./pages/CatalogPage";
import ProductDiscoveryPage from "./pages/ProductDiscoveryPage";
import LoginPage from "./pages/LoginPage";
import NotFoundPage from "./pages/NotFoundPage";
import ProductDetailPage from "./pages/ProductDetailPage";
import ProductComparisonPage from "./pages/ProductComparisonPage";
import WishlistPage from "./pages/WishlistPage";
import OrdersPage from "./pages/OrdersPage";
import OrderDetailPage from "./pages/OrderDetailPage";
import RegisterPage from "./pages/RegisterPage";
import AdminFulfillmentPage from "./pages/AdminFulfillmentPage";
import AdminFulfillmentQueuePage from "./pages/AdminFulfillmentQueuePage";
import AdminShipmentsPage from "./pages/AdminShipmentsPage";
import AdminShipmentDetailPage from "./pages/AdminShipmentDetailPage";
import AdminDriversPage from "./pages/AdminDriversPage";
import AdminCodPage from "./pages/AdminCodPage";
import OrderTrackingPage from "./pages/OrderTrackingPage";
import { AdminAfterSalesOverviewPage, AdminReturnsPage, AdminReturnDetailPage, AdminReturnPoliciesPage } from "./pages/AdminAfterSalesPage";
import { CustomerReturnsPage, CustomerReturnCreatePage, CustomerReturnDetailPage } from "./pages/CustomerReturnsPage";
import { CustomerWarrantiesPage, CustomerWarrantyClaimPage, CustomerWarrantyClaimDetailPage, AdminWarrantiesPage, AdminWarrantyClaimsPage, AdminWarrantyPoliciesPage } from "./pages/AfterSalesWarrantyPages";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <ComparisonProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<CatalogPage />} />
            <Route path="products" element={<ProductDiscoveryPage />} />
            <Route path="compare" element={<ProductComparisonPage />} />
            <Route path="products/:slug" element={<ProductDetailPage />} />
            <Route path="cart" element={<CartPage />} />
            <Route path="checkout" element={<CheckoutPage />} />
            <Route path="checkout/payment/:orderId" element={<KhqrPaymentPage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="account/preferences" element={<RecommendationPreferencesPage />} />
            <Route path="admin" element={<AdminDashboardPage />} />
            <Route path="admin/products" element={<AdminProductsPage />} />
            <Route path="admin/products/new" element={<AdminProductFormPage />} />
            <Route path="admin/products/:id/edit" element={<AdminProductFormPage />} />
            <Route path="admin/products/:id" element={<AdminProductDetailPage />} />
            <Route path="admin/catalog" element={<Navigate to="/admin/brands" replace />} />
            <Route path="admin/brands" element={<AdminTaxonomyListPage kind="brand" />} />
            <Route path="admin/brands/create" element={<AdminTaxonomyFormPage kind="brand" />} />
            <Route path="admin/brands/:id/edit" element={<AdminTaxonomyFormPage kind="brand" />} />
            <Route path="admin/brands/:id" element={<AdminTaxonomyDetailPage kind="brand" />} />
            <Route path="admin/categories" element={<AdminTaxonomyListPage kind="category" />} />
            <Route path="admin/categories/create" element={<AdminTaxonomyFormPage kind="category" />} />
            <Route path="admin/categories/:id/edit" element={<AdminTaxonomyFormPage kind="category" />} />
            <Route path="admin/categories/:id/comparison-attributes" element={<AdminComparisonAttributesPage />} />
            <Route path="admin/categories/:id" element={<AdminTaxonomyDetailPage kind="category" />} />
            <Route path="admin/users" element={<AdminUsersPage />} />
            <Route path="admin/users/create" element={<AdminUserFormPage />} />
            <Route path="admin/users/:id/edit" element={<AdminUserFormPage />} />
            <Route path="admin/users/:id" element={<AdminUserDetailPage />} />
            <Route path="admin/inventory" element={<AdminInventoryPage />} />
            <Route path="admin/inventory/movements" element={<AdminInventoryMovementsPage />} />
            <Route path="admin/inventory/adjustments" element={<AdminInventoryAdjustmentsPage />} />
            <Route path="admin/inventory/reservations" element={<AdminInventoryReservationsPage />} />
            <Route path="admin/orders" element={<AdminOrdersPage />} />
            <Route path="admin/orders/:id/invoice" element={<AdminOrderInvoicePage />} />
            <Route path="admin/orders/:id" element={<AdminOrderDetailPage />} />
            <Route path="admin/fulfillment" element={<AdminFulfillmentPage />} />
            <Route path="admin/fulfillment/picking" element={<AdminFulfillmentQueuePage mode="picking" />} />
            <Route path="admin/fulfillment/packing" element={<AdminFulfillmentQueuePage mode="packing" />} />
            <Route path="admin/fulfillment/shipments" element={<AdminShipmentsPage />} />
            <Route path="admin/fulfillment/failed-deliveries" element={<AdminShipmentsPage failedOnly />} />
            <Route path="admin/fulfillment/shipments/:id" element={<AdminShipmentDetailPage />} />
            <Route path="admin/fulfillment/drivers" element={<AdminDriversPage />} />
            <Route path="admin/fulfillment/drivers/:id" element={<AdminDriversPage />} />
            <Route path="admin/fulfillment/cod-collections" element={<AdminCodPage mode="collections" />} />
            <Route path="admin/fulfillment/cod-settlements" element={<AdminCodPage mode="settlements" />} />
            <Route path="admin/payments" element={<AdminPaymentManagementPage mode="overview" />} />
            <Route path="admin/payments/transactions" element={<AdminPaymentManagementPage mode="transactions" />} />
            <Route path="admin/payments/transactions/:id" element={<AdminPaymentManagementPage mode="transaction-detail" />} />
            <Route path="admin/payments/transactions/:id/receipt" element={<AdminPaymentManagementPage mode="admin-receipt" />} />
            <Route path="admin/payments/verification" element={<AdminPaymentManagementPage mode="verification" />} />
            <Route path="admin/payments/refunds" element={<AdminPaymentManagementPage mode="refunds" />} />
            <Route path="admin/payments/refunds/:id" element={<AdminPaymentManagementPage mode="refund-detail" />} />
            <Route path="admin/payments/reconciliation" element={<AdminPaymentManagementPage mode="reconciliation" />} />
            <Route path="admin/payments/reconciliation/:id" element={<AdminPaymentManagementPage mode="reconciliation-detail" />} />
            <Route path="admin/payments/methods" element={<AdminPaymentManagementPage mode="methods" />} />
            <Route path="admin/payments/methods/khqr" element={<AdminPaymentManagementPage mode="khqr" />} />
            <Route path="admin/payments/:id" element={<AdminPaymentManagementPage mode="transaction-detail" />} />
            <Route path="payments/:id/receipt" element={<AdminPaymentManagementPage mode="customer-receipt" />} />
            <Route path="admin/reviews" element={<AdminReviewOverviewPage />} />
            <Route path="admin/reviews/list" element={<AdminReviewListPage />} />
            <Route path="admin/reviews/moderation" element={<AdminReviewListPage mode="moderation" />} />
            <Route path="admin/reviews/reported" element={<AdminReportedReviewsPage />} />
            <Route path="admin/reviews/settings" element={<AdminReviewSettingsPage />} />
            <Route path="admin/reviews/:id" element={<AdminReviewDetailPage />} />
            <Route path="account/reviews" element={<CustomerReviewsPage />} />
            <Route path="account/reviews/:id" element={<CustomerReviewDetailPage />} />
            <Route path="admin/reports" element={<AdminReportsPage />} />
            <Route path="admin/reports/sales" element={<SalesOrderReportsPage mode="sales" report="overview" />} />
            <Route path="admin/reports/sales/products" element={<SalesOrderReportsPage mode="sales" report="products" />} />
            <Route path="admin/reports/sales/variants" element={<SalesOrderReportsPage mode="sales" report="variants" />} />
            <Route path="admin/reports/sales/brands" element={<SalesOrderReportsPage mode="sales" report="brands" />} />
            <Route path="admin/reports/sales/categories" element={<SalesOrderReportsPage mode="sales" report="categories" />} />
            <Route path="admin/reports/sales/discounts" element={<SalesOrderReportsPage mode="sales" report="discounts" />} />
            <Route path="admin/reports/sales/transactions" element={<SalesOrderReportsPage mode="sales" report="transactions" />} />
            <Route path="admin/reports/sales/slow-products" element={<SalesOrderReportsPage mode="sales" report="slow-products" />} />
            <Route path="admin/reports/inventory" element={<AdminReportsPage />} />
            <Route path="admin/reports/payments" element={<AdminReportsPage />} />
            <Route path="admin/reports/customers" element={<AdminReportsPage />} />
            <Route path="admin/reports/orders" element={<SalesOrderReportsPage mode="orders" report="overview" />} />
            <Route path="admin/reports/orders/cancellations" element={<SalesOrderReportsPage mode="orders" report="cancellations" />} />
            <Route path="admin/reports/financial" element={<AdminReportsPage />} />
            <Route path="admin/reports/profit" element={<AdminReportsPage />} />
            <Route path="admin/reports/fulfillment" element={<AdminReportsPage />} />
            <Route path="admin/reports/after-sales" element={<AdminReportsPage />} />
            <Route path="admin/reports/reviews" element={<AdminReportsPage />} />
            <Route path="admin/recommendations" element={<AdminRecommendationsPage />} />
            <Route path="wishlist" element={<WishlistPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="orders/:id" element={<OrderDetailPage />} />
            <Route path="orders/:id/tracking" element={<OrderTrackingPage />} />
            <Route path="account/returns" element={<CustomerReturnsPage />} />
            <Route path="account/returns/create/:orderId" element={<CustomerReturnCreatePage />} />
            <Route path="account/returns/:id" element={<CustomerReturnDetailPage />} />
            <Route path="account/warranties" element={<CustomerWarrantiesPage />} />
            <Route path="account/warranty-claims/new/:warrantyId" element={<CustomerWarrantyClaimPage />} />
            <Route path="account/warranty-claims/:id" element={<CustomerWarrantyClaimDetailPage />} />
            <Route path="admin/after-sales" element={<AdminAfterSalesOverviewPage />} />
            <Route path="admin/after-sales/returns" element={<AdminReturnsPage />} />
            <Route path="admin/after-sales/returns/:id" element={<AdminReturnDetailPage />} />
            <Route path="admin/after-sales/policies" element={<AdminReturnPoliciesPage />} />
            <Route path="admin/after-sales/warranties" element={<AdminWarrantiesPage />} />
            <Route path="admin/after-sales/warranty-claims" element={<AdminWarrantyClaimsPage />} />
            <Route path="admin/after-sales/policies/warranties" element={<AdminWarrantyPoliciesPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </ComparisonProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
