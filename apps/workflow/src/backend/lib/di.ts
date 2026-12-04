import { asFunction, asValue, createContainer, InjectionMode } from "awilix";
import {
  ApprovalRoutePublication,
  type ApprovalRouteRepository,
  ApprovalRoutes,
  CreateApprovalRoute,
  DeleteApprovalRoute,
  DuplicateApprovalRoute,
  EditApprovalRoute,
  GetApprovalRoute,
  ListApprovalRoutes,
  PreviewApprovalRoute,
  PublishApprovalRoute,
  RepublishApprovalRoute,
  RetireApprovalRoute,
  SimulateApprovalRoute,
} from "../application/approvalRoutes";
import {
  CreateEmployee,
  type EmployeeAccounts,
  type EmployeeRepository,
  ListEmployees,
  RetireEmployee,
  TransferEmployee,
  TransferPresidentPosition,
  UpdateEmployee,
} from "../application/employees";
import {
  CreateOffice,
  ListOffices,
  type OfficeRepository,
  RenameOffice,
  RetireOffice,
} from "../application/offices";
import {
  ChangeOrganizationManager,
  CreateOrganization,
  ListOrganizations,
  type OrganizationRepository,
  RenameOrganization,
  RetireOrganization,
} from "../application/organizations";
import {
  CreatePosition,
  ListPositions,
  type PositionRepository,
  RenamePosition,
  RetirePosition,
} from "../application/positions";
import {
  CreateRequestForm,
  DeleteRequestForm,
  DuplicateRequestForm,
  EditRequestForm,
  GetRequestForm,
  ListRequestForms,
  PreviewRequestForm,
  PublishRequestForm,
  RepublishRequestForm,
  RequestFormPublication,
  RequestForms,
  RetireRequestForm,
} from "../application/requestForms";
import {
  Staffing,
  StaffingError,
  type Transaction,
} from "../application/Staffing";
import { AppsScriptEmployeeAccounts } from "../infrastructure/AppsScriptEmployeeAccounts";
import { SheetApprovalRouteRepository } from "../infrastructure/SheetApprovalRouteRepository";
import { SheetEmployeeRepository } from "../infrastructure/SheetEmployeeRepository";
import { SheetOfficeRepository } from "../infrastructure/SheetOfficeRepository";
import { SheetOrganizationRepository } from "../infrastructure/SheetOrganizationRepository";
import { SheetPositionRepository } from "../infrastructure/SheetPositionRepository";
import { SheetRequestFormRepository } from "../infrastructure/SheetRequestFormRepository";
import { SheetRequestFormWrites } from "../infrastructure/SheetRequestFormWrites";
import { auth, authorizationServices, repository } from "./auth";
import { type DB, db } from "./db";

type Dependencies = {
  approvalRouteRepository: ApprovalRouteRepository;
  approvalRoutes: ApprovalRoutes;
  approvalRoutePublication: ApprovalRoutePublication;
  listApprovalRoutes: ListApprovalRoutes;
  getApprovalRoute: GetApprovalRoute;
  createApprovalRoute: CreateApprovalRoute;
  editApprovalRoute: EditApprovalRoute;
  duplicateApprovalRoute: DuplicateApprovalRoute;
  publishApprovalRoute: PublishApprovalRoute;
  retireApprovalRoute: RetireApprovalRoute;
  republishApprovalRoute: RepublishApprovalRoute;
  deleteApprovalRoute: DeleteApprovalRoute;
  previewApprovalRoute: PreviewApprovalRoute;
  simulateApprovalRoute: SimulateApprovalRoute;

  db: DB;
  authorizationServices: typeof authorizationServices;
  employeeRepository: EmployeeRepository;
  organizationRepository: OrganizationRepository;
  staffing: Staffing;
  employeeAccounts: EmployeeAccounts;
  staffingTransaction: Transaction;
  listOrganizations: ListOrganizations;
  createOrganization: CreateOrganization;
  renameOrganization: RenameOrganization;
  changeOrganizationManager: ChangeOrganizationManager;
  retireOrganization: RetireOrganization;
  listEmployees: ListEmployees;
  createEmployee: CreateEmployee;
  updateEmployee: UpdateEmployee;
  transferEmployee: TransferEmployee;
  retireEmployee: RetireEmployee;
  transferPresidentPosition: TransferPresidentPosition;

  officeRepository: OfficeRepository;
  listOffices: ListOffices;
  createOffice: CreateOffice;
  renameOffice: RenameOffice;
  retireOffice: RetireOffice;
  requestForms: RequestForms;
  previewRequestForm: PreviewRequestForm;
  listRequestForms: ListRequestForms;
  getRequestForm: GetRequestForm;
  createRequestForm: CreateRequestForm;
  editRequestForm: EditRequestForm;
  duplicateRequestForm: DuplicateRequestForm;
  publishRequestForm: PublishRequestForm;
  republishRequestForm: RepublishRequestForm;
  requestFormPublication: RequestFormPublication;
  retireRequestForm: RetireRequestForm;
  deleteRequestForm: DeleteRequestForm;
  positionRepository: PositionRepository;
  listPositions: ListPositions;
  createPosition: CreatePosition;
  renamePosition: RenamePosition;
  retirePosition: RetirePosition;
};

export const container = createContainer<Dependencies>({
  injectionMode: InjectionMode.PROXY,
});

container.register({
  approvalRouteRepository: asFunction(
    ({ db }: Dependencies) => new SheetApprovalRouteRepository(db),
  ).scoped(),
  approvalRoutes: asFunction(
    ({
      approvalRouteRepository,
      requestForms,
      employeeRepository,
      organizationRepository,
      officeRepository,
      positionRepository,
    }: Dependencies) =>
      new ApprovalRoutes(
        approvalRouteRepository,
        requestForms,
        employeeRepository,
        organizationRepository,
        officeRepository,
        positionRepository,
      ),
  ).scoped(),
  approvalRoutePublication: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new ApprovalRoutePublication(approvalRoutes),
  ).scoped(),
  listApprovalRoutes: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new ListApprovalRoutes(approvalRoutes),
  ).scoped(),
  getApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) => new GetApprovalRoute(approvalRoutes),
  ).scoped(),
  createApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new CreateApprovalRoute(approvalRoutes),
  ).scoped(),
  editApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) => new EditApprovalRoute(approvalRoutes),
  ).scoped(),
  duplicateApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new DuplicateApprovalRoute(approvalRoutes),
  ).scoped(),
  publishApprovalRoute: asFunction(
    ({ approvalRoutePublication }: Dependencies) =>
      new PublishApprovalRoute(approvalRoutePublication),
  ).scoped(),
  retireApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new RetireApprovalRoute(approvalRoutes),
  ).scoped(),
  republishApprovalRoute: asFunction(
    ({ approvalRoutePublication }: Dependencies) =>
      new RepublishApprovalRoute(approvalRoutePublication),
  ).scoped(),
  deleteApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new DeleteApprovalRoute(approvalRoutes),
  ).scoped(),
  previewApprovalRoute: asFunction(
    ({ approvalRoutes }: Dependencies) =>
      new PreviewApprovalRoute(approvalRoutes),
  ).scoped(),
  simulateApprovalRoute: asFunction(
    ({ approvalRoutes, previewRequestForm }: Dependencies) =>
      new SimulateApprovalRoute(approvalRoutes, previewRequestForm),
  ).scoped(),

  previewRequestForm: asFunction(
    ({
      employeeRepository,
      organizationRepository,
      officeRepository,
      positionRepository,
    }: Dependencies) =>
      new PreviewRequestForm(
        employeeRepository,
        organizationRepository,
        officeRepository,
        positionRepository,
        () =>
          Utilities.formatDate(
            new Date(),
            Session.getScriptTimeZone(),
            "yyyy-MM-dd",
          ),
      ),
  ).scoped(),
  requestForms: asFunction(
    ({ db, employeeRepository }: Dependencies) =>
      new RequestForms(
        new SheetRequestFormRepository(db),
        () => Utilities.getUuid(),
        new SheetRequestFormWrites(db, employeeRepository),
      ),
  ).scoped(),
  listRequestForms: asFunction(
    ({ requestForms, positionRepository }: Dependencies) =>
      new ListRequestForms(requestForms, positionRepository),
  ).scoped(),
  getRequestForm: asFunction(
    ({ requestForms }: Dependencies) => new GetRequestForm(requestForms),
  ).scoped(),
  createRequestForm: asFunction(
    ({ requestForms }: Dependencies) => new CreateRequestForm(requestForms),
  ).scoped(),
  editRequestForm: asFunction(
    ({ requestForms }: Dependencies) => new EditRequestForm(requestForms),
  ).scoped(),
  duplicateRequestForm: asFunction(
    ({ requestForms }: Dependencies) => new DuplicateRequestForm(requestForms),
  ).scoped(),
  requestFormPublication: asFunction(
    ({
      approvalRouteRepository,
      requestForms,
      employeeRepository,
      organizationRepository,
      officeRepository,
      positionRepository,
    }: Dependencies) =>
      new RequestFormPublication(
        requestForms,
        employeeRepository,
        organizationRepository,
        officeRepository,
        positionRepository,
        approvalRouteRepository,
      ),
  ).scoped(),
  publishRequestForm: asFunction(
    ({ requestFormPublication }: Dependencies) =>
      new PublishRequestForm(requestFormPublication),
  ).scoped(),
  republishRequestForm: asFunction(
    ({ requestFormPublication }: Dependencies) =>
      new RepublishRequestForm(requestFormPublication),
  ).scoped(),
  retireRequestForm: asFunction(
    ({ requestForms }: Dependencies) => new RetireRequestForm(requestForms),
  ).scoped(),
  deleteRequestForm: asFunction(
    ({ requestForms, approvalRouteRepository }: Dependencies) =>
      new DeleteRequestForm(requestForms, approvalRouteRepository),
  ).scoped(),
  db: asValue(db),
  authorizationServices: asValue(authorizationServices),
  employeeAccounts: asFunction(
    () =>
      new AppsScriptEmployeeAccounts(
        (input) => auth.registration.appsScript(input),
        repository,
      ),
  ).singleton(),
  employeeRepository: asFunction(
    ({ db }: Dependencies) => new SheetEmployeeRepository(db),
  ).scoped(),
  organizationRepository: asFunction(
    ({ db }: Dependencies) => new SheetOrganizationRepository(db),
  ).scoped(),
  staffing: asFunction(
    ({
      organizationRepository,
      employeeRepository,
      officeRepository,
      positionRepository,
    }: Dependencies) =>
      new Staffing(
        organizationRepository,
        employeeRepository,
        officeRepository,
        positionRepository,
      ),
  ).scoped(),
  staffingTransaction: asFunction(
    ({ db, employeeRepository }: Dependencies): Transaction =>
      (actorId, work) =>
        db.transaction(() => {
          if (
            actorId &&
            employeeRepository
              .find({ userId: actorId })
              .some(({ status }) => status === "retired")
          ) {
            throw new StaffingError(
              "FORBIDDEN",
              "退職済みの社員は管理操作を行えません。",
            );
          }
          return work();
        }),
  ).singleton(),
  listOrganizations: asFunction(
    ({ organizationRepository, employeeRepository, staffing }: Dependencies) =>
      new ListOrganizations(
        organizationRepository,
        employeeRepository,
        staffing,
      ),
  ).scoped(),
  createOrganization: asFunction(
    ({
      organizationRepository,
      employeeRepository,
      staffing,
      employeeAccounts,
      staffingTransaction,
    }: Dependencies) =>
      new CreateOrganization(
        organizationRepository,
        employeeRepository,
        staffing,
        employeeAccounts,
        () => Utilities.getUuid(),
        staffingTransaction,
      ),
  ).singleton(),
  renameOrganization: asFunction(
    ({ organizationRepository, staffingTransaction }: Dependencies) =>
      new RenameOrganization(organizationRepository, staffingTransaction),
  ).singleton(),
  changeOrganizationManager: asFunction(
    ({
      organizationRepository,
      employeeRepository,
      staffing,
      staffingTransaction,
    }: Dependencies) =>
      new ChangeOrganizationManager(
        organizationRepository,
        employeeRepository,
        staffing,
        staffingTransaction,
      ),
  ).singleton(),
  retireOrganization: asFunction(
    ({
      organizationRepository,
      employeeRepository,
      staffing,
      staffingTransaction,
    }: Dependencies) =>
      new RetireOrganization(
        organizationRepository,
        employeeRepository,
        staffing,
        staffingTransaction,
      ),
  ).singleton(),
  listEmployees: asFunction(
    ({ employeeRepository, organizationRepository, staffing }: Dependencies) =>
      new ListEmployees(employeeRepository, organizationRepository, staffing),
  ).scoped(),
  createEmployee: asFunction(
    ({
      employeeRepository,
      organizationRepository,
      staffing,
      employeeAccounts,
      staffingTransaction,
    }: Dependencies) =>
      new CreateEmployee(
        employeeRepository,
        organizationRepository,
        staffing,
        employeeAccounts,
        staffingTransaction,
      ),
  ).singleton(),
  updateEmployee: asFunction(
    ({ employeeRepository, staffing, staffingTransaction }: Dependencies) =>
      new UpdateEmployee(employeeRepository, staffing, staffingTransaction),
  ).singleton(),
  transferEmployee: asFunction(
    ({
      employeeRepository,
      organizationRepository,
      staffing,
      staffingTransaction,
    }: Dependencies) =>
      new TransferEmployee(
        employeeRepository,
        organizationRepository,
        staffing,
        staffingTransaction,
      ),
  ).singleton(),
  retireEmployee: asFunction(
    ({ employeeRepository, staffing, staffingTransaction }: Dependencies) =>
      new RetireEmployee(employeeRepository, staffing, staffingTransaction),
  ).singleton(),
  transferPresidentPosition: asFunction(
    ({
      employeeRepository,
      organizationRepository,
      staffing,
      positionRepository,
      staffingTransaction,
    }: Dependencies) =>
      new TransferPresidentPosition(
        employeeRepository,
        organizationRepository,
        staffing,
        positionRepository,
        staffingTransaction,
      ),
  ).singleton(),

  officeRepository: asFunction(
    ({ db }: Dependencies) => new SheetOfficeRepository(db),
  ).scoped(),
  listOffices: asFunction(
    ({ officeRepository }: Dependencies) => new ListOffices(officeRepository),
  ).singleton(),
  createOffice: asFunction(
    ({ officeRepository, staffingTransaction }: Dependencies) =>
      new CreateOffice(
        officeRepository,
        () => Utilities.getUuid(),
        staffingTransaction,
      ),
  ).singleton(),
  renameOffice: asFunction(
    ({ officeRepository, staffingTransaction }: Dependencies) =>
      new RenameOffice(officeRepository, staffingTransaction),
  ).singleton(),
  retireOffice: asFunction(
    ({
      officeRepository,
      staffingTransaction,
      employeeRepository,
    }: Dependencies) =>
      new RetireOffice(
        officeRepository,
        staffingTransaction,
        employeeRepository,
      ),
  ).singleton(),
  positionRepository: asFunction(
    ({ db }: Dependencies) => new SheetPositionRepository(db),
  ).scoped(),
  listPositions: asFunction(
    ({ positionRepository }: Dependencies) =>
      new ListPositions(positionRepository),
  ).singleton(),
  createPosition: asFunction(
    ({ positionRepository, staffingTransaction }: Dependencies) =>
      new CreatePosition(
        positionRepository,
        () => Utilities.getUuid(),
        staffingTransaction,
      ),
  ).singleton(),
  renamePosition: asFunction(
    ({ positionRepository, staffingTransaction }: Dependencies) =>
      new RenamePosition(positionRepository, staffingTransaction),
  ).singleton(),
  retirePosition: asFunction(
    ({
      positionRepository,
      staffingTransaction,
      employeeRepository,
    }: Dependencies) =>
      new RetirePosition(
        positionRepository,
        staffingTransaction,
        employeeRepository,
      ),
  ).singleton(),
});

export type DiContainer = typeof container;
