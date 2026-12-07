import {
  Building2,
  ClipboardList,
  ContactRound,
  House,
  Layers3,
  LogOut,
  Network,
  Users,
  Workflow,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import {
  approvalRoutePermissions,
  employeeManagement,
  officeManagement,
  organizationManagement,
  policy,
  positionManagement,
  requestFormPermissions,
  requestPermissions,
} from "../../shared/policy";
import { routes } from "../../shared/routes";
import { useAuth } from "../contexts/AuthContext";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

const navItem =
  "flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground";

export function AppLayout() {
  const { user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    setSigningOut(true);
    setFailed(false);
    try {
      await signOut();
    } catch {
      setFailed(true);
    } finally {
      setSigningOut(false);
    }
  }

  // Adapt the shadcn dashboard-01 sidebar and inset to the existing React Router routes.
  return (
    <div className="grid min-h-dvh bg-muted/50 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[auto_1fr]">
      <button
        type="button"
        onClick={() => document.getElementById("main-content")?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-background focus:p-3"
      >
        メインコンテンツへ移動
      </button>
      <div className="col-span-2 col-start-1 row-start-1 row-end-3 grid grid-rows-subgrid border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:col-span-1 md:block md:h-dvh md:border-r md:border-b-0">
        <div className="flex min-h-16 items-center justify-between gap-2 border-sidebar-border px-4 pr-32 md:border-b md:px-5">
          <Link to={routes.home} className="flex min-w-0 items-center gap-2.5">
            <Brand />
          </Link>
        </div>
        <nav
          aria-label="メインナビゲーション"
          className="flex flex-wrap gap-1 px-4 pb-3 md:flex-col md:px-3 md:py-5"
        >
          <NavLink to={routes.home} end className={navItem}>
            <House className="size-4" aria-hidden="true" />
            ホーム
          </NavLink>
          {user?.data.isEmployee &&
            (policy.can(user.data.permissions, requestPermissions.list) ||
              policy.can(user.data.permissions, requestPermissions.create) ||
              policy.can(
                user.data.permissions,
                requestPermissions.approvalList,
              )) && (
              <NavLink to={routes.requests} className={navItem}>
                <ClipboardList className="size-4" aria-hidden="true" />
                申請
              </NavLink>
            )}
          {user && policy.can(user.data.permissions, officeManagement) && (
            <NavLink to={routes.offices} className={navItem}>
              <Building2 className="size-4" aria-hidden="true" />
              拠点管理
            </NavLink>
          )}
          {user && policy.can(user.data.permissions, positionManagement) && (
            <NavLink to={routes.positions} className={navItem}>
              <ContactRound className="size-4" aria-hidden="true" />
              役職管理
            </NavLink>
          )}
          {user &&
            policy.can(user.data.permissions, organizationManagement) && (
              <NavLink to={routes.organizations} className={navItem}>
                <Network className="size-4" aria-hidden="true" />
                組織管理
              </NavLink>
            )}
          {user && policy.can(user.data.permissions, employeeManagement) && (
            <NavLink to={routes.employees} className={navItem}>
              <Users className="size-4" aria-hidden="true" />
              社員管理
            </NavLink>
          )}
          {user &&
            policy.can(user.data.permissions, requestFormPermissions.list) && (
              <NavLink to={routes.requestForms} className={navItem}>
                <ClipboardList className="size-4" aria-hidden="true" />
                申請フォーム管理
              </NavLink>
            )}
          {user &&
            policy.can(
              user.data.permissions,
              approvalRoutePermissions.list,
            ) && (
              <NavLink to={routes.approvalRoutes} className={navItem}>
                <Workflow className="size-4" aria-hidden="true" />
                承認経路管理
              </NavLink>
            )}
        </nav>
      </div>

      <header className="z-10 col-start-2 row-start-1 flex min-h-16 min-w-0 items-center justify-end gap-4 px-4 md:border-b md:bg-card md:px-8">
        <span className="hidden min-w-0 truncate text-sm font-medium md:block">
          {user?.name}
        </span>
        <Button
          variant="outline"
          size="lg"
          className="min-h-11 md:min-h-0"
          disabled={signingOut}
          onClick={() => void logout()}
        >
          {signingOut ? <Spinner /> : <LogOut aria-hidden="true" />}
          {signingOut ? "ログアウト中…" : "ログアウト"}
        </Button>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="col-span-2 row-start-3 mx-auto w-full max-w-6xl md:col-span-1 md:col-start-2 md:row-start-2 px-4 py-6 outline-none sm:px-6 md:px-8 md:py-9"
      >
        <div className="sr-only" role="status">
          {signingOut ? "ログアウト中…" : ""}
        </div>
        {failed && (
          <Alert variant="destructive" className="mb-5">
            ログアウトできませんでした。再試行してください。
          </Alert>
        )}
        <div inert={signingOut}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function Brand() {
  return (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Layers3 className="size-4" aria-hidden="true" />
      </span>
      <span className="font-semibold tracking-tight">GAS BOOST</span>
    </>
  );
}

export function AccessLayout({ children }: { children?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted/50">
      <header className="flex min-h-16 items-center gap-2.5 border-b bg-card px-4 sm:px-8">
        <Brand />
      </header>
      <main className="grid flex-1 place-items-center px-4 py-10">
        {children ?? <Outlet />}
      </main>
    </div>
  );
}
