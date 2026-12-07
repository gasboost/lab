import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Can } from "@/components/Guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { client } from "@/lib/auth-rpc";
import type { AppType } from "../../../backend/main";
import { requestPermissions } from "../../../shared/policy";

type Detail = AppType["getRequest"]["result"];

const labels = {
  approve: "承認",
  reject: "否認",
  return: "差し戻し",
  replaceApprover: "承認者変更",
};

const formSchema = z
  .object({
    action: z.enum(["", "approve", "reject", "return", "replaceApprover"]),
    comment: z.string().trim(),
    slot: z.string().optional(),
    to: z.string().optional(),
  })
  .superRefine(({ action, comment, slot, to }, context) => {
    if ((action === "reject" || action === "return") && !comment)
      context.addIssue({
        code: "custom",
        path: ["comment"],
        message: "コメントを入力してください。",
      });
    if (action === "replaceApprover") {
      if (!slot)
        context.addIssue({
          code: "custom",
          path: ["slot"],
          message: "変更元の承認者を選択してください。",
        });
      if (!to)
        context.addIssue({
          code: "custom",
          path: ["to"],
          message: "変更先の社員を選択してください。",
        });
    }
  });

export function RequestApprovalActions({
  detail,
  onFinished,
  onError,
}: {
  detail: Detail;
  onFinished: (id: string | null, notice: string) => void;
  onError: (error: Error) => void;
}) {
  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { action: "", comment: "", slot: "", to: "" },
  });
  const [confirmation, setConfirmation] = useState<Detail | null>(null);
  const action = form.watch("action");
  const options = confirmation?.replacements ?? [];
  const current = options.find(
    ({ stepId, from }) => `${stepId}/${from}` === form.watch("slot"),
  );
  const mutation = useMutation({
    mutationFn: async ({
      data,
      confirmed,
    }: {
      data: z.output<typeof formSchema>;
      confirmed: Detail;
    }) => {
      if (!data.action) return null;
      if (data.action === "replaceApprover") {
        const slot = confirmed.replacements.find(
          ({ stepId, from }) => `${stepId}/${from}` === data.slot,
        );
        if (!slot || !data.to) return null;
        await client.replaceRequestApprover({
          id: confirmed.id,
          revision: confirmed.revision,
          stepId: slot.stepId,
          from: slot.from,
          to: data.to,
          comment: data.comment || undefined,
        });
        return { id: confirmed.id, message: "承認者を変更しました。" };
      }
      if (!confirmed.approvalTarget) return null;
      const input = { ...confirmed.approvalTarget, comment: data.comment };
      if (data.action === "approve") await client.approveRequest(input);
      if (data.action === "reject") await client.rejectRequest(input);
      if (data.action === "return") await client.returnRequest(input);
      return {
        id: null,
        message:
          data.action === "return"
            ? "差し戻しました。"
            : `${labels[data.action]}しました。`,
      };
    },
    onSuccess: (result) => {
      if (result) onFinished(result.id, result.message);
    },
    onError: (error) => onError(error),
  });

  function openConfirmation(action: keyof typeof labels) {
    // A refetch can replace the submitted round or assignment while the form is open.
    setConfirmation(detail);
    form.reset({ action, comment: "", slot: "", to: "" });
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {detail.decisions?.map((decision) => (
          <Can key={decision} requirement={requestPermissions[decision]}>
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => openConfirmation(decision)}
            >
              {labels[decision]}
            </Button>
          </Can>
        ))}
        {detail.replacements.length > 0 && (
          <Can requirement={requestPermissions.replaceApprover}>
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => openConfirmation("replaceApprover")}
            >
              承認者変更
            </Button>
          </Can>
        )}
      </div>
      {confirmation && action && (
        <form
          className="space-y-3 rounded-md border p-4"
          onSubmit={form.handleSubmit((data) =>
            mutation.mutate({ data, confirmed: confirmation }),
          )}
        >
          <p>{labels[action]}を確定しますか？</p>
          {action === "replaceApprover" && (
            <>
              <label className="grid gap-1">
                変更元の承認者
                <select
                  className="rounded-md border bg-background p-2"
                  {...form.register("slot", {
                    onChange: () => form.setValue("to", ""),
                  })}
                >
                  <option value="">選択してください</option>
                  {options.map(({ stepId, from, fromName }) => (
                    <option
                      key={`${stepId}/${from}`}
                      value={`${stepId}/${from}`}
                    >
                      {
                        confirmation.submission?.snapshot.evaluation.steps.find(
                          ({ id }) => id === stepId,
                        )?.name
                      }{" "}
                      · {fromName}
                    </option>
                  ))}
                </select>
              </label>
              {form.formState.errors.slot && (
                <p role="alert">{form.formState.errors.slot.message}</p>
              )}
              <label className="grid gap-1">
                変更先の社員
                <select
                  className="rounded-md border bg-background p-2"
                  {...form.register("to")}
                  disabled={!current}
                >
                  <option value="">選択してください</option>
                  {current?.candidates.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {form.formState.errors.to && (
                <p role="alert">{form.formState.errors.to.message}</p>
              )}
            </>
          )}
          <label className="grid gap-1" htmlFor="request-approval-comment">
            {action === "replaceApprover"
              ? "変更理由（任意）"
              : action === "approve"
                ? "コメント（任意）"
                : "コメント（必須）"}
            <Input
              id="request-approval-comment"
              {...form.register("comment")}
            />
          </label>
          {form.formState.errors.comment && (
            <p role="alert">{form.formState.errors.comment.message}</p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={mutation.isPending}>
              確定
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() => setConfirmation(null)}
            >
              戻る
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
