export type OrganizationType = "department" | "section";

export class Organization {
  constructor(
    readonly id: string,
    private currentName: string,
    readonly type: OrganizationType,
    readonly parentId: string | null,
    private currentManagerUserId: string,
    private currentStatus: "active" | "retired" = "active",
  ) {
    if ((type === "department") !== (parentId === null)) {
      throw new Error("部は親を持たず、課には親が必要です。");
    }
    if (!currentManagerUserId) throw new Error("責任者が必要です。");
  }

  get name() {
    return this.currentName;
  }
  get managerUserId() {
    return this.currentManagerUserId;
  }
  get status() {
    return this.currentStatus;
  }

  includes(organization: Organization) {
    return (
      this.id === organization.id ||
      (this.type === "department" && this.id === organization.parentId)
    );
  }

  rename(name: string) {
    this.currentName = name;
  }

  changeManager(managerUserId: string) {
    if (this.status !== "active" || !managerUserId) {
      throw new Error("有効な組織には責任者が必要です。");
    }
    this.currentManagerUserId = managerUserId;
  }

  retire() {
    this.currentStatus = "retired";
  }
}
