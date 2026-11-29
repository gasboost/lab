import { asFunction, asValue, createContainer, InjectionMode } from "awilix";
import {
  CreateOffice,
  ListOffices,
  type OfficeRepository,
  RenameOffice,
  RetireOffice,
} from "../application/offices";
import {
  CreatePosition,
  ListPositions,
  type PositionRepository,
  RenamePosition,
  RetirePosition,
} from "../application/positions";
import { SheetOfficeRepository } from "../infrastructure/SheetOfficeRepository";
import { SheetPositionRepository } from "../infrastructure/SheetPositionRepository";
import { type DB, db } from "./db";

type Dependencies = {
  db: DB;
  officeRepository: OfficeRepository;
  listOffices: ListOffices;
  createOffice: CreateOffice;
  renameOffice: RenameOffice;
  retireOffice: RetireOffice;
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
  db: asValue(db),
  officeRepository: asFunction(
    ({ db }: Dependencies) => new SheetOfficeRepository(db),
  ).singleton(),
  listOffices: asFunction(
    ({ officeRepository }: Dependencies) => new ListOffices(officeRepository),
  ).singleton(),
  createOffice: asFunction(
    ({ officeRepository }: Dependencies) =>
      new CreateOffice(officeRepository, () => Utilities.getUuid()),
  ).singleton(),
  renameOffice: asFunction(
    ({ officeRepository, db }: Dependencies) =>
      new RenameOffice(officeRepository, (work) => db.transaction(work)),
  ).singleton(),
  retireOffice: asFunction(
    ({ officeRepository, db }: Dependencies) =>
      new RetireOffice(officeRepository, (work) => db.transaction(work)),
  ).singleton(),
  positionRepository: asFunction(
    ({ db }: Dependencies) => new SheetPositionRepository(db),
  ).singleton(),
  listPositions: asFunction(
    ({ positionRepository }: Dependencies) =>
      new ListPositions(positionRepository),
  ).singleton(),
  createPosition: asFunction(
    ({ positionRepository, db }: Dependencies) =>
      new CreatePosition(
        positionRepository,
        () => Utilities.getUuid(),
        (work) => db.transaction(work),
      ),
  ).singleton(),
  renamePosition: asFunction(
    ({ positionRepository, db }: Dependencies) =>
      new RenamePosition(positionRepository, (work) => db.transaction(work)),
  ).singleton(),
  retirePosition: asFunction(
    ({ positionRepository, db }: Dependencies) =>
      new RetirePosition(positionRepository, (work) => db.transaction(work)),
  ).singleton(),
});

export type DiContainer = typeof container;
