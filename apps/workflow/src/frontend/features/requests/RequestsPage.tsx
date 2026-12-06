import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Can } from "@/components/Guard";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { client } from "@/lib/auth-rpc";
import type { AppType } from "../../../backend/main";
import { policy, requestPermissions } from "../../../shared/policy";
import type { FormField } from "../../../shared/requestForm";
import type { RequestInputs } from "../../../shared/requestInputs";
import { RequestApprovalActions } from "./RequestApprovalActions";
import { RequestEditor } from "./RequestEditor";

type Detail = AppType["getRequest"]["result"];
type Available = AppType["listAvailableRequestForms"]["result"][number];
const approvalLabels = {
  waiting: "順序待ち",
  pending: "承認待ち",
  approved: "承認完了",
  skipped: "スキップ",
  rejected: "否認",
};
const historyLabels = {
  submit: "提出",
  resubmit: "再提出",
  approve: "承認",
  reject: "否認",
  return: "差し戻し",
  replaceApprover: "承認者変更",
  cancel: "取り消し",
};
const skipLabels = {
  condition: "条件不成立",
  applicant: "申請者本人",
  previouslyApproved: "前段で承認済み",
  orSatisfied: "OR成立",
};
const formChoice = z.object({
  formId: z.string(),
  applicantId: z.string().min(1),
});
const cancellationForm = z.object({ reason: z.string() });

export function RequestsPage() {
  const { user } = useAuth();
  const canList = Boolean(
    user?.data.isEmployee &&
      policy.can(user.data.permissions, requestPermissions.list),
  );
  const canCreate = Boolean(
    user?.data.isEmployee &&
      policy.can(user.data.permissions, requestPermissions.create),
  );
  const canListApprovals = Boolean(
    user?.data.isEmployee &&
      policy.can(user.data.permissions, requestPermissions.approvalList),
  );
  const canRead = Boolean(
    user?.data.isEmployee &&
      (policy.can(user.data.permissions, requestPermissions.read) ||
        policy.can(user.data.permissions, requestPermissions.approvalRead)),
  );
  const queryClient = useQueryClient();
  const [id, setId] = useState<string | null>(null);
  const [selectedForm, setSelectedForm] = useState<Available | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState("");
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const key = ["workflow-requests", user?.id];
  const list = useQuery({
    queryKey: [...key, "list"],
    enabled: canList,
    queryFn: () => client.listRequests(),
  });
  const approvals = useQuery({
    queryKey: [...key, "approval-list"],
    enabled: canListApprovals,
    queryFn: () => client.listPendingApprovals(),
  });
  const available = useQuery({
    queryKey: [...key, "forms"],
    enabled: canCreate,
    queryFn: () => client.listAvailableRequestForms(),
  });
  const detail = useQuery({
    queryKey: [...key, "detail", id],
    enabled: canRead && id !== null,
    queryFn: () => client.getRequest({ id: id ?? "" }),
    refetchOnWindowFocus: false,
  });
  const prepare = useMutation({
    mutationFn: (choice: z.infer<typeof formChoice>) =>
      client.prepareRequest(choice),
  });
  const choose = useForm({
    resolver: zodResolver(formChoice),
    defaultValues: { formId: "", applicantId: "" },
  });

  function finish(requestId: string | null, message: string, failed = false) {
    setEditing(false);
    setNotice(message);
    setConflict("");
    setCleanupFailed(failed);
    setId(canRead ? requestId : null);
    setSelectedForm(null);
    prepare.reset();
    void queryClient.invalidateQueries({ queryKey: key });
  }

  function open(requestId: string) {
    setConflict("");
    setNotice("");
    setId(requestId);
  }

  function refresh(error: Error) {
    setConflict(error.message);
    void queryClient.invalidateQueries({ queryKey: key });
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">申請</h1>
      {notice && <p role="status">{notice}</p>}
      {conflict && (
        <Alert role="alert" variant="destructive">
          {conflict}
        </Alert>
      )}
      {cleanupFailed && (
        <Alert variant="destructive">
          申請の更新は完了しました。一部の添付ファイルを Drive
          から削除できませんでした。
        </Alert>
      )}
      {[list, approvals, available, detail, prepare].map(
        ({ error }) =>
          error && (
            <Alert key={error.message} variant="destructive" role="alert">
              {error.message}
            </Alert>
          ),
      )}
      {(list.isFetching ||
        approvals.isFetching ||
        available.isFetching ||
        detail.isFetching ||
        prepare.isPending) && <p role="status">読み込み中…</p>}
      {prepare.data ? (
        <RequestEditor
          key={prepare.data.target.id}
          {...prepare.data}
          canEdit
          onSaved={finish}
          onClose={() => {
            prepare.reset();
            setSelectedForm(null);
          }}
        />
      ) : detail.data && !detail.isError ? (
        editing && detail.data.definition && detail.data.context ? (
          <RequestEditor
            key={detail.data.revision}
            target={{ id: detail.data.id, revision: detail.data.revision }}
            applicantName={detail.data.applicantName}
            definition={detail.data.definition}
            context={detail.data.context}
            initial={detail.data.input}
            savedFiles={detail.data.attachments}
            canEdit={detail.data.canEdit}
            canSubmit={detail.data.canSubmit}
            onSaved={finish}
            onClose={() => setEditing(false)}
          />
        ) : (
          <RequestDetail
            key={detail.data.revision}
            detail={detail.data}
            onEdit={() => setEditing(true)}
            onClose={() => setId(null)}
            onFinished={finish}
            onError={refresh}
          />
        )
      ) : (
        <>
          {canCreate && (
            <Can requirement={requestPermissions.create}>
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>申請可能なフォーム</h2>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {available.data?.length === 0 && (
                    <p>利用できるフォームはありません。</p>
                  )}
                  {available.data?.map((form) => (
                    <div key={form.id} className="space-y-1">
                      <Button
                        variant="outline"
                        disabled={prepare.isPending}
                        onClick={() => {
                          const own = form.applicants.find(({ self }) => self);
                          if (form.applicants.length === 1 && own) {
                            prepare.mutate({
                              formId: form.id,
                              applicantId: own.id,
                            });
                          } else {
                            setSelectedForm(form);
                            choose.reset({
                              formId: form.id,
                              applicantId:
                                own?.id ?? form.applicants[0]?.id ?? "",
                            });
                          }
                        }}
                      >
                        {form.name}
                      </Button>
                      {form.description && (
                        <p className="text-sm whitespace-pre-line">
                          {form.description}
                        </p>
                      )}
                    </div>
                  ))}
                  {selectedForm && (
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={choose.handleSubmit((data) =>
                        prepare.mutate(data),
                      )}
                    >
                      <label className="grid gap-1">
                        {selectedForm.name}の申請者
                        <select
                          className="rounded-md border bg-background p-2"
                          {...choose.register("applicantId")}
                        >
                          {selectedForm.applicants.map((applicant) => (
                            <option key={applicant.id} value={applicant.id}>
                              {applicant.name}
                              {applicant.self ? "（本人）" : "（代理）"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button type="submit" disabled={prepare.isPending}>
                        入力へ進む
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>
            </Can>
          )}
          {canListApprovals && (
            <Can requirement={requestPermissions.approvalList}>
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>承認待ち一覧</h2>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {approvals.data?.length === 0 && (
                    <p>承認待ちの申請はありません。</p>
                  )}
                  <ul className="divide-y">
                    {approvals.data?.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3"
                      >
                        <div>
                          <p className="font-medium">{item.title}</p>
                          <p className="text-sm">{item.applicantName}</p>
                        </div>
                        {canRead && item.canRead && (
                          <Button
                            variant="outline"
                            onClick={() => open(item.id)}
                            aria-label={`${item.title}の承認対象詳細を開く`}
                          >
                            詳細
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </Can>
          )}
          {canList && (
            <Can requirement={requestPermissions.list}>
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>申請一覧</h2>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {list.data?.length === 0 && <p>申請はありません。</p>}
                  <ul className="divide-y">
                    {list.data?.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3"
                      >
                        <div>
                          <p className="font-medium">{item.title}</p>
                          <p className="text-sm">
                            {item.applicantName} ·{" "}
                            {item.cancelled
                              ? "取り消し済み"
                              : item.status === "draft"
                                ? "下書き"
                                : item.approval === "approved"
                                  ? "承認完了"
                                  : item.approval === "rejected"
                                    ? "否認"
                                    : "提出済み"}
                          </p>
                        </div>
                        {canRead && item.canRead && (
                          <Button
                            variant="outline"
                            onClick={() => open(item.id)}
                            aria-label={`${item.title}の詳細を開く`}
                          >
                            詳細
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </Can>
          )}
        </>
      )}
    </div>
  );
}

function RequestDetail({
  detail,
  onEdit,
  onClose,
  onFinished,
  onError,
}: {
  detail: Detail;
  onEdit: () => void;
  onClose: () => void;
  onFinished: (id: string | null, notice: string, failed?: boolean) => void;
  onError: (error: Error) => void;
}) {
  const [confirm, setConfirm] = useState<"cancel" | "delete" | null>(null);
  const form = useForm({
    resolver: zodResolver(cancellationForm),
    defaultValues: { reason: "" },
  });
  const target = { id: detail.id, revision: detail.revision };
  const action = useMutation({
    mutationFn: async ({
      operation,
      reason,
    }: {
      operation: "cancel" | "delete";
      reason: string;
    }) => {
      if (operation === "cancel") {
        await client.cancelRequest({
          ...target,
          reason: reason.trim() || undefined,
        });
        return {
          id: detail.id,
          notice: "申請を取り消しました。",
          failed: false,
        };
      }
      const result = await client.deleteRequestDraft(target);
      return {
        id: null,
        notice: "下書きを削除しました。",
        failed: result.cleanupFailed,
      };
    },
    onSuccess: ({ id, notice, failed }) => onFinished(id, notice, failed),
    onError,
  });
  const download = useMutation({
    mutationFn: (fileId: string) =>
      client.downloadRequestFile({ id: detail.id, fileId }),
    onSuccess: ({ name, content }) => {
      const bytes = Uint8Array.from(atob(content), (character) =>
        character.charCodeAt(0),
      );
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/octet-stream" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });

  function renderFields(fields: FormField[], input: RequestInputs) {
    return fields.map((field) => {
      if (field.type === "repeat")
        return (
          <div key={field.id} className="space-y-2">
            <dt className="font-medium">{field.label}</dt>
            <dd>
              {(input.rows[field.id] ?? []).map((row, index) => (
                <dl className="my-2 rounded-md border p-3" key={row.id}>
                  <div className="mb-2 text-sm">明細 {index + 1}</div>
                  {renderFields(field.children, {
                    values: row.values,
                    rows: {},
                  })}
                </dl>
              ))}
            </dd>
          </div>
        );
      const value = input.values[field.id];
      return (
        <div key={field.id}>
          <dt className="font-medium">{field.label}</dt>
          <dd className="whitespace-pre-wrap break-all">
            {Array.isArray(value)
              ? value
                  .map(
                    (id) =>
                      detail.attachments.find((file) => file.id === id)?.name,
                  )
                  .join("、") || "—"
              : value === undefined || value === ""
                ? "—"
                : typeof value === "boolean"
                  ? value
                    ? "はい"
                    : "いいえ"
                  : (detail.submission?.snapshot.referenceNames[field.id]?.[
                      String(value)
                    ] ??
                    detail.context?.options[field.id]?.find(
                      ({ id }) => id === value,
                    )?.name ??
                    value)}
          </dd>
        </div>
      );
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{detail.title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="space-y-3">
          <div>
            <dt className="font-medium">申請者</dt>
            <dd>{detail.applicantName}</dd>
          </div>
          <div>
            <dt className="font-medium">状態</dt>
            <dd>
              {detail.cancellation
                ? "取り消し済み"
                : detail.status === "draft"
                  ? "下書き"
                  : detail.approval === "approved"
                    ? "承認完了"
                    : detail.approval === "rejected"
                      ? "否認"
                      : "提出済み"}
            </dd>
          </div>
          {detail.submission && (
            <div>
              <dt className="font-medium">提出日時</dt>
              <dd>
                {new Date(detail.submission.submittedAt).toLocaleString(
                  "ja-JP",
                )}
              </dd>
            </div>
          )}
          {detail.cancellation && (
            <div>
              <dt className="font-medium">取り消し日時・理由</dt>
              <dd>
                {new Date(detail.cancellation.at).toLocaleString("ja-JP")}{" "}
                {detail.cancellation.reason}
              </dd>
            </div>
          )}
          {detail.definition &&
            renderFields(detail.definition.fields, detail.input)}
        </dl>
        {detail.attachments.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-medium">添付ファイル</h3>
            {detail.attachments.map(({ id, name }) => (
              <Button
                variant="outline"
                key={id}
                disabled={download.isPending}
                onClick={() => download.mutate(id)}
              >
                {name}をダウンロード
              </Button>
            ))}
          </section>
        )}
        {detail.submission && detail.submission.steps.length > 0 && (
          <section>
            <h3 className="font-medium">承認状況</h3>
            <ol className="mt-2 list-decimal pl-6">
              {detail.submission.steps.map((step) => {
                const evaluation =
                  detail.submission?.snapshot.evaluation.steps.find(
                    ({ id }) => id === step.id,
                  );
                return (
                  <li key={step.id}>
                    {evaluation?.name} · {approvalLabels[step.status]}
                    {step.reason && `（${skipLabels[step.reason]}）`}
                    {step.approvers.length > 0 && (
                      <ul className="ml-4 list-disc">
                        {step.approvers.map(({ id, name, status, reason }) => (
                          <li key={id}>
                            {name ??
                              evaluation?.approvers.find(
                                (person) => person.id === id,
                              )?.name ??
                              id}{" "}
                            · {approvalLabels[status]}
                            {reason && `（${skipLabels[reason]}）`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        {detail.history?.length > 0 && (
          <section>
            <h3 className="font-medium">操作履歴</h3>
            <ol className="mt-2 space-y-2">
              {detail.history.map(
                ({ id, action, actorName, at, replacement, comment }) => (
                  <li key={id}>
                    <div>
                      {historyLabels[action]} · {actorName} ·{" "}
                      <time dateTime={at}>
                        {new Date(at).toLocaleString("ja-JP")}
                      </time>
                    </div>
                    {replacement && (
                      <p>
                        {replacement.fromName} → {replacement.toName}
                      </p>
                    )}
                    {comment && (
                      <p className="whitespace-pre-wrap break-words">
                        {comment}
                      </p>
                    )}
                  </li>
                ),
              )}
            </ol>
          </section>
        )}
        <RequestApprovalActions
          detail={detail}
          onFinished={onFinished}
          onError={onError}
        />
        {download.error && (
          <Alert role="alert" variant="destructive">
            {download.error.message}
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          {detail.canEdit && (
            <Can requirement={requestPermissions.edit}>
              <Button onClick={onEdit}>下書きを編集</Button>
            </Can>
          )}
          {!detail.canEdit && detail.canSubmit && (
            <Can requirement={requestPermissions.submit}>
              <Button onClick={onEdit}>提出へ進む</Button>
            </Can>
          )}
          {detail.canDelete && (
            <Can requirement={requestPermissions.delete}>
              <Button variant="outline" onClick={() => setConfirm("delete")}>
                下書きを削除
              </Button>
            </Can>
          )}
          {detail.canCancel && (
            <Can requirement={requestPermissions.cancel}>
              <Button variant="outline" onClick={() => setConfirm("cancel")}>
                申請を取り消す
              </Button>
            </Can>
          )}
          <Button variant="ghost" onClick={onClose}>
            閉じる
          </Button>
        </div>
        {confirm && (
          <form
            className="space-y-3 rounded-md border p-4"
            onSubmit={form.handleSubmit(({ reason }) => {
              action.mutate({ operation: confirm, reason });
              setConfirm(null);
            })}
          >
            <p>
              {confirm === "delete"
                ? "この下書きを削除しますか？"
                : "提出済みの申請を取り消しますか？"}
            </p>
            {confirm === "cancel" && (
              <label
                className="grid gap-1"
                htmlFor="request-cancellation-reason"
              >
                取り消し理由（任意）
                <Input
                  id="request-cancellation-reason"
                  {...form.register("reason")}
                />
              </label>
            )}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="destructive"
                disabled={action.isPending}
              >
                確定
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfirm(null)}
              >
                戻る
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
