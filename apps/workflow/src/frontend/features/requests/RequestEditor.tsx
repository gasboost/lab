import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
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
import { Input } from "@/components/ui/input";
import { client } from "@/lib/auth-rpc";
import type { AppType } from "../../../backend/main";
import type {
  FormField,
  RequestFormDefinition,
} from "../../../shared/requestForm";
import { evaluated, type Values } from "../../../shared/requestFormValues";
import {
  type Attachment,
  attachmentIds,
  prepareInputs,
  type RequestInputs,
  requestInputs,
  requestPayloadCellCodePoints,
  requestPayloadCellCount,
} from "../../../shared/requestInputs";
import { initialValues } from "../../../shared/requestValidation";
import { PreviewInput } from "../request-forms/RequestFormPreview";

type Target = AppType["saveRequestDraft"]["input"]["target"];
type Context = AppType["prepareRequest"]["result"]["context"];

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const rowsPerPage = 20;
const minimumRowSize =
  JSON.stringify({ id: "00000000-0000-0000-0000-000000000000", values: {} })
    .length + 1;
const maxMaterializedRows = Math.floor(
  (requestPayloadCellCodePoints * requestPayloadCellCount) / minimumRowSize,
);

function initialRowCount(fields: FormField[]) {
  return fields.reduce(
    (count, field) =>
      count + (field.type === "repeat" ? Number(field.initial ?? 0) : 0),
    0,
  );
}

function defaults(fields: FormField[], context: Context): RequestInputs {
  const scalar = (fields: FormField[]) =>
    Object.fromEntries(
      Object.entries(initialValues(fields, context)).filter(
        (entry): entry is [string, string | number | boolean] =>
          !Array.isArray(entry[1]),
      ),
    );
  const withinBudget = initialRowCount(fields) <= maxMaterializedRows;
  return {
    values: scalar(fields),
    rows: Object.fromEntries(
      fields.flatMap((field) =>
        field.type === "repeat"
          ? [
              [
                field.id,
                Array.from(
                  { length: withinBudget ? Number(field.initial ?? 0) : 0 },
                  () => ({
                    id: crypto.randomUUID(),
                    values: scalar(field.children),
                  }),
                ),
              ],
            ]
          : [],
      ),
    ),
  };
}

export function RequestEditor({
  target,
  definition,
  context,
  applicantName,
  initial,
  savedFiles = [],
  canEdit,
  canSubmit,
  onSaved,
  onClose,
}: {
  target: Target;
  definition: RequestFormDefinition;
  context: Context;
  applicantName: string;
  initial?: RequestInputs;
  savedFiles?: Attachment[];
  canEdit: boolean;
  canSubmit: boolean;
  onSaved: (id: string, message: string, cleanupFailed: boolean) => void;
  onClose: () => void;
}) {
  const [confirm, setConfirm] = useState<RequestInputs | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [validated, setValidated] = useState(false);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [files, setFiles] = useState(
    () => new Map(savedFiles.map((file) => [file.id, file])),
  );
  const [startingValues] = useState(
    () => initial ?? defaults(definition.fields, context),
  );
  const form = useForm({
    resolver: zodResolver(requestInputs),
    defaultValues: startingValues,
  });
  const values = useWatch({ control: form.control, name: "values" }) ?? {};
  const rows = useWatch({ control: form.control, name: "rows" }) ?? {};
  const analysis = prepareInputs(
    definition.fields,
    { values, rows },
    files,
    context,
    "submit",
  );
  const mutation = useMutation({
    mutationFn: ({
      input,
      submit,
    }: {
      input: RequestInputs;
      submit: boolean;
    }) =>
      submit
        ? client.submitRequest({ target, input })
        : client.saveRequestDraft({ target, input }),
    onSuccess: (result, { submit }) =>
      onSaved(
        result.id,
        submit ? "申請を提出しました。" : "下書きを保存しました。",
        result.cleanupFailed,
      ),
  });
  const upload = useMutation({
    mutationFn: async ({
      selected,
      set,
    }: {
      selected: File[];
      set: (id: string) => void;
    }) => {
      for (const file of selected) {
        const uploaded = await client.uploadRequestFile({
          target,
          file: {
            name: file.name,
            type: file.type,
            content: await readFile(file),
          },
        });
        setFiles((previous) => new Map(previous).set(uploaded.id, uploaded));
        set(uploaded.id);
      }
    },
  });
  const discard = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const fileId of ids.filter(
        (id) => !savedFiles.some((file) => file.id === id),
      )) {
        await client.discardRequestFile({ target, fileId });
        setFiles((previous) => {
          const next = new Map(previous);
          next.delete(fileId);
          return next;
        });
      }
    },
  });
  const busy = mutation.isPending || upload.isPending || discard.isPending;
  const totalRows = Object.values(rows).reduce(
    (count, entries) => count + entries.length,
    0,
  );

  function renderField(
    field: FormField,
    key: string,
    resolved: Values,
    get: () => RequestInputs["values"],
    set: (values: RequestInputs["values"]) => void,
  ) {
    const update = (
      value: string | number | boolean | string[] | undefined,
    ) => {
      const next = { ...get() };
      if (value === undefined) delete next[field.id];
      else next[field.id] = value;
      set(next);
    };
    const raw = get()[field.id];
    const display =
      typeof raw === "number" ||
      typeof raw === "string" ||
      typeof raw === "boolean"
        ? { ...resolved, [field.id]: raw }
        : resolved;
    return (
      <PreviewInput
        key={key}
        id={key}
        field={field}
        values={display}
        context={context}
        validated={validated || touched.has(key)}
        onBlur={() => setTouched((previous) => new Set(previous).add(key))}
        onChange={(value) => {
          if (!Array.isArray(value)) update(value);
        }}
        renderFiles={(id) => {
          const selected = get()[field.id];
          const fileIds = Array.isArray(selected) ? selected : [];
          return (
            <div className="space-y-2">
              <Input
                id={id}
                type="file"
                accept={field.formats?.join(",")}
                multiple={field.maxCount !== 1}
                onChange={(event) => {
                  const selected = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  if (selected.length)
                    upload.mutate({
                      selected,
                      set: (fileId) => {
                        const current = get()[field.id];
                        update([
                          ...(Array.isArray(current) ? current : []),
                          fileId,
                        ]);
                      },
                    });
                }}
              />
              {fileIds.map((fileId) => (
                <div key={fileId} className="flex items-center gap-2">
                  <span className="break-all">{files.get(fileId)?.name}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      update(fileIds.filter((id) => id !== fileId));
                      discard.mutate([fileId]);
                    }}
                  >
                    添付を外す
                  </Button>
                </div>
              ))}
            </div>
          );
        }}
      />
    );
  }

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">{definition.name}</h2>
      {definition.description && (
        <p className="whitespace-pre-line">{definition.description}</p>
      )}
      <p>申請者 {applicantName}</p>
      {!initial && initialRowCount(definition.fields) > maxMaterializedRows && (
        <Alert role="status">
          設定された初期明細数は申請の保存容量を超えています。必要な明細を追加してください。
        </Alert>
      )}
      <form
        noValidate
        className="space-y-5"
        onSubmit={form.handleSubmit((input) => {
          setValidated(true);
          if (canSubmit && !analysis.errors.length) setConfirm(input);
        })}
      >
        <fieldset className="space-y-5" disabled={busy || !canEdit}>
          {definition.fields.map((field) => {
            if (field.type !== "repeat")
              return renderField(
                field,
                field.id,
                analysis.resolved,
                () => form.getValues("values"),
                (next) => form.setValue("values", next),
              );
            const entries = rows[field.id] ?? [];
            const lastPage = Math.max(
              0,
              Math.ceil(entries.length / rowsPerPage) - 1,
            );
            const page = Math.min(pages[field.id] ?? 0, lastPage);
            const offset = page * rowsPerPage;
            const setPage = (next: number) =>
              setPages((current) => ({ ...current, [field.id]: next }));
            const setRows = (next: typeof entries) =>
              form.setValue("rows", {
                ...form.getValues("rows"),
                [field.id]: next,
              });
            return (
              <fieldset
                key={field.id}
                className="space-y-3 rounded-lg border p-4"
              >
                <legend className="px-1 font-medium">
                  {field.label}
                  {field.required && "（必須）"}
                </legend>
                {field.description && (
                  <p className="text-sm">{field.description}</p>
                )}
                {entries
                  .slice(offset, offset + rowsPerPage)
                  .map((row, index) => {
                    const detail =
                      analysis.details[field.id]?.edited[offset + index] ?? {};
                    const resolved = evaluated(field.children, detail);
                    return (
                      <fieldset
                        key={row.id}
                        className="space-y-3 rounded-lg border p-3"
                      >
                        <legend className="px-1 text-sm">
                          明細 {offset + index + 1}
                        </legend>
                        {field.children.map((child) =>
                          renderField(
                            child,
                            `${row.id}-${child.id}`,
                            resolved,
                            () =>
                              form
                                .getValues("rows")
                                [field.id]?.find(({ id }) => id === row.id)
                                ?.values ?? {},
                            (next) =>
                              setRows(
                                (form.getValues("rows")[field.id] ?? []).map(
                                  (entry) =>
                                    entry.id === row.id
                                      ? { ...entry, values: next }
                                      : entry,
                                ),
                              ),
                          ),
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setRows(entries.filter(({ id }) => id !== row.id));
                            discard.mutate(
                              attachmentIds({ values: row.values, rows: {} }),
                            );
                          }}
                        >
                          明細を削除
                        </Button>
                      </fieldset>
                    );
                  })}
                {lastPage > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={page === 0}
                      onClick={() => setPage(page - 1)}
                    >
                      前のページ
                    </Button>
                    <span>
                      全{entries.length}件 · {page + 1} / {lastPage + 1}ページ
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={page >= lastPage}
                      onClick={() => setPage(page + 1)}
                    >
                      次のページ
                    </Button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={totalRows >= maxMaterializedRows}
                  onClick={() => {
                    setRows([
                      ...entries,
                      {
                        id: crypto.randomUUID(),
                        values: defaults(field.children, context).values,
                      },
                    ]);
                    setPage(Math.floor(entries.length / rowsPerPage));
                  }}
                >
                  明細を追加
                </Button>
              </fieldset>
            );
          })}
        </fieldset>
        {validated && analysis.errors.length > 0 && (
          <Alert variant="destructive" role="alert">
            <ul className="list-disc pl-4">
              {[...new Set(analysis.errors)].map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </Alert>
        )}
        {Object.entries({
          upload: upload.error,
          discard: discard.error,
          save: mutation.error,
        }).map(
          ([action, error]) =>
            error && (
              <Alert
                key={action}
                variant="destructive"
                role="alert"
                className="whitespace-pre-line"
              >
                {error.message}
              </Alert>
            ),
        )}
        {upload.isPending && <p role="status">添付をアップロード中…</p>}
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={form.handleSubmit((input) =>
                mutation.mutate({ input, submit: false }),
              )}
            >
              下書き保存
            </Button>
          )}
          {canSubmit && (
            <Button type="submit" disabled={busy}>
              提出する
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={onClose}
          >
            閉じる
          </Button>
        </div>
      </form>
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>申請を提出しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              提出後は入力と添付の変更ができなくなります。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>戻る</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirm) mutation.mutate({ input: confirm, submit: true });
                setConfirm(null);
              }}
            >
              提出
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
