import { AppsScriptRpcError } from "@gasboost/client";
import { type ReactNode, useId } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AppType } from "../../../backend/main";

type Directory = AppType["listOrganizations"]["result"];
export type Organization =
  AppType["listEmployees"]["result"]["organizations"][number];
export type Manager = Directory["employees"][number];

export function StaffingError({ error }: { error: unknown }) {
  return (
    <Alert variant="destructive">
      {error instanceof AppsScriptRpcError
        ? error.message
        : "操作に失敗しました。時間をおいて再試行してください。"}
    </Alert>
  );
}

export function TextField({
  label,
  registration,
  type = "text",
  error,
  required = false,
}: {
  label: string;
  registration: UseFormRegisterReturn;
  type?: "email" | "text";
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        type={type}
        required={required}
        className="h-11 bg-background"
        {...registration}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <span
          role="alert"
          id={`${id}-error`}
          className="text-sm text-destructive"
        >
          {error}
        </span>
      )}
    </div>
  );
}

export function Choice({
  label,
  options,
  registration,
  optional = false,
}: {
  label: string;
  options: { id: string; name: string }[];
  registration: UseFormRegisterReturn;
  optional?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        required={!optional}
        className="h-11 w-full rounded-md border bg-background px-3 text-sm"
        {...registration}
      >
        <option value="">{optional ? "変更しない" : "選択してください"}</option>
        {options.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SuccessorFields({
  userId,
  organizations,
  employees,
  field,
  excludedOrganizationId,
}: {
  userId: string;
  organizations: Organization[];
  employees: Manager[];
  field: (id: string) => UseFormRegisterReturn;
  excludedOrganizationId?: string;
}) {
  const managed = organizations.filter(
    (organization) =>
      organization.status === "active" &&
      organization.managerUserId === userId &&
      organization.id !== excludedOrganizationId,
  );
  if (!managed.length) return null;

  return (
    <fieldset className="grid gap-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">
        必要に応じて後任を指定
      </legend>
      {managed.map((organization) => (
        <Choice
          key={organization.id}
          label={`${organization.name}の後任`}
          registration={field(organization.id)}
          optional
          options={employees
            .filter(
              (employee) =>
                employee.userId !== userId &&
                eligible(employee, organization, organizations),
            )
            .map(({ userId, name }) => ({ id: userId, name }))}
        />
      ))}
    </fieldset>
  );
}

export function eligible(
  employee: Manager,
  organization: Organization,
  organizations: Organization[],
) {
  return (
    employee.status === "active" &&
    (employee.organizationId === organization.id ||
      (organization.type === "department" &&
        organizations.some(
          ({ id, parentId, status }) =>
            id === employee.organizationId &&
            parentId === organization.id &&
            status === "active",
        )))
  );
}

export function replacementPayload(values: Record<string, string>) {
  return Object.entries(values).flatMap(([organizationId, managerUserId]) =>
    managerUserId ? [{ organizationId, managerUserId }] : [],
  );
}

export function DirectoryStatus({
  loading,
  failed,
  retry,
  children,
}: {
  loading: boolean;
  failed: boolean;
  retry: () => void;
  children: ReactNode;
}) {
  if (loading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        読み込み中…
      </p>
    );
  if (failed) {
    return (
      <Alert variant="destructive">
        一覧を取得できませんでした。
        <Button variant="outline" className="mt-2 w-fit" onClick={retry}>
          再読み込み
        </Button>
      </Alert>
    );
  }
  return children;
}
