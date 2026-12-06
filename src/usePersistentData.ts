import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { createPersistentStore } from "./persistentStore";

export function usePersistentData<T>(key: string, initial: T, parse: (text: string) => T) {
  const [data, render] = useState(initial);
  const ref = useRef(initial);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const recoveringRef = useRef(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const revision = useRef(0);
  const store = useRef(createPersistentStore(AsyncStorage, key, parse)).current;

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await store.load() ?? initial;
      ref.current = next;
      render(next);
      readyRef.current = true;
      setReady(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "저장된 기록을 불러오지 못했습니다.");
    }
  }, [store, initial]);
  useEffect(() => { void load(); }, [load]);

  const commit = useCallback(async (update: SetStateAction<T>) => {
    if (recoveringRef.current) throw new Error("기록 복원이 끝난 뒤 다시 시도해주세요.");
    if (!readyRef.current) throw new Error("저장된 기록을 먼저 복원해주세요.");
    const next = typeof update === "function" ? (update as (current: T) => T)(ref.current) : update;
    const version = ++revision.current;
    ref.current = next;
    render(next);
    setSaving(true);
    try {
      await store.save(next);
      if (version === revision.current) setError("");
      return next;
    } catch (cause) {
      setError("기록을 저장하지 못했습니다. 저장 재시도를 눌러주세요.");
      throw cause;
    } finally {
      if (version === revision.current) setSaving(false);
    }
  }, [store]);

  const setData = useCallback((update: SetStateAction<T>) => { void commit(update).catch(() => undefined); }, [commit]);
  const retrySave = useCallback(() => commit((current) => current), [commit]);
  const recover = useCallback(async (replacement?: T) => {
    if (recoveringRef.current) throw new Error("기록을 복원 중입니다.");
    recoveringRef.current = true;
    try {
      const next = await store.recover(replacement);
      ref.current = next;
      render(next);
      readyRef.current = true;
      setReady(true);
      setError("");
    } finally {
      recoveringRef.current = false;
    }
  }, [store]);

  return { data, ref, setData, commit, ready, error, saving, load, retrySave, recover, previewPrevious: store.previewPrevious };
}
