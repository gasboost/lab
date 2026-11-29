import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { routes } from "../../shared/routes";
import { useAuth } from "../contexts/AuthContext";

export function AppsScriptSignInPage() {
  const {
    user,
    isLoading,
    isSessionRestoreFailed,
    signInAppsScript,
    restoreSession,
  } = useAuth();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  if (user && !isLoading && !isSessionRestoreFailed)
    return <Navigate to={routes.home} replace />;

  async function signIn() {
    setPending(true);
    setFailed(false);
    try {
      if (isSessionRestoreFailed) await restoreSession();
      else await signInAppsScript();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <Card className="w-full max-w-md shadow-sm sm:[--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold">ログイン</h1>
        </CardTitle>
        <CardDescription>
          Apps Script で利用中の Google アカウントでログインします。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {(failed || isSessionRestoreFailed) && (
          <Alert variant="destructive">
            <AlertDescription>
              認証を確認できませんでした。再試行してください。アカウントが未登録の場合は管理者にお問い合わせください。
            </AlertDescription>
          </Alert>
        )}
        <Button
          className="min-h-11 w-full"
          disabled={isLoading || pending}
          onClick={() => void signIn()}
        >
          {(isLoading || pending) && <Spinner />}
          {pending
            ? isSessionRestoreFailed
              ? "認証を再確認中…"
              : "ログイン中…"
            : isLoading
              ? "認証を確認しています…"
              : isSessionRestoreFailed
                ? "認証を再確認"
                : "Google アカウントでログイン"}
        </Button>
        <p role="status" className="sr-only">
          {pending || isLoading ? "認証を確認しています…" : ""}
        </p>
      </CardContent>
    </Card>
  );
}
