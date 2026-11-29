import { AppsScriptRpcError } from "@gasboost/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Pencil, Plus, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { AppType } from "../../../backend/main";
import { officeName } from "../../../shared/office";
import { useAuth } from "../../contexts/AuthContext";
import { client } from "../../lib/auth-rpc";

const formSchema = z.object({ name: officeName });
type Office = AppType["listOffices"]["result"][number];

function operationErrorMessage(error: unknown) {
  return error instanceof AppsScriptRpcError
    ? error.message
    : "操作に失敗しました。時間をおいて再試行してください。";
}

export function OfficesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["offices", user?.id];
  const offices = useQuery({
    queryKey,
    queryFn: () => client.listOffices(),
  });
  const [editing, setEditing] = useState<Office | null>(null);
  const [retiring, setRetiring] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const listHeading = useRef<HTMLHeadingElement>(null);
  const retireCancel = useRef<HTMLButtonElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "" },
  });

  useEffect(() => {
    if (editing) setFocus("name");
  }, [editing, setFocus]);

  const save = useMutation({
    mutationFn: async ({ name, id }: { name: string; id?: string }) => {
      if (id) await client.renameOffice({ id, name });
      else await client.createOffice({ name });
    },
    onSuccess: async (_, { id }) => {
      setNotice(id ? "拠点名を変更しました。" : "拠点を新設しました。");
      setEditing(null);
      reset({ name: "" });
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const retire = useMutation({
    mutationFn: (id: string) => client.retireOffice({ id }),
    onSuccess: async () => {
      setNotice("拠点を廃止しました。");
      setRetiring(null);
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  const busy = save.isPending || retire.isPending;
  const saving = save.isPending && !notice;
  const refreshing = offices.isFetching && offices.data !== undefined;
  const loading = offices.isPending || (offices.isFetching && !offices.data);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          拠点管理
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          拠点の新設、名称変更、廃止を行います。
        </p>
      </header>

      <Card className="shadow-sm sm:[--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle>
            <h2>{editing ? "拠点名の変更" : "拠点の新設"}</h2>
          </CardTitle>
          {editing && (
            <CardDescription className="wrap-anywhere">
              変更前の名称：{editing.name}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="space-y-2"
            onSubmit={handleSubmit((values) => {
              if (busy) return;
              setNotice("");
              save.mutate({ ...values, id: editing?.id });
            })}
          >
            <label className="text-sm font-medium" htmlFor="office-name">
              拠点名
            </label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                id="office-name"
                className="h-11 max-w-xl bg-background"
                placeholder="例：東京本社"
                {...register("name")}
                readOnly={busy}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "office-name-error" : undefined}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  className="min-h-11 flex-1 px-4"
                  disabled={busy}
                >
                  {saving ? (
                    <Spinner />
                  ) : editing ? (
                    <Pencil aria-hidden="true" />
                  ) : (
                    <Plus aria-hidden="true" />
                  )}
                  {saving ? "保存中…" : editing ? "変更を保存" : "新設する"}
                </Button>
                {editing && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 flex-1"
                    disabled={busy}
                    onClick={() => {
                      save.reset();
                      setEditing(null);
                      reset({ name: "" });
                    }}
                  >
                    変更をキャンセル
                  </Button>
                )}
              </div>
            </div>
            {errors.name && (
              <p
                id="office-name-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {errors.name.message}
              </p>
            )}
          </form>
          {save.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                {operationErrorMessage(save.error)}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div role="status" className={notice || saving ? "" : "sr-only"}>
        {saving && <span className="sr-only">拠点情報を保存中…</span>}
        {notice && (
          <Alert
            role="presentation"
            className="border-primary/20 bg-accent text-accent-foreground"
          >
            <Check aria-hidden="true" />
            {notice}
          </Alert>
        )}
      </div>

      <Card
        role="region"
        aria-labelledby="office-list-heading"
        className="pb-0 shadow-sm sm:[--card-spacing:--spacing(5)]"
      >
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>
            <h2 id="office-list-heading" ref={listHeading} tabIndex={-1}>
              拠点一覧
            </h2>
          </CardTitle>
          {offices.data && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {offices.data.length}件
            </span>
          )}
        </CardHeader>
        <div
          role="status"
          className={
            loading || refreshing
              ? "flex items-center gap-2 px-(--card-spacing) pb-4 text-muted-foreground"
              : "sr-only"
          }
        >
          {loading || refreshing ? (
            <>
              <Spinner /> {loading ? "拠点を読み込み中…" : "拠点一覧を更新中…"}
            </>
          ) : null}
        </div>
        {offices.isError && (
          <CardContent className="pb-4">
            <Alert variant="destructive">
              <AlertDescription>
                拠点一覧を取得できませんでした。
              </AlertDescription>
              <Button
                variant="outline"
                className="mt-2 min-h-10 justify-self-start"
                disabled={offices.isFetching}
                onClick={() => void offices.refetch()}
              >
                <RefreshCw aria-hidden="true" />
                再読み込み
              </Button>
            </Alert>
          </CardContent>
        )}
        {offices.data?.length === 0 && (
          <div className="grid justify-items-center gap-3 border-t px-4 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Building2 className="size-5" aria-hidden="true" />
            </span>
            <p className="font-medium">登録済みの拠点はありません。</p>
          </div>
        )}
        {!!offices.data?.length && (
          <table className="w-full table-fixed border-t text-sm">
            <thead className="bg-muted/60 text-left text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-3 font-medium sm:px-5">
                  拠点名
                </th>
                <th scope="col" className="w-16 py-3 font-medium sm:w-24">
                  状態
                </th>
                <th
                  scope="col"
                  className="w-24 px-3 py-3 font-medium sm:w-48 sm:px-5"
                >
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {offices.data.map((office) => (
                <tr key={office.id} className="border-t">
                  <th
                    scope="row"
                    className="px-3 py-3 text-left font-medium wrap-anywhere sm:px-5"
                  >
                    {office.name}
                  </th>
                  <td className="py-3">
                    <span
                      className={
                        office.status === "active"
                          ? "inline-flex rounded-full bg-accent px-2 py-1 text-xs font-medium text-accent-foreground"
                          : "inline-flex rounded-full bg-muted px-2 py-1 text-xs font-medium text-muted-foreground"
                      }
                    >
                      {office.status === "active" ? "有効" : "廃止"}
                    </span>
                  </td>
                  <td className="px-3 py-3 sm:px-5">
                    <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center">
                      <Button
                        variant="outline"
                        className="min-h-10"
                        disabled={busy}
                        onClick={() => {
                          save.reset();
                          setNotice("");
                          setEditing(office);
                          reset({ name: office.name });
                        }}
                      >
                        名称変更
                      </Button>
                      <AlertDialog
                        open={retiring === office.id}
                        onOpenChange={(open, event) => {
                          if (retire.isPending) {
                            event.cancel();
                            return;
                          }
                          retire.reset();
                          setRetiring(open ? office.id : null);
                        }}
                      >
                        {office.status === "active" && (
                          <AlertDialogTrigger
                            render={
                              <Button
                                variant="ghost"
                                className="min-h-10 text-destructive"
                              />
                            }
                            disabled={busy}
                          >
                            廃止
                          </AlertDialogTrigger>
                        )}
                        <AlertDialogContent
                          className="max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto overscroll-contain"
                          initialFocus={retireCancel}
                          finalFocus={() =>
                            retire.isPending || retire.isSuccess
                              ? listHeading.current
                              : true
                          }
                        >
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              拠点を廃止しますか？
                            </AlertDialogTitle>
                            <AlertDialogDescription className="wrap-anywhere">
                              「{office.name}」の状態を廃止に変更します。
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <p role="status" className="sr-only">
                            {retire.isPending ? "拠点を廃止中…" : ""}
                          </p>
                          {retire.isError && (
                            <Alert variant="destructive">
                              <AlertDescription>
                                {operationErrorMessage(retire.error)}
                              </AlertDescription>
                            </Alert>
                          )}
                          <AlertDialogFooter>
                            <AlertDialogCancel
                              ref={retireCancel}
                              size="lg"
                              disabled={busy}
                            >
                              キャンセル
                            </AlertDialogCancel>
                            <AlertDialogAction
                              variant="destructive"
                              size="lg"
                              disabled={busy}
                              onClick={() => {
                                setNotice("");
                                retire.mutate(office.id);
                              }}
                            >
                              {retire.isPending && <Spinner />}
                              {retire.isPending ? "廃止中…" : "廃止する"}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
