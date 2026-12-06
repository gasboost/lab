import type { RequestFiles } from "../application/requests";
import { RequestError } from "../domain/Request";

const rootProperty = "WORKFLOW_REQUEST_ATTACHMENTS_FOLDER_ID";

export class AppsScriptRequestFiles implements RequestFiles {
  folder(id: string, create: boolean) {
    const rootId =
      PropertiesService.getScriptProperties().getProperty(rootProperty);
    if (!rootId)
      throw new RequestError(
        "REQUEST_FILES_UNAVAILABLE",
        "申請添付用の保存先が設定されていません。",
      );
    const root = DriveApp.getFolderById(rootId);
    const children = root.getFoldersByName(id);
    return children.hasNext()
      ? children.next()
      : create
        ? root.createFolder(id)
        : null;
  }

  upload(
    id: string,
    actor: string,
    formId: string,
    applicantId: string,
    input: { name: string; type: string; content: string },
  ) {
    const folder = this.folder(id, true);
    if (!folder) throw new Error("Request attachment folder unavailable.");
    const bytes = Utilities.base64Decode(input.content);
    const file = folder.createFile(
      Utilities.newBlob(
        bytes,
        input.type || "application/octet-stream",
        input.name,
      ),
    );
    file.setDescription(JSON.stringify({ actor, formId, applicantId }));
    return {
      id: file.getId(),
      name: file.getName(),
      type: file.getMimeType(),
      size: file.getSize(),
      uploadedAt: file.getDateCreated().toISOString(),
      uploadedBy: actor,
    };
  }

  inspect(
    requestId: string,
    fileId: string,
    formId: string,
    applicantId: string,
    actor: string,
  ) {
    const file = this.get(requestId, fileId);
    if (!file) return null;
    const metadata = JSON.parse(file.getDescription() || "{}");
    if (
      metadata.actor !== actor ||
      metadata.formId !== formId ||
      metadata.applicantId !== applicantId
    )
      return null;
    return {
      id: fileId,
      name: file.getName(),
      type: file.getMimeType(),
      size: file.getSize(),
      uploadedAt: file.getDateCreated().toISOString(),
      uploadedBy: actor,
    };
  }

  get(requestId: string, fileId: string) {
    const folder = this.folder(requestId, false);
    if (!folder) return null;
    let file: GoogleAppsScript.Drive.File;
    try {
      file = DriveApp.getFileById(fileId);
    } catch {
      return null;
    }
    if (file.isTrashed()) return null;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === folder.getId()) return file;
    }
    return null;
  }

  download(requestId: string, fileId: string) {
    const file = this.get(requestId, fileId);
    if (!file)
      throw new RequestError(
        "REQUEST_FILE_NOT_FOUND",
        "添付ファイルが見つかりません。",
      );
    return Utilities.base64Encode(file.getBlob().getBytes());
  }

  remove(requestId: string, fileId: string) {
    this.get(requestId, fileId)?.setTrashed(true);
  }
}
