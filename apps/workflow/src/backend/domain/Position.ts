export type PositionStatus = "active" | "retired";

export class Position {
  constructor(
    readonly id: string,
    private currentName: string,
    readonly isPresident: boolean,
    private currentStatus: PositionStatus = "active",
  ) {}

  get name() {
    return this.currentName;
  }

  get status() {
    return this.currentStatus;
  }

  get isActivePresident() {
    return this.isPresident && this.status === "active";
  }

  rename(name: string) {
    this.currentName = name;
  }

  retire() {
    this.currentStatus = "retired";
  }
}
