import { AppsScriptRpcError } from "@gasboost/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/contexts/AuthContext";
import { client } from "@/lib/auth-rpc";
import type { AppType } from "../../../backend/main";
import { policy, requestFormPermissions } from "../../../shared/policy";
import {
  formName,
  type RequestFormDefinition,
  requestFormDefinition,
} from "../../../shared/requestForm";
import { controlClass, FieldEditor } from "./FieldEditor";
import { FormAudienceFields } from "./FormAudienceFields";
import { RequestFormPreview } from "./RequestFormPreview";

type FormDetail = AppType["getRequestForm"]["result"];
type ListedForm = AppType["listRequestForms"]["result"]["forms"][number];
type MasterOption = AppType["listRequestForms"]["result"]["positions"][number];
type FormTarget = Pick<ListedForm, "id" | "revision">;
type Action = "publish" | "republish" | "retire" | "delete";

const statuses = { draft: "未公開", published: "公開中", retired: "廃止済み" };
const emptyDraft: RequestFormDefinition = { name: "", fields: [] };
const duplicateSchema = z.object({ name: formName });

function ErrorAlert({ error }: { error: unknown }) {
  return (
    <Alert variant="destructive">
      <AlertDescription className="whitespace-pre-line">
        {error instanceof AppsScriptRpcError
          ? error.message
          : "操作に失敗しました。再試行してください。"}
      </AlertDescription>
    </Alert>
  );
}

export function RequestFormsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const listKey = ["request-forms", "list", user?.id];
  const detailKey = ["request-forms", "detail", user?.id];
  const refreshList = () =>
    queryClient.invalidateQueries({ queryKey: listKey, exact: true });
  const markDetailStale = (id: string) =>
    queryClient.invalidateQueries({
      queryKey: [...detailKey, id],
      exact: true,
      refetchType: "none",
    });
  async function refreshForms() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: detailKey,
        refetchType: "none",
      }),
      queryClient.invalidateQueries({
        queryKey: ["request-form-master-options", user?.id],
        refetchType: "none",
      }),
    ]);
    await refreshList();
  }
  const forms = useQuery({
    queryKey: listKey,
    queryFn: () => client.listRequestForms(),
  });
  const [selection, setSelection] = useState<string | "new" | null>(null);
  const [duplicate, setDuplicate] = useState<ListedForm | null>(null);
  const [action, setAction] = useState<{
    form: ListedForm;
    operation: Action;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const detail = useQuery({
    queryKey: [...detailKey, selection],
    enabled: selection !== null && selection !== "new",
    queryFn: () => {
      if (selection === null || selection === "new")
        throw new Error("Missing form");
      return client.getRequestForm({ id: selection });
    },
  });
  const duplicateForm = useForm({
    resolver: zodResolver(duplicateSchema),
    defaultValues: { name: "" },
  });

  const save = useMutation({
    mutationFn: ({
      form,
      definition,
    }: {
      form?: FormTarget;
      definition: RequestFormDefinition;
    }) =>
      form
        ? client.editRequestForm({ ...form, definition })
        : client.createRequestForm(definition),
    onSuccess: async (_, { form }) => {
      setSelection(null);
      if (form) await markDetailStale(form.id);
      setNotice("下書きを保存しました。");
      await refreshList();
    },
  });

  const copy = useMutation({
    mutationFn: ({ form, name }: { form: FormTarget; name: string }) =>
      client.duplicateRequestForm({
        id: form.id,
        revision: form.revision,
        name,
      }),
    onSuccess: async () => {
      setNotice("下書きに複製しました。");
      setDuplicate(null);
      await refreshList();
    },
  });

  const changeStatus = useMutation({
    mutationFn: ({
      form: { id, revision },
      operation,
    }: {
      form: FormTarget;
      operation: Action;
    }) => {
      switch (operation) {
        case "publish":
          return client.publishRequestForm({ id, revision });
        case "republish":
          return client.republishRequestForm({ id, revision });
        case "retire":
          return client.retireRequestForm({ id, revision });
        case "delete":
          return client.deleteRequestForm({ id, revision });
      }
    },
    onSuccess: async (_, { operation, form }) => {
      setAction(null);
      if (selection === form.id) setSelection(null);
      if (operation === "delete") {
        queryClient.removeQueries({
          queryKey: [...detailKey, form.id],
          exact: true,
        });
      } else {
        await markDetailStale(form.id);
      }
      setNotice(
        {
          publish: "公開しました。",
          republish: "再公開しました。",
          retire: "廃止しました。",
          delete: "削除しました。",
        }[operation],
      );
      await refreshList();
    },
  });

  const permits = (operation: keyof typeof requestFormPermissions) =>
    Boolean(
      user &&
        policy.can(user.data.permissions, requestFormPermissions[operation]),
    );
  const busy = save.isPending || copy.isPending || changeStatus.isPending;
  const actionTitle =
    action &&
    {
      publish: "公開",
      republish: "再公開",
      retire: "廃止",
      delete: "削除",
    }[action.operation];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          申請フォーム管理
        </h1>
        {!selection && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void refreshForms()}
              disabled={busy || forms.isFetching}
            >
              一覧を更新
            </Button>
            {permits("create") && (
              <Button
                onClick={() => {
                  save.reset();
                  setSelection("new");
                }}
                disabled={busy}
              >
                新規作成
              </Button>
            )}
          </div>
        )}
      </header>
      {notice && <p role="status">{notice}</p>}

      {selection ? (
        <>
          {detail.isFetching && <p role="status">フォームを読み込み中…</p>}
          {detail.isError && <ErrorAlert error={detail.error} />}
          {(selection === "new" ||
            (detail.data && !detail.isFetching && !detail.isError)) && (
            <FormEditor
              key={selection}
              form={detail.data}
              positions={forms.data?.positions ?? []}
              canSave={permits(selection === "new" ? "create" : "edit")}
              canPreview={permits("preview")}
              busy={busy}
              saveError={save.error}
              onClose={() => setSelection(null)}
              onSave={(definition, form) => save.mutate({ form, definition })}
            />
          )}
          {(!detail.data || detail.isFetching || detail.isError) &&
            selection !== "new" && (
              <Button variant="outline" onClick={() => setSelection(null)}>
                一覧へ戻る
              </Button>
            )}
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>フォーム一覧</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {forms.isPending && (
              <p role="status">
                <Spinner /> 読み込み中…
              </p>
            )}
            {forms.isError && <ErrorAlert error={forms.error} />}
            {forms.data?.forms.length === 0 && <p>フォームがありません。</p>}
            {forms.data?.forms.map((form) => (
              <article
                key={form.id}
                className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_auto]"
              >
                <div>
                  <h3 className="break-all font-medium">{form.name}</h3>
                  <p className="text-sm text-muted-foreground">
                    {statuses[form.status]}
                    {form.publishedName &&
                      form.publishedName !== form.name &&
                      ` · 公開名 ${form.publishedName}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {permits("read") && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        save.reset();
                        setSelection(form.id);
                      }}
                    >
                      {permits("edit") ? "開く・編集" : "詳細"}
                    </Button>
                  )}
                  {permits("duplicate") && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        duplicateForm.reset({ name: `${form.name}のコピー` });
                        copy.reset();
                        setDuplicate(form);
                      }}
                    >
                      複製
                    </Button>
                  )}
                  {permits(
                    form.status === "retired" ? "republish" : "publish",
                  ) && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        changeStatus.reset();
                        setAction({
                          form,
                          operation:
                            form.status === "retired" ? "republish" : "publish",
                        });
                      }}
                    >
                      {form.status === "retired"
                        ? "再公開"
                        : form.status === "published"
                          ? "変更を公開"
                          : "公開"}
                    </Button>
                  )}
                  {permits("retire") && form.status === "published" && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        changeStatus.reset();
                        setAction({ form, operation: "retire" });
                      }}
                    >
                      廃止
                    </Button>
                  )}
                  {permits("delete") && form.status === "draft" && (
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={() => {
                        changeStatus.reset();
                        setAction({ form, operation: "delete" });
                      }}
                    >
                      削除
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </CardContent>
        </Card>
      )}

      <AlertDialog
        open={Boolean(duplicate)}
        onOpenChange={(open) => {
          if (!open && !copy.isPending) setDuplicate(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>フォームを複製</AlertDialogTitle>
            <AlertDialogDescription>
              複製したフォームを下書きとして保存します。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form
            className="space-y-3"
            onSubmit={duplicateForm.handleSubmit(({ name }) => {
              if (duplicate && !copy.isPending)
                copy.mutate({ form: duplicate, name });
            })}
          >
            <label className="grid gap-1" htmlFor="duplicate-form-name">
              複製先のフォーム名
              <Input
                id="duplicate-form-name"
                {...duplicateForm.register("name")}
                disabled={busy}
              />
            </label>
            {duplicateForm.formState.errors.name && (
              <p role="alert">{duplicateForm.formState.errors.name.message}</p>
            )}
            {copy.isError && <ErrorAlert error={copy.error} />}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>キャンセル</AlertDialogCancel>
              <Button type="submit" disabled={busy}>
                複製する
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !changeStatus.isPending) setAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>フォームを{actionTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {action?.form.name}を{actionTitle}します。
              {(action?.operation === "publish" ||
                action?.operation === "republish") &&
                "保存済みの下書きを公開します。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {changeStatus.isError && <ErrorAlert error={changeStatus.error} />}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>キャンセル</AlertDialogCancel>
            <AlertDialogAction
              variant={
                action?.operation === "delete" ? "destructive" : "default"
              }
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                if (action && !busy) changeStatus.mutate(action);
              }}
            >
              {actionTitle}する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function FormEditor({
  form: latestForm,
  positions,
  canSave,
  canPreview,
  busy,
  saveError,
  onClose,
  onSave,
}: {
  form?: FormDetail;
  positions: MasterOption[];
  canSave: boolean;
  canPreview: boolean;
  busy: boolean;
  saveError: unknown;
  onClose: () => void;
  onSave: (definition: RequestFormDefinition, form?: FormTarget) => void;
}) {
  const [form] = useState(latestForm);
  const [previewSource, setPreviewSource] = useState<
    "draft" | "published" | null
  >(null);
  const editor = useForm({
    resolver: zodResolver(requestFormDefinition),
    defaultValues: form?.draft ?? emptyDraft,
  });
  const fields = useWatch({ control: editor.control, name: "fields" }) ?? [];
  const audience = useWatch({ control: editor.control, name: "audience" });
  const proxy = useWatch({ control: editor.control, name: "proxy" });
  const { user } = useAuth();
  const audienceOptions = useQuery({
    queryKey: ["request-form-audience-options", user?.id],
    queryFn: () => client.listRequestFormAudienceOptions(),
    enabled: canSave,
  });
  const preview = useMutation({
    mutationFn: async ({
      definition,
      source,
    }: {
      definition: RequestFormDefinition;
      source: "draft" | "published";
    }) => ({
      definition,
      source,
      context: await client.previewRequestForm(definition),
    }),
    onMutate: ({ source }) => setPreviewSource(source),
  });
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {form
                ? `${form.draft.name} · ${statuses[form.status]}`
                : "新しい申請フォーム"}
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="space-y-5"
            onSubmit={editor.handleSubmit((definition) => {
              if (canSave && !busy)
                onSave(
                  definition,
                  form && { id: form.id, revision: form.revision },
                );
            })}
          >
            <fieldset className="space-y-5" disabled={busy || !canSave}>
              <label
                className="grid gap-1 text-sm font-medium"
                htmlFor="request-form-name"
              >
                フォーム名
                <Input id="request-form-name" {...editor.register("name")} />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                説明
                <textarea
                  rows={3}
                  className={controlClass}
                  {...editor.register("description", {
                    setValueAs: (value) => (value === "" ? undefined : value),
                  })}
                />
              </label>
              <FormAudienceFields
                label="公開範囲"
                value={audience}
                options={audienceOptions.data}
                onChange={(value) =>
                  editor.setValue("audience", value, { shouldDirty: true })
                }
              />
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={proxy?.enabled ?? false}
                  onChange={(event) =>
                    editor.setValue(
                      "proxy",
                      { ...proxy, enabled: event.target.checked },
                      { shouldDirty: true },
                    )
                  }
                />
                代理申請を許可する
              </label>
              {proxy?.enabled && (
                <FormAudienceFields
                  label="代理申請の対象範囲"
                  value={proxy.audience}
                  options={audienceOptions.data}
                  onChange={(value) =>
                    editor.setValue(
                      "proxy",
                      { enabled: true, audience: value },
                      { shouldDirty: true },
                    )
                  }
                />
              )}
              {audienceOptions.isError && (
                <p role="status">公開範囲の候補を取得できませんでした。</p>
              )}
              <FieldEditor
                fields={fields}
                positions={positions}
                onChange={(fields) =>
                  editor.setValue("fields", fields, { shouldDirty: true })
                }
              />
            </fieldset>
            {editor.formState.errors.name && (
              <p role="alert">{editor.formState.errors.name.message}</p>
            )}
            {editor.formState.errors.fields && (
              <p role="alert">項目名や設定値を確認してください。</p>
            )}
            <div className="flex flex-wrap gap-2">
              {canSave && (
                <Button type="submit" disabled={busy}>
                  {busy ? "保存中…" : "下書き保存"}
                </Button>
              )}
              {canPreview && (
                <Button
                  variant="outline"
                  disabled={busy || preview.isPending}
                  onClick={editor.handleSubmit((definition) =>
                    preview.mutate({ definition, source: "draft" }),
                  )}
                >
                  下書きをプレビュー
                </Button>
              )}
              {canPreview && form?.published && (
                <Button
                  variant="outline"
                  disabled={busy || preview.isPending}
                  onClick={() => {
                    if (form.published)
                      preview.mutate({
                        definition: form.published,
                        source: "published",
                      });
                  }}
                >
                  公開済み定義をプレビュー
                </Button>
              )}
              <Button variant="outline" disabled={busy} onClick={onClose}>
                一覧へ戻る
              </Button>
            </div>
          </form>
          {saveError != null && <ErrorAlert error={saveError} />}
        </CardContent>
      </Card>
      {previewSource && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">
            {previewSource === "draft" ? "下書き" : "公開済み定義"}のプレビュー
          </h2>
          {preview.isPending && <p role="status">プレビューを表示中…</p>}
          {preview.isError && <ErrorAlert error={preview.error} />}
          {preview.data && (
            <RequestFormPreview key={preview.submittedAt} {...preview.data} />
          )}
        </section>
      )}
    </>
  );
}
