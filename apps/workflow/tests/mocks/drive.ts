import { afterEach, vi } from "vitest";

function iterator<T>(values: T[]) {
  let index = 0;
  return {
    hasNext: () => index < values.length,
    next: () => values[index++],
  };
}

class MemoryFile {
  readonly id = Utilities.getUuid();
  private description = "";
  private trashed = false;
  constructor(
    private readonly folder: MemoryFolder,
    private readonly blob: GoogleAppsScript.Base.Blob,
    private readonly onTrash: (id: string) => void,
  ) {}

  getId() {
    return this.id;
  }
  getName() {
    return this.blob.getName();
  }
  getMimeType() {
    return this.blob.getContentType();
  }
  getSize() {
    return this.blob.getBytes().length;
  }
  getDateCreated() {
    return new Date("2026-01-02T03:00:00Z");
  }
  getBlob() {
    return this.blob;
  }
  getParents() {
    return iterator([this.folder]);
  }
  getDescription() {
    return this.description;
  }
  setDescription(description: string) {
    this.description = description;
  }
  isTrashed() {
    return this.trashed;
  }
  setTrashed(value: boolean) {
    this.onTrash(this.id);
    this.trashed = value;
  }
}

class MemoryFolder {
  private readonly folders = new Map<string, MemoryFolder>();
  constructor(
    readonly id: string,
    private readonly files: Map<string, MemoryFile>,
    private readonly onTrash: (id: string) => void,
  ) {}

  getId() {
    return this.id;
  }
  getFoldersByName(name: string) {
    const folder = this.folders.get(name);
    return iterator(folder ? [folder] : []);
  }
  createFolder(name: string) {
    const folder = new MemoryFolder(name, this.files, this.onTrash);
    this.folders.set(name, folder);
    return folder;
  }
  createFile(blob: GoogleAppsScript.Base.Blob) {
    const file = new MemoryFile(this, blob, this.onTrash);
    this.files.set(file.id, file);
    return file;
  }
}

const originalDrive = globalThis.DriveApp;

export function installDrive() {
  const files = new Map<string, MemoryFile>();
  const trash = vi.fn<(id: string) => void>();
  const root = new MemoryFolder("request-attachments", files, trash);
  PropertiesService.getScriptProperties().setProperty(
    "WORKFLOW_REQUEST_ATTACHMENTS_FOLDER_ID",
    root.id,
  );
  vi.stubGlobal("DriveApp", {
    getFolderById: (id: string) => {
      if (id !== root.id) throw new Error("Missing folder");
      return root;
    },
    getFileById: (id: string) => {
      const file = files.get(id);
      if (!file) throw new Error("Missing file");
      return file;
    },
  });
  return { files, trash };
}

afterEach(() => {
  vi.stubGlobal("DriveApp", originalDrive);
  PropertiesService.getScriptProperties().deleteProperty(
    "WORKFLOW_REQUEST_ATTACHMENTS_FOLDER_ID",
  );
});
