import type { RequestReservation } from "../application/requests";

export class AppsScriptRequestReservation implements RequestReservation {
  allocate(formId: string, applicantId: string, actor: string) {
    const id = Utilities.getUuid();
    CacheService.getScriptCache().put(
      `request-draft:${id}`,
      JSON.stringify([formId, applicantId, actor]),
      21600,
    );
    return id;
  }

  matches(id: string, formId: string, applicantId: string, actor: string) {
    return (
      CacheService.getScriptCache().get(`request-draft:${id}`) ===
      JSON.stringify([formId, applicantId, actor])
    );
  }

  consume(id: string) {
    CacheService.getScriptCache().remove(`request-draft:${id}`);
  }
}
