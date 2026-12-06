import { useBootstrap } from "@gasboost/bootstrap/react";
import { Building2, ChevronRight, CircleUserRound } from "lucide-react";
import type { ReactNode } from "react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useNavigate,
} from "react-router-dom";
import {
  approvalRoutePermissions,
  employeeManagement,
  officeManagement,
  organizationManagement,
  policy,
  positionManagement,
  requestFormPermissions,
} from "../../shared/policy";
import { routes } from "../../shared/routes";
import { AuthProvider, useAuth } from "../contexts/AuthContext";
import { ApprovalRoutesPage } from "../features/approval-routes/ApprovalRoutesPage";
import { EmployeesPage } from "../features/employees/EmployeesPage";
import { OfficesPage } from "../features/offices/OfficesPage";
import { OrganizationsPage } from "../features/organizations/OrganizationsPage";
import { PositionsPage } from "../features/positions/PositionsPage";
import { RequestFormsPage } from "../features/request-forms/RequestFormsPage";
import { RequestsPage } from "../features/requests/RequestsPage";
import { AccessLayout, AppLayout } from "./AppLayout";
import { AppsScriptSignInPage } from "./AppsScriptSignInPage";
import { BootstrapPage } from "./BootstrapPage";
import { ForbiddenPage } from "./ForbiddenPage";
import { AuthGuard, BootstrapGuard, PermissionGuard } from "./Guard";
import { Button } from "./ui/button";
import { Card, CardHeader, CardTitle } from "./ui/card";

export function AuthApp({ sessionEffects }: { sessionEffects?: ReactNode }) {
  return (
    <Routes>
      <Route element={<AccessLayout />}>
        <Route path={routes.system.bootstrap} element={<BootstrapRoute />} />
      </Route>
      <Route element={<BootstrapGuard />}>
        <Route
          element={
            <AuthProvider>
              {sessionEffects}
              <SessionRoutes />
            </AuthProvider>
          }
        >
          <Route element={<AccessLayout />}>
            <Route
              path={routes.auth.signIn}
              element={<AppsScriptSignInPage />}
            />
          </Route>
          <Route element={<AuthGuard />}>
            <Route element={<AppLayout />}>
              <Route path={routes.home} element={<Account />} />
              <Route path={routes.requests} element={<RequestsPage />} />
              <Route
                element={
                  <PermissionGuard requirement={organizationManagement} />
                }
              >
                <Route
                  path={routes.organizations}
                  element={<OrganizationsPage />}
                />
              </Route>
              <Route
                element={<PermissionGuard requirement={employeeManagement} />}
              >
                <Route path={routes.employees} element={<EmployeesPage />} />
              </Route>
              <Route
                element={<PermissionGuard requirement={officeManagement} />}
              >
                <Route path={routes.offices} element={<OfficesPage />} />
              </Route>
              <Route
                element={<PermissionGuard requirement={positionManagement} />}
              >
                <Route path={routes.positions} element={<PositionsPage />} />
              </Route>
              <Route
                element={
                  <PermissionGuard requirement={requestFormPermissions.list} />
                }
              >
                <Route
                  path={routes.requestForms}
                  element={<RequestFormsPage />}
                />
              </Route>
              <Route
                element={
                  <PermissionGuard
                    requirement={approvalRoutePermissions.list}
                  />
                }
              >
                <Route
                  path={routes.approvalRoutes}
                  element={<ApprovalRoutesPage />}
                />
              </Route>
              <Route
                path={routes.system.forbidden}
                element={<ForbiddenPage />}
              />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to={routes.home} replace />} />
        </Route>
      </Route>
    </Routes>
  );
}

function Account() {
  const { user } = useAuth();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">ホーム</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="gap-3 sm:[--card-spacing:--spacing(5)]">
            <span className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
              <CircleUserRound className="size-5" aria-hidden="true" />
            </span>
            <div>
              <CardTitle>
                <h2>ログイン中のアカウント</h2>
              </CardTitle>
              <p className="mt-1 break-all text-sm text-muted-foreground">
                {user?.name}
              </p>
            </div>
          </CardHeader>
        </Card>
        {user && policy.can(user.data.permissions, officeManagement) && (
          <Card>
            <CardHeader className="gap-3 sm:[--card-spacing:--spacing(5)]">
              <span className="grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                <Building2 className="size-5" aria-hidden="true" />
              </span>
              <CardTitle>
                <h2>拠点管理</h2>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                拠点の新設、名称変更、廃止ができます。
              </p>
              <Button
                variant="outline"
                className="mt-1 min-h-11 justify-self-start"
                render={<Link to={routes.offices} />}
                nativeButton={false}
              >
                拠点一覧を開く
                <ChevronRight aria-hidden="true" />
              </Button>
            </CardHeader>
          </Card>
        )}
      </div>
    </div>
  );
}

function BootstrapRoute() {
  const { initialized } = useBootstrap();
  const navigate = useNavigate();
  if (initialized) return <Navigate to={routes.auth.signIn} replace />;
  return (
    <BootstrapPage
      onInitialized={() => navigate(routes.auth.signIn, { replace: true })}
    />
  );
}

function SessionRoutes() {
  const { isSessionRestoreFailed } = useAuth();
  return isSessionRestoreFailed ? (
    <AccessLayout>
      <AppsScriptSignInPage />
    </AccessLayout>
  ) : (
    <Outlet />
  );
}
