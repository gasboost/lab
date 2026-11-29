import { useBootstrap } from "@gasboost/bootstrap/react";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { policy } from "../../shared/policy";
import { routes } from "../../shared/routes";
import { useAuth } from "../contexts/AuthContext";
import { AccessLayout } from "./AppLayout";
import { Card, CardHeader } from "./ui/card";
import { Spinner } from "./ui/spinner";

export function BootstrapGuard() {
  const { initialized } = useBootstrap();
  const { search } = useLocation();
  if (!initialized) {
    return (
      <Navigate to={{ pathname: routes.system.bootstrap, search }} replace />
    );
  }

  return <Outlet />;
}

export function AuthGuard() {
  const { user, isLoading, isSessionRestoreFailed } = useAuth();

  if (isSessionRestoreFailed) return null;
  if (!user && isLoading) {
    return (
      <AccessLayout>
        <Card className="w-full max-w-md">
          <CardHeader>
            <p role="status" className="flex items-center gap-2">
              <Spinner /> 認証を確認しています…
            </p>
          </CardHeader>
        </Card>
      </AccessLayout>
    );
  }
  if (!user) return <Navigate to={routes.auth.signIn} replace />;

  return <Outlet />;
}

type PermissionGuardProps = {
  requirement: Parameters<typeof policy.can>[1];
};

export function PermissionGuard({ requirement }: PermissionGuardProps) {
  const { user, isSessionRestoreFailed } = useAuth();

  if (isSessionRestoreFailed) return null;
  if (!user) return <Navigate to={routes.auth.signIn} replace />;

  if (!policy.can(user.data.permissions, requirement)) {
    return <Navigate to={routes.system.forbidden} replace />;
  }

  return <Outlet />;
}

export function Can({
  requirement,
  children,
}: { children: ReactNode } & PermissionGuardProps) {
  const { user, isLoading, isSessionRestoreFailed } = useAuth();

  if (isLoading || isSessionRestoreFailed) return null;
  if (!user) return <Navigate to={routes.auth.signIn} replace />;

  if (!policy.can(user.data.permissions, requirement)) {
    return <Navigate to={routes.system.forbidden} replace />;
  }

  return <>{children}</>;
}
