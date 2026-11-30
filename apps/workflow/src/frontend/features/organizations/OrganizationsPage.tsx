import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AppType } from "../../../backend/main";
import { employeeManagement, policy } from "../../../shared/policy";
import { useAuth } from "../../contexts/AuthContext";
import { client } from "../../lib/auth-rpc";
import {
  Choice,
  DirectoryStatus,
  eligible,
  replacementPayload,
  StaffingError,
  SuccessorFields,
  TextField,
} from "./StaffingFields";

const formSchema = z.object({
  name: z.string().trim().min(1, "組織名を入力してください。").max(100),
  type: z.enum(["department", "section"]),
  parentId: z.string(),
  source: z.enum(["new", "existing"]),
  userId: z.string(),
  employeeNumber: z.string().trim().max(50),
  employeeName: z.string().trim().max(100),
  email: z.string().trim(),
  officeId: z.string(),
  positionId: z.string(),
  departure: z.enum(["none", "transfer", "retire"]),
  destinationId: z.string(),
  successors: z.record(z.string(), z.string()),
});
const defaults: z.infer<typeof formSchema> = {
  name: "",
  type: "department",
  parentId: "",
  source: "new",
  userId: "",
  employeeNumber: "",
  employeeName: "",
  email: "",
  officeId: "",
  positionId: "",
  departure: "none",
  destinationId: "",
  successors: {},
};
type Organization =
  AppType["listOrganizations"]["result"]["organizations"][number];

type Editing = {
  kind: "rename" | "manager" | "retire";
  organization: Organization;
};
type Action =
  | { kind: "create"; input: AppType["createOrganization"]["input"] }
  | { kind: "rename"; id: string; name: string }
  | { kind: "manager"; id: string; managerUserId: string }
  | { kind: "retire"; input: AppType["retireOrganization"]["input"] };

export function OrganizationsPage() {
  const { user } = useAuth();
  const canManageEmployees =
    !!user && policy.can(user.data.permissions, employeeManagement);
  const directory = useQuery({
    queryKey: ["organizations", user?.id],
    queryFn: () => client.listOrganizations(),
  });
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing>();
  const [notice, setNotice] = useState("");
  const formHeading = useRef<HTMLHeadingElement>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: defaults,
  });
  const [type, source, userId, departure] = useWatch({
    control,
    name: ["type", "source", "userId", "departure"],
  });
  const save = useMutation({
    mutationFn: async (action: Action) => {
      switch (action.kind) {
        case "create":
          await client.createOrganization(action.input);
          break;
        case "rename":
          await client.renameOrganization({ id: action.id, name: action.name });
          break;
        case "manager":
          await client.changeOrganizationManager({
            id: action.id,
            managerUserId: action.managerUserId,
          });
          break;
        case "retire":
          await client.retireOrganization(action.input);
          break;
      }
    },
    onSuccess: async (_, action) => {
      setEditing(undefined);
      reset(defaults);
      setNotice(
        {
          create: "組織を新設しました。",
          rename: "組織名を変更しました。",
          manager: "責任者を変更しました。",
          retire: "組織を廃止しました。",
        }[action.kind],
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["employees"] }),
      ]);
    },
  });
  const organizations = directory.data?.organizations ?? [];
  const employees = directory.data?.employees ?? [];
  const departments = organizations.filter(({ type }) => type === "department");
  const activeEmployees = employees.filter(({ status }) => status === "active");
  const managerOptions =
    editing?.kind === "manager"
      ? activeEmployees.filter((employee) =>
          eligible(employee, editing.organization, organizations),
        )
      : activeEmployees;
  const lastManager =
    editing?.kind === "retire" &&
    activeEmployees.find(
      ({ userId, organizationId }) =>
        userId === editing.organization.managerUserId &&
        organizationId === editing.organization.id,
    );
  const isLastMember =
    lastManager &&
    activeEmployees.filter(
      ({ organizationId }) => organizationId === lastManager.organizationId,
    ).length === 1;
  const collect = handleSubmit((values) => {
    setNotice("");
    if (editing) {
      const { id } = editing.organization;
      switch (editing.kind) {
        case "rename":
          save.mutate({ kind: "rename", id, name: values.name });
          break;
        case "manager":
          save.mutate({ kind: "manager", id, managerUserId: values.userId });
          break;
        case "retire": {
          const replacements = replacementPayload(values.successors);
          const managerDeparture =
            (lastManager &&
              (values.departure === "transfer"
                ? {
                    kind: values.departure,
                    userId: lastManager.userId,
                    organizationId: values.destinationId,
                    replacements,
                  }
                : values.departure === "retire"
                  ? {
                      kind: values.departure,
                      userId: lastManager.userId,
                      replacements,
                    }
                  : undefined)) ||
            undefined;
          save.mutate({ kind: "retire", input: { id, managerDeparture } });
          break;
        }
      }
      return;
    }
    save.mutate({
      kind: "create",
      input: {
        name: values.name,
        type: values.type,
        parentId: values.type === "section" ? values.parentId : null,
        manager:
          values.source === "new"
            ? {
                kind: "new",
                employee: {
                  employeeNumber: values.employeeNumber,
                  name: values.employeeName,
                  email: values.email,
                  officeId: values.officeId,
                  positionId: values.positionId,
                },
              }
            : {
                kind: "existing",
                userId: values.userId,
                replacements: replacementPayload(values.successors),
              },
      },
    });
  });

  function edit(kind: Editing["kind"], organization: Organization) {
    save.reset();
    setNotice("");
    setEditing({ kind, organization });
    reset({
      ...defaults,
      name: organization.name,
      userId: organization.managerUserId,
    });
    formHeading.current?.focus();
  }

  function cancel() {
    setEditing(undefined);
    save.reset();
    reset(defaults);
  }

  const title = editing
    ? { rename: "名称変更", manager: "責任者変更", retire: "組織の廃止" }[
        editing.kind
      ]
    : "組織の新設";
  const activeOffices =
    directory.data?.offices.filter(({ status }) => status === "active") ?? [];
  const activePositions =
    directory.data?.positions.filter(({ status }) => status === "active") ?? [];

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        組織管理
      </h1>
      <DirectoryStatus
        loading={directory.isPending}
        failed={directory.isError}
        retry={() => void directory.refetch()}
      >
        {(canManageEmployees || editing) && (
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle>
                <h2 ref={formHeading} tabIndex={-1}>
                  {title}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={collect}>
                <fieldset
                  className="grid max-w-xl gap-4"
                  disabled={save.isPending}
                >
                  {(!editing || editing.kind === "rename") && (
                    <TextField
                      label="組織名"
                      registration={register("name")}
                      error={errors.name?.message}
                    />
                  )}
                  {!editing && (
                    <>
                      <Choice
                        label="区分"
                        registration={register("type")}
                        options={[
                          { id: "department", name: "部" },
                          { id: "section", name: "課" },
                        ]}
                      />
                      {type === "section" && (
                        <Choice
                          label="親の部"
                          registration={register("parentId")}
                          options={departments.filter(
                            ({ status }) => status === "active",
                          )}
                        />
                      )}
                      <Choice
                        label="責任者の登録方法"
                        registration={register("source")}
                        options={[
                          { id: "new", name: "新規社員を登録する" },
                          { id: "existing", name: "在籍社員を異動する" },
                        ]}
                      />
                      {source === "new" && (
                        <>
                          <TextField
                            label="社員番号"
                            required
                            registration={register("employeeNumber")}
                          />
                          <TextField
                            label="氏名"
                            required
                            registration={register("employeeName")}
                          />
                          <TextField
                            label="Google アカウントのメールアドレス"
                            registration={register("email")}
                            type="email"
                            required
                          />
                          <Choice
                            label="拠点"
                            registration={register("officeId")}
                            options={activeOffices}
                          />
                          <Choice
                            label="役職"
                            registration={register("positionId")}
                            options={activePositions}
                          />
                          {(!activeOffices.length ||
                            !activePositions.length) && (
                            <p className="text-sm text-muted-foreground">
                              新規社員の登録には有効な拠点と役職が必要です。
                            </p>
                          )}
                        </>
                      )}
                      {source === "existing" && (
                        <>
                          <Choice
                            label="責任者"
                            registration={register("userId", {
                              onChange: () => setValue("successors", {}),
                            })}
                            options={managerOptions.map(({ userId, name }) => ({
                              id: userId,
                              name,
                            }))}
                          />
                          <SuccessorFields
                            userId={userId}
                            organizations={organizations}
                            employees={activeEmployees}
                            field={(id) => register(`successors.${id}`)}
                          />
                        </>
                      )}
                    </>
                  )}
                  {editing?.kind === "manager" && (
                    <Choice
                      label="責任者"
                      registration={register("userId")}
                      options={managerOptions.map(({ userId, name }) => ({
                        id: userId,
                        name,
                      }))}
                    />
                  )}
                  {editing?.kind === "retire" && (
                    <>
                      <p>「{editing.organization.name}」を廃止しますか？</p>
                      {canManageEmployees && isLastMember && lastManager && (
                        <>
                          <p className="text-sm text-muted-foreground">
                            責任者の{lastManager.name}さんが最後の在籍社員です。
                          </p>
                          <Choice
                            label="責任者の扱い"
                            registration={register("departure", {
                              onChange: () => setValue("successors", {}),
                            })}
                            options={[
                              { id: "none", name: "組織のみ廃止する" },
                              { id: "transfer", name: "異動を同時に登録する" },
                              { id: "retire", name: "退職を同時に登録する" },
                            ]}
                          />
                          {departure === "transfer" && (
                            <Choice
                              label="異動先"
                              registration={register("destinationId")}
                              options={organizations.filter(
                                ({ id, status }) =>
                                  id !== editing.organization.id &&
                                  status === "active",
                              )}
                            />
                          )}
                          {departure !== "none" && (
                            <SuccessorFields
                              userId={lastManager.userId}
                              organizations={organizations}
                              employees={activeEmployees}
                              excludedOrganizationId={editing.organization.id}
                              field={(id) => register(`successors.${id}`)}
                            />
                          )}
                        </>
                      )}
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      variant={
                        editing?.kind === "retire" ? "destructive" : "default"
                      }
                      className="min-h-11"
                      disabled={
                        !editing &&
                        source === "new" &&
                        (!activeOffices.length || !activePositions.length)
                      }
                    >
                      {save.isPending
                        ? "保存中…"
                        : editing?.kind === "retire"
                          ? "廃止する"
                          : editing
                            ? "変更を保存"
                            : "新設する"}
                    </Button>
                    {editing && (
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
        )}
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
              <h2>組織一覧</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!departments.length ? (
              <p className="text-sm text-muted-foreground">
                登録済みの組織はありません。
              </p>
            ) : (
              <table className="w-full min-w-[30rem] text-left text-sm">
                <thead className="border-y bg-muted/60 text-muted-foreground">
                  <tr>
                    {["組織名", "責任者", "状態", "操作"].map((heading) => (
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
                {departments.map((department) => (
                  <tbody key={department.id}>
                    {[
                      department,
                      ...organizations.filter(
                        ({ parentId }) => parentId === department.id,
                      ),
                    ].map((organization) => (
                      <tr key={organization.id} className="border-b">
                        <th
                          scope="row"
                          className={
                            organization.type === "section"
                              ? "py-3 pl-8 pr-3 font-normal"
                              : "px-3 py-3 font-semibold"
                          }
                        >
                          <span className="mr-2 text-xs text-muted-foreground">
                            {organization.type === "department" ? "部" : "課"}
                          </span>
                          {organization.name}
                        </th>
                        <td className="px-3 py-3">
                          {organization.managerName ?? "—"}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {organization.status === "active" ? "有効" : "廃止"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Button
                              variant="outline"
                              disabled={save.isPending}
                              onClick={() => edit("rename", organization)}
                            >
                              名称変更
                            </Button>
                            {organization.status === "active" && (
                              <>
                                <Button
                                  variant="outline"
                                  disabled={save.isPending}
                                  onClick={() => edit("manager", organization)}
                                >
                                  責任者変更
                                </Button>
                                <Button
                                  variant="ghost"
                                  disabled={save.isPending}
                                  className="text-destructive"
                                  onClick={() => edit("retire", organization)}
                                >
                                  廃止
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            )}
          </CardContent>
        </Card>
      </DirectoryStatus>
    </div>
  );
}
