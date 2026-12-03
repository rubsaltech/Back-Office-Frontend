import { Routes, Route, Navigate } from 'react-router-dom'
import BusinessLayout from './portals/business/BusinessLayout'
import DashboardPage from './portals/business/pages/DashboardPage'
import InventoryPage from './portals/business/pages/inventory/InventoryPage'
import ServicesPage from './portals/business/pages/services/ServicesPage'
import ServiceTrackingPage from './portals/business/pages/servicetracking/ServiceTrackingPage'
import CustomersPage from './portals/business/pages/customers/CustomersPage'
import EmployeesPage from './portals/business/pages/employees/EmployeesPage'
import RolesPage from './portals/business/pages/roles/RolesPage'
import FloorPlanPage from './portals/business/pages/floor/FloorPlanPage'
import LabelsPage from './portals/business/pages/labels/LabelsPage'
import TagsPage from './portals/business/pages/tags/TagsPage'
import StoresPage from './portals/business/pages/stores/StoresPage'
import SettingsPage from './portals/business/pages/settings/SettingsPage'
import PosPage from './portals/business/pages/pos/PosPage'
import ReplacePage from './portals/business/pages/replace/ReplacePage'
import LoginPage from './portals/business/auth/LoginPage'
import SignupPage from './portals/business/auth/SignupPage'
import VerifyEmailPage from './portals/business/auth/VerifyEmailPage'
import ForgotPasswordPage from './portals/business/auth/ForgotPasswordPage'
import ResetPasswordPage from './portals/business/auth/ResetPasswordPage'
import { ProtectedRoute } from './portals/business/auth/ProtectedRoute'
import { RequirePerm } from './portals/business/auth/permissions'
import { PortalPlaceholder } from './portals/PortalPlaceholder'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/business" replace />} />

      {/* Business auth (outside the app shell) */}
      <Route path="/business/login" element={<LoginPage />} />
      <Route path="/business/signup" element={<SignupPage />} />
      <Route path="/business/verify-email" element={<VerifyEmailPage />} />
      <Route path="/business/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/business/reset-password" element={<ResetPasswordPage />} />

      {/* Business portal (app shell) — auth-guarded */}
      <Route element={<ProtectedRoute />}>
        <Route path="/business" element={<BusinessLayout />}>
          <Route index element={<RequirePerm perm="dashboard.view"><DashboardPage /></RequirePerm>} />
          <Route path="inventory" element={<RequirePerm perm="product.view"><InventoryPage /></RequirePerm>} />
          <Route path="services" element={<RequirePerm perm="service.view"><ServicesPage /></RequirePerm>} />
          <Route path="service-tracking" element={<RequirePerm perm="servicejob.view"><ServiceTrackingPage /></RequirePerm>} />
          <Route path="customers" element={<RequirePerm perm="customer.view"><CustomersPage /></RequirePerm>} />
          <Route path="employees" element={<RequirePerm perm="employee.view"><EmployeesPage /></RequirePerm>} />
          <Route path="roles" element={<RequirePerm perm="role.view"><RolesPage /></RequirePerm>} />
          <Route path="floor-plan" element={<RequirePerm perm="floor.view"><FloorPlanPage /></RequirePerm>} />
          <Route path="labels" element={<RequirePerm perm="label.view"><LabelsPage /></RequirePerm>} />
          <Route path="tags" element={<RequirePerm perm="product.view"><TagsPage /></RequirePerm>} />
          <Route path="stores" element={<RequirePerm perm="store.view"><StoresPage /></RequirePerm>} />
          <Route path="settings" element={<RequirePerm ownerOnly><SettingsPage /></RequirePerm>} />
          <Route path="pos" element={<RequirePerm perm="order.view"><PosPage /></RequirePerm>} />
          <Route path="replace" element={<RequirePerm perm="order.create"><ReplacePage /></RequirePerm>} />
        </Route>
      </Route>

      {/* Other portals — built later */}
      <Route path="/cashier/*" element={<PortalPlaceholder name="Cashier Portal" />} />
      <Route path="/admin/*" element={<PortalPlaceholder name="Admin Portal" />} />

      <Route path="*" element={<Navigate to="/business" replace />} />
    </Routes>
  )
}
