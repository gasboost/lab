import {
  type ApprovalCondition,
  type ApprovalRouteDefinition,
  type Approver,
  operatorHasValue,
  routeOperators,
} from "../../shared/approvalRoute";
import {
  type FieldValue,
  type FormField,
  type RequestFormDefinition,
  referenceTypes,
} from "../../shared/requestForm";
import { compareValue, matchesValueType } from "../../shared/requestFormRules";
import {
  evaluated,
  type RepeatRows,
  rowCount,
  type Values,
} from "../../shared/requestFormValues";
import { ApprovalRouteError } from "./ApprovalRoute";
import type { Employee } from "./Employee";
import type { Office } from "./Office";
import type { Organization } from "./Organization";
import type { Position } from "./Position";

export class ApprovalRouteForm {
  constructor(private readonly form: RequestFormDefinition) {}

  errors(route: ApprovalRouteDefinition) {
    const fields = new Map(this.form.fields.map((field) => [field.id, field]));
    return route.steps.flatMap((step) =>
      step.conditions.flatMap((condition, index) => {
        const prefix = `${step.name}・条件 ${index + 1}`;
        const { source, operator, value } = condition;
        const field =
          source.kind === "field" ? fields.get(source.id) : undefined;
        if (source.kind === "field" && field?.type !== source.type)
          return [
            `${prefix}：フォームの参照項目が存在しないか、型が変更されています。`,
          ];
        if (!routeOperators(source.type).includes(operator))
          return [`${prefix}：項目の型に合う演算子を指定してください。`];
        if (!operatorHasValue(operator)) return [];
        if (
          value === undefined ||
          (field && field.type !== "repeat"
            ? !matchesValueType(field, value)
            : source.type === "repeat"
              ? typeof value !== "number" ||
                !Number.isSafeInteger(value) ||
                value < 0
              : typeof value !== "string" ||
                !referenceTypes.includes(
                  source.type as (typeof referenceTypes)[number],
                ))
        )
          return [`${prefix}：項目の型に合う比較値を指定してください。`];
        return [];
      }),
    );
  }

  duplicate(
    route: ApprovalRouteDefinition,
    target: RequestFormDefinition,
  ): ApprovalRouteDefinition {
    const sourceFields = new Map(
      this.form.fields.map((field) => [field.id, field]),
    );
    const definition = {
      ...route,
      steps: route.steps.map((step) => ({
        ...step,
        conditions: step.conditions.map((condition) => {
          const { source } = condition;
          if (source.kind === "applicant") return condition;
          const original = sourceFields.get(source.id);
          const sameId = target.fields.find((field) => field.id === source.id);
          const matches = target.fields.filter(
            (field) =>
              field.label === original?.label && field.type === source.type,
          );
          const match =
            sameId ?? (matches.length === 1 ? matches[0] : undefined);
          if (match?.type !== source.type)
            throw new ApprovalRouteError(
              "INCOMPATIBLE_APPROVAL_ROUTE",
              `${step.name}：複製先の参照項目を特定できません。`,
            );
          return { ...condition, source: { ...source, id: match.id } };
        }),
      })),
    };
    const errors = new ApprovalRouteForm(target).errors(definition);
    if (errors.length)
      throw new ApprovalRouteError(
        "INCOMPATIBLE_APPROVAL_ROUTE",
        errors.join("\n"),
      );
    return definition;
  }
}

export class ApprovalDirectory {
  readonly activeEmployees: Map<string, Employee>;
  readonly activeOrganizations: Map<string, Organization>;
  readonly activeOffices: Map<string, Office>;
  readonly activePositions: Map<string, Position>;

  constructor(
    employees: Employee[],
    organizations: Organization[],
    offices: Office[],
    positions: Position[],
  ) {
    this.activeEmployees = new Map(
      employees
        .filter(({ status }) => status === "active")
        .map((employee) => [employee.userId, employee]),
    );
    this.activeOrganizations = new Map(
      organizations
        .filter(({ status }) => status === "active")
        .map((organization) => [organization.id, organization]),
    );
    this.activeOffices = new Map(
      offices
        .filter(({ status }) => status === "active")
        .map((office) => [office.id, office]),
    );
    this.activePositions = new Map(
      positions
        .filter(({ status }) => status === "active")
        .map((position) => [position.id, position]),
    );
  }

  ids(type: (typeof referenceTypes)[number]) {
    switch (type) {
      case "employee":
        return this.activeEmployees;
      case "organization":
        return this.activeOrganizations;
      case "office":
        return this.activeOffices;
      case "position":
        return this.activePositions;
    }
  }

  warnings(definition: ApprovalRouteDefinition) {
    return definition.steps.flatMap((step) => {
      const missing = new Set<string>();
      for (const selection of step.approvers) {
        if ("id" in selection && !this.ids(selection.kind).has(selection.id))
          missing.add(selection.id);
        if (selection.kind === "organizationPosition") {
          if (!this.activeOrganizations.has(selection.organizationId))
            missing.add(selection.organizationId);
          if (!this.activePositions.has(selection.positionId))
            missing.add(selection.positionId);
        }
      }
      for (const { source, value, operator } of step.conditions) {
        const type = referenceTypes.find((type) => type === source.type);
        if (
          type &&
          operatorHasValue(operator) &&
          typeof value === "string" &&
          !this.ids(type).has(value)
        )
          missing.add(value);
      }
      return [...missing].map(
        (id) => `${step.name}：無効なマスタ参照（${id}）`,
      );
    });
  }

  resolve(selection: Approver, applicant: Employee): Employee[] {
    const employees = [...this.activeEmployees.values()];
    switch (selection.kind) {
      case "employee": {
        const employee = this.activeEmployees.get(selection.id);
        return employee ? [employee] : [];
      }
      case "position":
        return this.activePositions.has(selection.id)
          ? employees.filter(({ positionId }) => positionId === selection.id)
          : [];
      case "organization":
        return this.activeOrganizations.has(selection.id)
          ? employees.filter(
              ({ organizationId }) => organizationId === selection.id,
            )
          : [];
      case "organizationPosition":
        return this.activeOrganizations.has(selection.organizationId) &&
          this.activePositions.has(selection.positionId)
          ? employees.filter(
              ({ organizationId, positionId }) =>
                organizationId === selection.organizationId &&
                positionId === selection.positionId,
            )
          : [];
      default: {
        const own = this.activeOrganizations.get(applicant.organizationId);
        const organization =
          selection.kind === "parentManager" && own?.parentId
            ? this.activeOrganizations.get(own.parentId)
            : own;
        const manager =
          organization && this.activeEmployees.get(organization.managerUserId);
        return manager ? [manager] : [];
      }
    }
  }
}

export class ApprovalConditionEvaluation {
  constructor(private readonly condition: ApprovalCondition) {}

  matches(value: FieldValue | undefined) {
    const { operator, value: comparison } = this.condition;
    const { type } = this.condition.source;
    const present =
      value !== undefined &&
      value !== "" &&
      !((type === "repeat" || type === "file") && value === 0);
    switch (operator) {
      case "present":
        return present;
      case "absent":
        return !present;
      case "attached":
        return typeof value === "number" && value > 0;
      case "unattached":
        return value === undefined || value === 0;
    }
    if (value === undefined || value === "") return false;
    switch (operator) {
      case "true":
        return value === true;
      case "false":
        return value === false;
    }
    if (comparison === undefined || typeof value !== typeof comparison)
      return false;
    switch (operator) {
      case "contains":
        return String(value).includes(String(comparison));
      case "excludes":
        return !String(value).includes(String(comparison));
      case "starts":
        return String(value).startsWith(String(comparison));
      case "ends":
        return String(value).endsWith(String(comparison));
      default:
        return compareValue(value, operator, comparison);
    }
  }
}

export class ApprovalFormValues {
  constructor(
    private readonly fields: FormField[],
    private readonly options: Readonly<
      Partial<Record<string, readonly { id: string }[]>>
    >,
  ) {}

  validate(input: Values): Values {
    return Object.fromEntries(
      this.fields.flatMap((field) => {
        const value = input[field.id];
        if (
          field.type === "calculation" ||
          field.type === "repeat" ||
          value === undefined ||
          value === ""
        )
          return [];
        if (
          field.type === "file"
            ? !Array.isArray(value)
            : Array.isArray(value) || !matchesValueType(field, value)
        )
          throw new ApprovalRouteError(
            "INVALID_SIMULATION_VALUES",
            `${field.label}：入力値の形式を確認してください。`,
          );
        if (
          referenceTypes.some((type) => type === field.type) &&
          !this.options[field.id]?.some(({ id }) => value === id)
        )
          throw new ApprovalRouteError(
            "INVALID_SIMULATION_VALUES",
            `${field.label}：選択できる値を指定してください。`,
          );
        return [[field.id, value]];
      }),
    );
  }

  resolve(values: Values, rows: Record<string, RepeatRows>) {
    const details = Object.fromEntries(
      this.fields.flatMap((field) => {
        if (field.type !== "repeat") return [];
        const detail = rows[field.id] ?? {
          nextIndex: 0,
          removed: [],
          edited: {},
          initialValues: {},
        };
        const removed = new Set(detail.removed);
        if (
          removed.size !== detail.removed.length ||
          detail.removed.some((index) => index >= detail.nextIndex) ||
          Object.keys(detail.edited).some(
            (key) =>
              !/^\d+$/.test(key) ||
              String(Number(key)) !== key ||
              Number(key) >= detail.nextIndex ||
              removed.has(Number(key)),
          )
        )
          throw new ApprovalRouteError(
            "INVALID_SIMULATION_VALUES",
            `${field.label}：繰り返しの入力値を確認してください。`,
          );
        const children = new ApprovalFormValues(field.children, this.options);
        return [
          [
            field.id,
            {
              ...detail,
              initialValues: children.validate(detail.initialValues),
              edited: Object.fromEntries(
                Object.entries(detail.edited).map(([index, values]) => [
                  index,
                  children.validate(values),
                ]),
              ),
            },
          ],
        ];
      }),
    );
    const resolved = evaluated(this.fields, this.validate(values), details);
    const calculations = this.fields
      .filter(({ type }) => type === "calculation")
      .map(({ id, label }) => {
        const value = resolved[id];
        if (typeof value === "number" && !Number.isFinite(value))
          throw new ApprovalRouteError(
            "INVALID_SIMULATION_VALUES",
            `${label}：計算結果が数値の範囲外です。`,
          );
        return { id, label, value: typeof value === "number" ? value : null };
      });
    const comparable: Record<string, FieldValue | undefined> =
      Object.fromEntries(
        this.fields.map(({ id, type }) => {
          const value = resolved[id];
          const detail: RepeatRows | undefined = details[id];
          return [
            id,
            type === "repeat" && detail
              ? rowCount(detail)
              : Array.isArray(value)
                ? value.length || undefined
                : value,
          ];
        }),
      );
    return { comparable, calculations };
  }
}

export class ApprovalRouteEvaluation {
  constructor(private readonly directory: ApprovalDirectory) {}

  evaluate(
    route: ApprovalRouteDefinition,
    applicant: Employee,
    values: Record<string, FieldValue | undefined>,
  ) {
    const applicantValues = {
      employee: applicant.userId,
      organization: applicant.organizationId,
      office: applicant.officeId,
      position: applicant.positionId,
    };
    const steps = route.steps.map((step) => {
      const conditions = step.conditions.map((condition) => {
        const { source } = condition;
        const value =
          source.kind === "field"
            ? values[source.id]
            : applicantValues[source.type];
        return {
          key: condition.key,
          value: value ?? null,
          matched: new ApprovalConditionEvaluation(condition).matches(value),
        };
      });
      const runs =
        !conditions.length ||
        (step.conditionJoin === "and"
          ? conditions.every(({ matched }) => matched)
          : conditions.some(({ matched }) => matched));
      const unique = new Map(
        runs
          ? step.approvers.flatMap((selection) =>
              this.directory
                .resolve(selection, applicant)
                .map((employee) => [employee.userId, employee] as const),
            )
          : [],
      );
      return {
        id: step.id,
        name: step.name,
        approval: step.approval,
        status: runs
          ? unique.size
            ? ("ready" as const)
            : ("unresolved" as const)
          : ("skipped" as const),
        error: runs && !unique.size ? "有効な承認者が見つかりません。" : null,
        conditions,
        approvers: [...unique.values()].map(({ userId, name }) => ({
          id: userId,
          name,
          isApplicant: userId === applicant.userId,
        })),
      };
    });
    return {
      steps,
      status: steps.some(({ status }) => status === "unresolved")
        ? ("blocked" as const)
        : steps.every(({ status }) => status === "skipped")
          ? ("automatic" as const)
          : ("ready" as const),
    };
  }
}
