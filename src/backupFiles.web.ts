import * as DocumentPicker from "expo-document-picker";
import { MAX_BACKUP_BYTES } from "./dataSafety";

export async function readBackupFile() {
  const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain"] });
  if (result.canceled) return null;
  const file = result.assets[0].file;
  if (!file) throw new Error("파일을 읽을 수 없습니다.");
  if (file.size > MAX_BACKUP_BYTES) throw new Error("백업 파일은 10 MB 이하만 복원할 수 있습니다.");
  return file.text();
}

export async function shareBackupFile(contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `moto-passbook-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
