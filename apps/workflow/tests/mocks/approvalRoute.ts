import { afterEach } from "vitest";
import { Employee } from "../../src/backend/domain/Employee";
import { Office } from "../../src/backend/domain/Office";
import { Organization } from "../../src/backend/domain/Organization";
import { Position } from "../../src/backend/domain/Position";
import { approvalRouteTable } from "../../src/backend/infrastructure/approvalRouteTable";
import { employeeTable } from "../../src/backend/infrastructure/employeeTable";
import { officeTable } from "../../src/backend/infrastructure/officeTable";
import { organizationTable } from "../../src/backend/infrastructure/organizationTable";
import { positionTable } from "../../src/backend/infrastructure/positionTable";
import { requestFormTable } from "../../src/backend/infrastructure/requestFormTable";
import { db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import type { AppType } from "../../src/backend/main";
import app from "../../src/backend/main";
import type { ApprovalStep, Approver } from "../../src/shared/approvalRoute";
import type {
  ChildField,
  RequestFormDefinition,
} from "../../src/shared/requestForm";

export const id = () => Utilities.getUuid();
type Procedure = keyof AppType;
type Metadata = Parameters<typeof app.dispatch>[2];

export async function dispatch<K extends Procedure>(
  rpc: K,
  input: AppType[K]["input"],
  metadata: Metadata,
): Promise<AppType[K]["result"]> {
  const result = await app.dispatch(rpc, input, metadata);
  return JSON.parse(result.contents);
}

export function field(
  type: ChildField["type"],
  label: string,
  settings: Partial<ChildField> = {},
): ChildField {
  return {
    id: id(),
    label,
    type,
    description: "",
    required: false,
    ...settings,
  };
}

export function step(
  name: string,
  approvers: Approver[],
  settings: Partial<ApprovalStep> = {},
): ApprovalStep {
  return {
    id: id(),
    name,
    description: "",
    approval: "and",
    approvers,
    conditionJoin: "and",
    conditions: [],
    ...settings,
  };
}

const records = {
  employees: [] as string[],
  organizations: [] as string[],
  offices: [] as string[],
  positions: [] as string[],
};

afterEach(() => {
  for (const { formId } of db.table(approvalRouteTable.name).find())
    db.table(approvalRouteTable.name).delete([formId]);
  for (const { id } of db.table(requestFormTable.name).find())
    db.table(requestFormTable.name).delete([id]);
  if (records.employees.length)
    db.table(employeeTable.name).delete(records.employees.splice(0));
  if (records.organizations.length)
    db.table(organizationTable.name).delete(records.organizations.splice(0));
  if (records.offices.length)
    db.table(officeTable.name).delete(records.offices.splice(0));
  if (records.positions.length)
    db.table(positionTable.name).delete(records.positions.splice(0));
});

export function expenseFixture() {
  const expense = field("integer", "金額");
  const units = field("integer", "件数", { initial: 1 });
  const total = field("calculation", "合計", {
    formula: { operation: "multiply", leftId: expense.id, rightId: units.id },
  });
  const definition: RequestFormDefinition = {
    name: "経費申請",
    fields: [expense, units, total],
  };

  const office = new Office(id(), "本社");
  const clerk = new Position(id(), "担当", false);
  const president = new Position(id(), "社長", true);
  const sales = new Organization(id(), "営業部", "department", null, id());
  const section = new Organization(id(), "営業課", "section", sales.id, id());
  const finance = new Organization(id(), "経理部", "department", null, id());

  function employee(
    name: string,
    organization: Organization,
    userId = id(),
    positionId = clerk.id,
    status: "active" | "retired" = "active",
  ) {
    return new Employee(
      userId,
      { name, employeeNumber: userId, email: `${userId}@example.test` },
      { officeId: office.id, organizationId: organization.id, positionId },
      status,
    );
  }
  const applicant = employee("申請者", section);
  const manager = employee("課長", section, section.managerUserId);
  const departmentManager = employee("部長", sales, sales.managerUserId);
  const accountant = employee("経理担当", finance, finance.managerUserId);
  const chief = employee("代表者", sales, id(), president.id);
  const inactive = employee("退職者", section, id(), clerk.id, "retired");
  return {
    expense,
    units,
    total,
    definition,
    office,
    clerk,
    president,
    sales,
    section,
    finance,
    applicant,
    manager,
    departmentManager,
    accountant,
    chief,
    inactive,
    employees: [
      applicant,
      manager,
      departmentManager,
      accountant,
      chief,
      inactive,
    ],
    route: {
      description: "経費承認",
      steps: [
        step("所属長", [{ key: id(), kind: "manager" }]),
        step("経理", [{ key: id(), kind: "organization", id: finance.id }]),
        step("社長", [{ key: id(), kind: "position", id: president.id }], {
          conditions: [
            {
              key: id(),
              source: { kind: "field", type: "calculation", id: total.id },
              operator: "gte",
              value: 100000,
            },
          ],
        }),
      ],
    },
  };
}

export function saveExpenseFixture(fixture: ReturnType<typeof expenseFixture>) {
  for (const employee of fixture.employees) {
    container.resolve("employeeRepository").save(employee);
    records.employees.push(employee.userId);
  }
  for (const organization of [
    fixture.sales,
    fixture.section,
    fixture.finance,
  ]) {
    container.resolve("organizationRepository").save(organization);
    records.organizations.push(organization.id);
  }
  for (const position of [fixture.clerk, fixture.president]) {
    container.resolve("positionRepository").save(position);
    records.positions.push(position.id);
  }
  container.resolve("officeRepository").save(fixture.office);
  records.offices.push(fixture.office.id);
}
