import { AppsScriptRpcError } from "@gasboost/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, Workflow } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Can } from "@/components/Guard";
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
import { useAuth } from "@/contexts/AuthContext";
import { client } from "@/lib/auth-rpc";
import type { AppType } from "../../../backend/main";
import {
  approverLabels,
  routeOperatorLabel,
} from "../../../shared/approvalRoute";
import { approvalRoutePermissions, policy } from "../../../shared/policy";
import { referenceTypes } from "../../../shared/requestForm";
import { controlClass } from "../request-forms/FieldEditor";
import { RequestFormPreview } from "../request-forms/RequestFormPreview";
import {
  ApprovalRouteEditor,
  masterLabels,
  RouteWarnings,
} from "./ApprovalRouteEditor";

type ListedForm = AppType["listApprovalRoutes"]["result"][number];
type Target = { formId: string; revision: string };
type Version = "draft" | "published";
type Operation = "publish" | "republish" | "retire" | "delete";
type View = {
  kind: "detail" | "duplicate" | "preview" | "simulate";
  target: Target;
  name: string;
  hasPublished: boolean;
};

const statusLabels = {
  draft: "未公開",
  published: "公開中",
  retired: "廃止済み",
};
const operationLabels = {
  publish: "公開",
  republish: "再公開",
  retire: "廃止",
  delete: "削除",
};
const versionLabels = { draft: "下書き", published: "公開定義" };
const duplicateSchema = z.object({
  targetFormId: z.uuid("複製先フォームを選択してください。"),
});

export function RouteError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription className="whitespace-pre-line">
        {error instanceof AppsScriptRpcError
          ? error.message
          : "操作に失敗しました。再試行してください。"}
      </AlertDescription>
    </Alert>
  );
}

export function ApprovalRoutesPage() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const key = ["approval-routes", user?.id];
  const permits = (operation: keyof typeof approvalRoutePermissions) =>
    Boolean(
      user &&
        policy.can(user.data.permissions, approvalRoutePermissions[operation]),
    );
  const [view, setView] = useState<View | null>(null);
  const [confirmation, setConfirmation] = useState<{
    target: Target;
    name: string;
    operation: Operation;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const list = useQuery({
    queryKey: [...key, "list"],
    queryFn: () => client.listApprovalRoutes(),
  });
  const detail = useQuery({
    queryKey: [...key, "detail", view?.target.formId, view?.target.revision],
    enabled: view?.kind === "detail",
    queryFn: () => {
      if (!view) throw new Error("Missing approval route");
      return client.getApprovalRoute({ formId: view.target.formId });
    },
  });
  const change = useMutation({
    mutationFn: ({
      target,
      operation,
    }: {
      target: Target;
      operation: Operation;
    }) => {
      switch (operation) {
        case "publish":
          return client.publishApprovalRoute(target);
        case "republish":
          return client.republishApprovalRoute(target);
        case "retire":
          return client.retireApprovalRoute(target);
        case "delete":
          return client.deleteApprovalRoute(target);
      }
    },
    onSuccess: async (_, { operation }) => {
      setConfirmation(null);
      setNotice(`${operationLabels[operation]}しました。`);
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const create = useMutation({
    mutationFn: (formId: string) => client.createApprovalRoute({ formId }),
    onSuccess: async () => {
      setNotice("承認経路を作成しました。");
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const save = useMutation({
    mutationFn: (input: Parameters<typeof client.editApprovalRoute>[0]) =>
      client.editApprovalRoute(input),
    onSuccess: async () => {
      setView(null);
      setNotice("下書きを保存しました。");
      await cache.invalidateQueries({ queryKey: key });
    },
  });

  function open(kind: View["kind"], form: ListedForm) {
    if (!form.route) return;
    save.reset();
    setNotice("");
    setView({
      kind,
      name: form.name,
      hasPublished: form.route.status !== "draft",
      target: { formId: form.formId, revision: form.route.revision },
    });
  }

  const forms = list.data ?? [];
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">承認経路管理</h1>
        {view ? (
          <Button
            variant="outline"
            onClick={() => setView(null)}
            disabled={save.isPending}
          >
            一覧へ戻る
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => void cache.invalidateQueries({ queryKey: key })}
            disabled={list.isFetching}
          >
            一覧を更新
          </Button>
        )}
      </header>
      {notice && <p role="status">{notice}</p>}
      <RouteError
        error={create.error ?? (confirmation ? null : change.error)}
      />
      {!view && (
        <Card>
          <CardHeader>
            <CardTitle>フォーム別の承認経路</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {list.isPending && <p role="status">承認経路を読み込み中…</p>}
            <RouteError error={list.error} />
            {list.isSuccess && forms.length === 0 && (
              <p>申請フォームがありません。</p>
            )}
            {forms.map((form) => (
              <div
                key={form.formId}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div className="flex items-start gap-3">
                  <Workflow
                    className="mt-0.5 size-5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="font-semibold">{form.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      フォーム {statusLabels[form.formStatus]} ／ 経路{" "}
                      {form.route ? statusLabels[form.route.status] : "未作成"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {form.route ? (
                    <>
                      {permits("read") && (
                        <Can requirement={approvalRoutePermissions.read}>
                          <Button
                            variant="outline"
                            onClick={() => open("detail", form)}
                          >
                            詳細
                          </Button>
                        </Can>
                      )}
                      {permits("duplicate") && (
                        <Button
                          variant="outline"
                          onClick={() => open("duplicate", form)}
                        >
                          複製
                        </Button>
                      )}
                      {permits("preview") && (
                        <Button
                          variant="outline"
                          onClick={() => open("preview", form)}
                        >
                          プレビュー
                        </Button>
                      )}
                      {permits("simulate") && (
                        <Button
                          variant="outline"
                          onClick={() => open("simulate", form)}
                        >
                          シミュレーション
                        </Button>
                      )}
                      {(["publish", "republish", "retire", "delete"] as const)
                        .filter((operation) => {
                          const status = form.route?.status;
                          return (
                            permits(operation) &&
                            ((operation === "publish" &&
                              status !== "retired") ||
                              (operation === "republish" &&
                                status === "retired") ||
                              (operation === "retire" &&
                                status === "published") ||
                              (operation === "delete" && status === "draft"))
                          );
                        })
                        .map((operation) => (
                          <Button
                            key={operation}
                            variant={
                              operation === "publish" ||
                              operation === "republish"
                                ? "default"
                                : "outline"
                            }
                            onClick={() => {
                              if (!form.route) return;
                              change.reset();
                              setConfirmation({
                                target: {
                                  formId: form.formId,
                                  revision: form.route.revision,
                                },
                                name: form.name,
                                operation,
                              });
                            }}
                          >
                            {operationLabels[operation]}
                          </Button>
                        ))}
                    </>
                  ) : (
                    permits("create") && (
                      <Button
                        disabled={create.isPending}
                        onClick={() => create.mutate(form.formId)}
                      >
                        経路を作成
                      </Button>
                    )
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {view?.kind === "detail" && (
        <section className="space-y-4">
          {detail.isPending && <p role="status">経路の詳細を読み込み中…</p>}
          <RouteError error={detail.error ?? save.error} />
          {detail.data && (
            <ApprovalRouteEditor
              key={`${detail.data.formId}:${detail.data.revision}`}
              detail={detail.data}
              editable={permits("edit")}
              busy={save.isPending}
              onSave={(definition) =>
                detail.data &&
                save.mutate({
                  formId: detail.data.formId,
                  revision: detail.data.revision,
                  definition,
                })
              }
            />
          )}
        </section>
      )}
      {view?.kind === "duplicate" && (
        <DuplicateRoute
          key={view.target.formId}
          view={view}
          forms={forms.filter(({ route }) => !route)}
          onCopied={async () => {
            setView(null);
            setNotice("別フォームの下書きに複製しました。");
            await cache.invalidateQueries({ queryKey: key });
          }}
        />
      )}
      {(view?.kind === "preview" || view?.kind === "simulate") && (
        <InspectRoute key={`${view.kind}:${view.target.formId}`} view={view} />
      )}
      <AlertDialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open && !change.isPending) setConfirmation(null);
        }}
      >
        {confirmation && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                承認経路を{operationLabels[confirmation.operation]}しますか
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmation.name}
                {confirmation.operation === "publish" ||
                confirmation.operation === "republish"
                  ? "の保存済み下書きを公開します。"
                  : ""}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <RouteError error={change.error} />
            <AlertDialogFooter>
              <AlertDialogCancel disabled={change.isPending}>
                キャンセル
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={change.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  change.mutate(confirmation);
                }}
              >
                {operationLabels[confirmation.operation]}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

function DuplicateRoute({
  view,
  forms,
  onCopied,
}: {
  view: View;
  forms: ListedForm[];
  onCopied: () => Promise<void>;
}) {
  const form = useForm({
    resolver: zodResolver(duplicateSchema),
    defaultValues: { targetFormId: "" },
  });
  const copy = useMutation({
    mutationFn: ({ targetFormId }: z.infer<typeof duplicateSchema>) =>
      client.duplicateApprovalRoute({ ...view.target, targetFormId }),
    onSuccess: onCopied,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{view.name}の経路を複製</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((data) => copy.mutate(data))}
        >
          <label className="block max-w-md">
            複製先フォーム
            <select className={controlClass} {...form.register("targetFormId")}>
              <option value="">選択してください</option>
              {forms.map(({ formId, name }) => (
                <option key={formId} value={formId}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {form.formState.errors.targetFormId && (
            <p role="alert">{form.formState.errors.targetFormId.message}</p>
          )}
          {!forms.length && <p>経路が未作成のフォームがありません。</p>}
          <RouteError error={copy.error} />
          <Button type="submit" disabled={!forms.length || copy.isPending}>
            下書きに複製
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function InspectRoute({ view }: { view: View }) {
  const [version, setVersion] = useState<Version>("draft");
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">
          {view.name}・
          {view.kind === "preview" ? "プレビュー" : "シミュレーション"}
        </h2>
        {view.hasPublished && (
          <label className="flex items-center gap-2">
            対象定義
            <select
              className={controlClass}
              value={version}
              onChange={(event) =>
                setVersion(
                  event.target.value === "published" ? "published" : "draft",
                )
              }
            >
              {Object.entries(versionLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {view.kind === "preview" ? (
        <RoutePreview key={version} target={view.target} version={version} />
      ) : (
        <Simulation key={version} target={view.target} version={version} />
      )}
    </section>
  );
}

function RoutePreview({
  target,
  version,
}: {
  target: Target;
  version: Version;
}) {
  const { user } = useAuth();
  const preview = useQuery({
    queryKey: [
      "approval-routes",
      user?.id,
      "preview",
      target.formId,
      target.revision,
      version,
    ],
    queryFn: () => client.previewApprovalRoute({ ...target, version }),
  });
  if (!preview.data)
    return preview.isError ? (
      <RouteError error={preview.error} />
    ) : (
      <p role="status">読み込み中…</p>
    );
  const { definition, options, form, warnings } = preview.data;
  return (
    <div className="space-y-4">
      {definition.description && (
        <p className="whitespace-pre-wrap">{definition.description}</p>
      )}
      <RouteWarnings warnings={warnings} />
      {definition.steps.length === 0 && (
        <p>ステップなし。自動承認となります。</p>
      )}
      <ol aria-label="承認経路">
        {definition.steps.map((step, index) => (
          <li key={step.id}>
            {index > 0 && (
              <ArrowDown
                className="mx-auto my-1 size-6 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <Card>
              <CardHeader>
                <CardTitle>{step.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {step.description && (
                  <p className="whitespace-pre-wrap">{step.description}</p>
                )}
                <p>{step.approval === "and" ? "全員承認" : "誰か1人が承認"}</p>
                <ul className="list-disc pl-5">
                  {step.approvers.map((approver) => (
                    <li key={approver.key}>
                      {approverLabels[approver.kind]}{" "}
                      {"id" in approver &&
                        (options[approver.kind].find(
                          ({ id }) => id === approver.id,
                        )?.name ??
                          approver.id)}
                      {approver.kind === "organizationPosition" &&
                        [
                          options.organization.find(
                            ({ id }) => id === approver.organizationId,
                          )?.name ?? approver.organizationId,
                          options.position.find(
                            ({ id }) => id === approver.positionId,
                          )?.name ?? approver.positionId,
                        ].join(" ／ ")}
                    </li>
                  ))}
                </ul>
                <p>
                  {step.conditions.length
                    ? step.conditionJoin === "and"
                      ? "すべての条件を満たす場合"
                      : "いずれかの条件を満たす場合"
                    : "常に実行"}
                </p>
                {step.conditions.length > 0 && (
                  <ul className="list-disc pl-5">
                    {step.conditions.map(({ key, source, operator, value }) => {
                      const master = referenceTypes.find(
                        (type) => type === source.type,
                      );
                      const comparison =
                        master && typeof value === "string"
                          ? (options[master].find(({ id }) => id === value)
                              ?.name ?? value)
                          : value;
                      return (
                        <li key={key}>
                          {source.kind === "field"
                            ? (form.fields.find(({ id }) => id === source.id)
                                ?.label ?? source.id)
                            : `申請者の${masterLabels[source.type]}`}{" "}
                          {routeOperatorLabel(source.type, operator)}{" "}
                          {comparison === undefined ? "" : String(comparison)}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Simulation({ target, version }: { target: Target; version: Version }) {
  const { user } = useAuth();
  const [applicantId, setApplicantId] = useState("");
  const input = { ...target, version };
  const applicants = useQuery({
    queryKey: [
      "approval-routes",
      user?.id,
      "applicants",
      target.formId,
      target.revision,
      version,
    ],
    queryFn: () => client.simulateApprovalRoute(input),
  });
  const setup = useQuery({
    queryKey: [
      "approval-routes",
      user?.id,
      "simulation",
      target.formId,
      target.revision,
      version,
      applicantId,
    ],
    queryFn: () => client.simulateApprovalRoute({ ...input, applicantId }),
    enabled: Boolean(applicantId),
  });
  const run = useMutation({
    mutationFn: (input: Parameters<typeof client.simulateApprovalRoute>[0]) =>
      client.simulateApprovalRoute(input),
  });
  const evaluation = run.data?.evaluation;
  return (
    <div className="space-y-4">
      <label className="block max-w-md">
        申請者
        <select
          className={controlClass}
          value={applicantId}
          disabled={applicants.isPending || run.isPending}
          onChange={(event) => {
            run.reset();
            setApplicantId(event.target.value);
          }}
        >
          <option value="">選択してください</option>
          {applicants.data?.applicants.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {applicants.isSuccess && !applicants.data.applicants.length && (
        <p>有効な社員がいません。</p>
      )}
      {applicantId && setup.isPending && (
        <p role="status">フォームを読み込み中…</p>
      )}
      <RouteError error={applicants.error ?? setup.error ?? run.error} />
      <RouteWarnings warnings={applicants.data?.warnings ?? []} />
      {setup.data?.context && (
        <RequestFormPreview
          key={`${applicantId}:${setup.data.formRevision}`}
          definition={setup.data.form}
          context={setup.data.context}
          simulating={run.isPending}
          onSimulate={(inputs) =>
            run.mutate({
              ...input,
              applicantId,
              formRevision: setup.data.formRevision,
              inputs,
            })
          }
        />
      )}
      {evaluation && (
        <Card>
          <CardHeader>
            <CardTitle>シミュレーション結果</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3" aria-live="polite">
            <p role="status">
              {
                {
                  ready: "実行対象ステップの承認者を解決しました。",
                  blocked: "承認者を解決できないステップがあります。",
                  automatic: "実行対象ステップなし。自動承認となります。",
                }[evaluation.status]
              }
            </p>
            {evaluation.calculations.length > 0 && (
              <dl>
                {evaluation.calculations.map(({ id, label, value }) => (
                  <div className="flex gap-2 text-sm" key={id}>
                    <dt>{label}</dt>
                    <dd>{value ?? "未計算"}</dd>
                  </div>
                ))}
              </dl>
            )}
            <ol className="divide-y">
              {evaluation.steps.map((step) => (
                <li key={step.id} className="space-y-1 py-3">
                  <h3 className="font-semibold">
                    {step.name} ／{" "}
                    {
                      {
                        ready: "通過",
                        skipped: "スキップ",
                        unresolved: "解決エラー",
                      }[step.status]
                    }
                  </h3>
                  {step.conditions.map(({ key, matched, value }, index) => (
                    <p className="text-sm" key={key}>
                      条件 {index + 1}：{matched ? "成立" : "不成立"}（
                      {value === null ? "未入力" : String(value)}）
                    </p>
                  ))}
                  {step.error && (
                    <p className="text-sm text-destructive">{step.error}</p>
                  )}
                  {step.approvers.length > 0 && (
                    <p className="text-sm">
                      {step.approval === "and" ? "全員承認" : "誰か1人が承認"}：
                      {step.approvers
                        .map(
                          ({ name, isApplicant }) =>
                            name + (isApplicant ? "（本人・自動承認）" : ""),
                        )
                        .join("、")}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
