import { AppsScriptRpcError } from "@gasboost/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { AppType } from "../../../backend/main";
import { positionName } from "../../../shared/position";
import { useAuth } from "../../contexts/AuthContext";
import { client } from "../../lib/auth-rpc";

const formSchema = z.object({ name: positionName, isPresident: z.boolean() });
const initialValues = { name: "", isPresident: false };
type Position = AppType["listPositions"]["result"][number];

function errorMessage(error: unknown) {
  return error instanceof AppsScriptRpcError
    ? error.message
    : "操作に失敗しました。時間をおいて再試行してください。";
}

export function PositionsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["positions", user?.id];
  const positions = useQuery({
    queryKey,
    queryFn: () => client.listPositions(),
  });
  const [editing, setEditing] = useState<Position | null>(null);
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
    defaultValues: initialValues,
  });

  useEffect(() => {
    if (editing) setFocus("name");
  }, [editing, setFocus]);

  const save = useMutation({
    mutationFn: async ({
      name,
      isPresident,
      id,
    }: z.infer<typeof formSchema> & { id?: string }) => {
      if (id) await client.renamePosition({ id, name });
      else await client.createPosition({ name, isPresident });
    },
    onSuccess: async (_, { id }) => {
      setEditing(null);
      reset(initialValues);
      setNotice(id ? "役職名を変更しました。" : "役職を追加しました。");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const retire = useMutation({
    mutationFn: (id: string) => client.retirePosition({ id }),
    onSuccess: async () => {
      setRetiring(null);
      setNotice("役職を廃止しました。");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const busy = save.isPending || retire.isPending;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        役職管理
      </h1>
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle>
            <h2>{editing ? "役職名の変更" : "役職の追加"}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="space-y-3"
            onSubmit={handleSubmit((values) => {
              if (busy) return;
              setNotice("");
              save.mutate({ ...values, id: editing?.id });
            })}
          >
            <div className="grid max-w-xl gap-2">
              <label htmlFor="position-name" className="text-sm font-medium">
                役職名
              </label>
              <Input
                id="position-name"
                className="h-11 bg-background"
                {...register("name")}
                readOnly={busy}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={
                  errors.name ? "position-name-error" : undefined
                }
              />
              {errors.name && (
                <p
                  id="position-name-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {errors.name.message}
                </p>
              )}
            </div>
            {!editing && (
              <label className="flex min-h-10 w-fit items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  {...register("isPresident")}
                  disabled={busy}
                />
                社長相当の役職として登録する
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={busy}>
                {save.isPending && <Spinner />}
                {save.isPending
                  ? "保存中…"
                  : editing
                    ? "変更を保存"
                    : "追加する"}
              </Button>
              {editing && (
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => {
                    save.reset();
                    setEditing(null);
                    reset(initialValues);
                  }}
                >
                  変更をキャンセル
                </Button>
              )}
            </div>
          </form>
          {save.isError && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(save.error)}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div role="status" className={notice ? "" : "sr-only"}>
        {notice && (
          <Alert
            role="presentation"
            className="border-primary/20 bg-accent text-accent-foreground"
          >
            {notice}
          </Alert>
        )}
      </div>
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle>
            <h2 ref={listHeading} tabIndex={-1}>
              役職一覧
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {positions.isFetching && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Spinner />
              {positions.data ? "役職一覧を更新中…" : "役職を読み込み中…"}
            </p>
          )}
          {positions.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                役職一覧を取得できませんでした。
              </AlertDescription>
              <Button
                variant="outline"
                className="mt-2 w-fit"
                disabled={positions.isFetching}
                onClick={() => void positions.refetch()}
              >
                再読み込み
              </Button>
            </Alert>
          )}
          {positions.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              登録済みの役職はありません。
            </p>
          )}
          {!!positions.data?.length && (
            <table className="w-full table-fixed text-sm">
              <thead className="border-y bg-muted/60 text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="px-2 py-3 font-medium sm:px-4">
                    役職名
                  </th>
                  <th scope="col" className="w-14 py-3 font-medium sm:w-24">
                    状態
                  </th>
                  <th
                    scope="col"
                    className="w-24 px-2 py-3 font-medium sm:w-48"
                  >
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {positions.data.map((position) => (
                  <tr key={position.id} className="border-b">
                    <th
                      scope="row"
                      className="px-2 py-3 text-left font-medium wrap-anywhere sm:px-4"
                    >
                      {position.name}
                      {position.isPresident && (
                        <span className="mt-1 block w-fit rounded-full bg-accent px-2 py-1 text-xs text-accent-foreground">
                          社長相当
                        </span>
                      )}
                    </th>
                    <td className="py-3">
                      {position.status === "active" ? "有効" : "廃止"}
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center">
                        <Button
                          variant="outline"
                          className="min-h-10"
                          disabled={busy}
                          onClick={() => {
                            save.reset();
                            setNotice("");
                            setEditing(position);
                            reset({
                              name: position.name,
                              isPresident: position.isPresident,
                            });
                          }}
                        >
                          名称変更
                        </Button>
                        {position.status === "active" && (
                          <AlertDialog
                            open={retiring === position.id}
                            onOpenChange={(open, event) => {
                              if (retire.isPending) {
                                event.cancel();
                                return;
                              }
                              retire.reset();
                              setRetiring(open ? position.id : null);
                            }}
                          >
                            <AlertDialogTrigger
                              disabled={busy}
                              render={
                                <Button
                                  variant="ghost"
                                  className="min-h-10 text-destructive"
                                />
                              }
                            >
                              廃止
                            </AlertDialogTrigger>
                            <AlertDialogContent
                              initialFocus={retireCancel}
                              finalFocus={() =>
                                retire.isPending || retire.isSuccess
                                  ? listHeading.current
                                  : true
                              }
                            >
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  役職を廃止しますか？
                                </AlertDialogTitle>
                                <AlertDialogDescription className="wrap-anywhere">
                                  「{position.name}」の状態を廃止に変更します。
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              {retire.isError && (
                                <Alert variant="destructive">
                                  <AlertDescription>
                                    {errorMessage(retire.error)}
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
                                    retire.mutate(position.id);
                                  }}
                                >
                                  {retire.isPending && <Spinner />}
                                  {retire.isPending ? "廃止中…" : "廃止する"}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
