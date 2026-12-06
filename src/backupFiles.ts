import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { MAX_BACKUP_BYTES } from "./dataSafety";

export async function readBackupFile() {
  const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain"], copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (asset.size && asset.size > MAX_BACKUP_BYTES) throw new Error("백업 파일은 10 MB 이하만 복원할 수 있습니다.");
  const file = new File(asset.uri);
  if (file.size > MAX_BACKUP_BYTES) throw new Error("백업 파일이 너무 큽니다.");
  return file.text();
}

export async function shareBackupFile(contents: string) {
  if (!await Sharing.isAvailableAsync()) throw new Error("이 기기에서 파일 공유를 사용할 수 없습니다.");
  const file = new File(Paths.cache, `moto-passbook-${Date.now()}.json`);
  file.write(contents);
  try {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "기록 백업" });
  } finally {
    if (file.exists) file.delete();
  }
}
