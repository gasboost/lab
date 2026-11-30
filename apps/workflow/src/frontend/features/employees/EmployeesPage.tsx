import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AppType } from "../../../backend/main";
import { useAuth } from "../../contexts/AuthContext";
import { client } from "../../lib/auth-rpc";
import {
  Choice,
  DirectoryStatus,
  replacementPayload,
  StaffingError,
  SuccessorFields,
  TextField,
} from "../organizations/StaffingFields";

const personFields = {
  employeeNumber: z
    .string()
    .trim()
    .min(1, "社員番号を入力してください。")
    .max(50),
  name: z.string().trim().min(1, "氏名を入力してください。").max(100),
};
const assignmentFields = {
  organizationId: z.uuid(),
  officeId: z.uuid(),
  positionId: z.uuid(),
};
const replacements = z.object({ successors: z.record(z.string(), z.string()) });
const employeeForm = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create"),
    ...personFields,
    ...assignmentFields,
    email: z
      .string()
      .trim()
      .pipe(z.email("メールアドレスを確認してください。")),
  }),
  z.object({ kind: z.literal("update"), ...personFields }),
  z.object({
    kind: z.literal("transfer"),
    ...assignmentFields,
    ...replacements.shape,
  }),
  z.object({ kind: z.literal("retire"), ...replacements.shape }),
  z.object({
    kind: z.literal("president"),
    incomingUserId: z.uuid(),
    outgoingPositionId: z.uuid(),
  }),
]);
type Form = z.input<typeof employeeForm>;
type Employee = AppType["listEmployees"]["result"]["employees"][number];
type FormChange =
  | { kind: "create" }
  | { kind: Exclude<Form["kind"], "create">; employee: Employee };
type Action =
  | { kind: "create"; input: AppType["createEmployee"]["input"] }
  | { kind: "update"; input: AppType["updateEmployee"]["input"] }
  | { kind: "transfer"; input: AppType["transferEmployee"]["input"] }
  | { kind: "retire"; input: AppType["retireEmployee"]["input"] }
  | { kind: "president"; input: AppType["transferPresidentPosition"]["input"] };

const defaults: Form = {
  kind: "create",
  employeeNumber: "",
  name: "",
  email: "",
  organizationId: "",
  officeId: "",
  positionId: "",
};
const titles = {
  create: "入社登録",
  update: "社員情報の変更",
  transfer: "人事異動",
  retire: "退職の登録",
  president: "社長の交代",
};
const messages = {
  create: "社員を登録しました。",
  update: "社員情報を変更しました。",
  transfer: "人事異動を登録しました。",
  retire: "退職を登録しました。",
  president: "社長の交代を登録しました。",
};

export function EmployeesPage() {
  const { user } = useAuth();
  const employeesQuery = useQuery({
    queryKey: ["employees", user?.id],
    queryFn: () => client.listEmployees(),
  });
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<FormChange>({ kind: "create" });
  const [notice, setNotice] = useState("");
  const formHeading = useRef<HTMLHeadingElement>(null);
  const { register, handleSubmit, reset, getFieldState, formState } =
    useForm<Form>({
      resolver: zodResolver(employeeForm),
      defaultValues: defaults,
    });

  const save = useMutation({
    mutationFn: async (action: Action) => {
      switch (action.kind) {
        case "create":
          await client.createEmployee(action.input);
          break;
        case "update":
          await client.updateEmployee(action.input);
          break;
        case "transfer":
          await client.transferEmployee(action.input);
          break;
        case "retire":
          await client.retireEmployee(action.input);
          break;
        case "president":
          await client.transferPresidentPosition(action.input);
          break;
      }
    },
    onSuccess: async (_, { kind }) => {
      setEditing({ kind: "create" });
      reset(defaults);
      setNotice(messages[kind]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["employees"] }),
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
      ]);
    },
  });
  const employees = employeesQuery.data?.employees ?? [];
  const organizations = employeesQuery.data?.organizations ?? [];
  const activeOrganizations = organizations.filter(
    ({ status }) => status === "active",
  );
  const activeOffices =
    employeesQuery.data?.offices.filter(({ status }) => status === "active") ??
    [];
  const activePositions =
    employeesQuery.data?.positions.filter(
      ({ status }) => status === "active",
    ) ?? [];
  const president = activePositions.find(({ isPresident }) => isPresident);
  const hasPresident =
    president &&
    employees.some(
      ({ status, positionId }) =>
        status === "active" && positionId === president.id,
    );
  const isPresident = (employee: Employee) =>
    employee.positionId === president?.id;
  const canAdd =
    activeOrganizations.length > 0 &&
    activeOffices.length > 0 &&
    activePositions.some(({ isPresident }) => !isPresident || !hasPresident);

  function edit(kind: Exclude<Form["kind"], "create">, employee: Employee) {
    save.reset();
    setNotice("");
    setEditing({ kind, employee });
    if (kind === "transfer") {
      const { organizationId, officeId, positionId } = employee;
      reset({ kind, organizationId, officeId, positionId, successors: {} });
    } else if (kind === "update") {
      const { name, employeeNumber } = employee;
      reset({ kind, name, employeeNumber });
    } else if (kind === "retire") {
      reset({ kind, successors: {} });
    } else {
      reset({ kind, incomingUserId: "", outgoingPositionId: "" });
    }
    formHeading.current?.focus();
  }

  function cancel() {
    setEditing({ kind: "create" });
    save.reset();
    reset(defaults);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        社員管理
      </h1>
      <DirectoryStatus
        loading={employeesQuery.isPending}
        failed={employeesQuery.isError}
        retry={() => void employeesQuery.refetch()}
      >
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>
              <h2 ref={formHeading} tabIndex={-1}>
                {titles[editing.kind]}
              </h2>
            </CardTitle>
            {editing.kind !== "create" && (
              <p className="text-sm text-muted-foreground">
                {editing.employee.name}
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {editing.kind === "create" && !canAdd && (
              <p className="text-sm text-muted-foreground">
                入社登録には有効な組織・拠点・割り当て可能な役職が必要です。
              </p>
            )}
            <form
              onSubmit={handleSubmit((values) => {
                setNotice("");
                if (values.kind === "create") {
                  const { kind, ...input } = values;
                  save.mutate({ kind, input });
                  return;
                }
                if (editing.kind === "create") return;
                const { userId } = editing.employee;
                switch (values.kind) {
                  case "update":
                    save.mutate({
                      kind: values.kind,
                      input: {
                        userId,
                        name: values.name,
                        employeeNumber: values.employeeNumber,
                      },
                    });
                    break;
                  case "transfer":
                    save.mutate({
                      kind: values.kind,
                      input: {
                        userId,
                        assignment: {
                          organizationId: values.organizationId,
                          officeId: values.officeId,
                          positionId: values.positionId,
                        },
                        replacements: replacementPayload(values.successors),
                      },
                    });
                    break;
                  case "retire":
                    save.mutate({
                      kind: values.kind,
                      input: {
                        userId,
                        replacements: replacementPayload(values.successors),
                      },
                    });
                    break;
                  case "president":
                    save.mutate({
                      kind: values.kind,
                      input: {
                        outgoingUserId: userId,
                        incomingUserId: values.incomingUserId,
                        outgoingPositionId: values.outgoingPositionId,
                      },
                    });
                    break;
                }
              })}
            >
              <fieldset
                className="grid max-w-xl gap-4"
                disabled={save.isPending}
              >
                {(editing.kind === "create" || editing.kind === "update") && (
                  <>
                    <TextField
                      label="社員番号"
                      registration={register("employeeNumber")}
                      error={
                        getFieldState("employeeNumber", formState).error
                          ?.message
                      }
                    />
                    <TextField
                      label="氏名"
                      registration={register("name")}
                      error={getFieldState("name", formState).error?.message}
                    />
                  </>
                )}
                {editing.kind === "update" && (
                  <dl className="space-y-1 text-sm">
                    <dt className="font-medium">
                      Google アカウントのメールアドレス
                    </dt>
                    <dd className="text-muted-foreground wrap-anywhere">
                      {editing.employee.email}
                    </dd>
                  </dl>
                )}
                {editing.kind === "create" && (
                  <TextField
                    label="Google アカウントのメールアドレス"
                    registration={register("email")}
                    type="email"
                    error={getFieldState("email", formState).error?.message}
                  />
                )}
                {(editing.kind === "create" || editing.kind === "transfer") && (
                  <>
                    <Choice
                      label="所属組織"
                      registration={register("organizationId")}
                      options={activeOrganizations.map((organization) => {
                        const parent = organizations.find(
                          ({ id }) => id === organization.parentId,
                        );
                        return {
                          id: organization.id,
                          name: parent
                            ? `${parent.name} / ${organization.name}`
                            : organization.name,
                        };
                      })}
                    />
                    <Choice
                      label="拠点"
                      registration={register("officeId")}
                      options={activeOffices}
                    />
                    <Choice
                      label="役職"
                      registration={register("positionId")}
                      options={
                        editing.kind === "transfer" &&
                        isPresident(editing.employee)
                          ? activePositions.filter(
                              ({ isPresident }) => isPresident,
                            )
                          : activePositions.filter(
                              ({ isPresident }) =>
                                !isPresident || !hasPresident,
                            )
                      }
                    />
                  </>
                )}
                {(editing.kind === "transfer" || editing.kind === "retire") && (
                  <SuccessorFields
                    userId={editing.employee.userId}
                    organizations={organizations}
                    employees={employees}
                    field={(id) => register(`successors.${id}`)}
                  />
                )}
                {editing.kind === "retire" && (
                  <p>「{editing.employee.name}」の退職を登録しますか？</p>
                )}
                {editing.kind === "president" && (
                  <>
                    <Choice
                      label="後任の社長"
                      registration={register("incomingUserId")}
                      options={employees
                        .filter(
                          ({ userId, status }) =>
                            userId !== editing.employee.userId &&
                            status === "active",
                        )
                        .map(({ userId, name }) => ({ id: userId, name }))}
                    />
                    <Choice
                      label="現社長の交代後の役職"
                      registration={register("outgoingPositionId")}
                      options={activePositions.filter(
                        ({ isPresident }) => !isPresident,
                      )}
                    />
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant={
                      editing.kind === "retire" ? "destructive" : "default"
                    }
                    className="min-h-11"
                    disabled={editing.kind === "create" && !canAdd}
                  >
                    {save.isPending
                      ? "保存中…"
                      : editing.kind === "create"
                        ? "登録する"
                        : editing.kind === "retire"
                          ? "退職を登録する"
                          : "変更を保存"}
                  </Button>
                  {editing.kind !== "create" && (
                    <Button variant="outline" onClick={cancel}>
                      キャンセル
                    </Button>
                  )}
                </div>
              </fieldset>
            </form>
            {save.isError && <StaffingError error={save.error} />}
          </CardContent>
        </Card>
        {notice && (
          <p
            role="status"
            className="rounded-lg bg-accent p-3 text-sm text-accent-foreground"
          >
            {notice}
          </p>
        )}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>
              <h2>社員一覧</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!employees.length ? (
              <p className="text-sm text-muted-foreground">
                登録済みの社員はいません。
              </p>
            ) : (
              <table className="w-full min-w-[42rem] text-left text-sm">
                <thead className="border-y bg-muted/60 text-muted-foreground">
                  <tr>
                    {[
                      "社員番号・氏名",
                      "所属組織",
                      "拠点・役職",
                      "状態",
                      "操作",
                    ].map((heading) => (
                      <th
                        key={heading}
                        scope="col"
                        className="px-3 py-3 font-medium"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {employees.map((employee) => (
                    <tr key={employee.userId} className="border-b">
                      <th scope="row" className="px-3 py-3 font-medium">
                        <span className="block text-xs text-muted-foreground">
                          {employee.employeeNumber}
                        </span>
                        {employee.name}
                        <span className="block text-xs font-normal text-muted-foreground wrap-anywhere">
                          {employee.email}
                        </span>
                      </th>
                      <td className="px-3 py-3">
                        {organizations.find(
                          ({ id }) => id === employee.organizationId,
                        )?.name ?? "—"}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block">
                          {employeesQuery.data?.offices.find(
                            ({ id }) => id === employee.officeId,
                          )?.name ?? "—"}
                        </span>
                        {employeesQuery.data?.positions.find(
                          ({ id }) => id === employee.positionId,
                        )?.name ?? "—"}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {employee.status === "active" ? "在籍" : "退職"}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Button
                            variant="outline"
                            disabled={save.isPending}
                            onClick={() => edit("update", employee)}
                          >
                            情報変更
                          </Button>
                          {employee.status === "active" && (
                            <>
                              <Button
                                variant="outline"
                                disabled={save.isPending}
                                onClick={() => edit("transfer", employee)}
                              >
                                異動
                              </Button>
                              {isPresident(employee) ? (
                                <Button
                                  variant="outline"
                                  disabled={save.isPending}
                                  onClick={() => edit("president", employee)}
                                >
                                  社長交代
                                </Button>
                              ) : (
                                <Button
                                  variant="ghost"
                                  disabled={save.isPending}
                                  className="text-destructive"
                                  onClick={() => edit("retire", employee)}
                                >
                                  退職
                                </Button>
                              )}
                            </>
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
      </DirectoryStatus>
    </div>
  );
}
