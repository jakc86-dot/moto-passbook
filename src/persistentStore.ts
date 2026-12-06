type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };

export function createPersistentStore<T>(storage: Storage, key: string, parse: (text: string) => T) {
  let loaded = false;
  let previous: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const load = async () => {
    const raw = await storage.getItem(key);
    const data = raw === null ? null : parse(raw);
    previous = raw;
    loaded = true;
    return data;
  };

  const save = (data: T) => {
    if (!loaded) return Promise.reject(new Error("기록을 먼저 불러와야 합니다."));
    const raw = JSON.stringify(data);
    parse(raw);
    const write = queue.catch(() => undefined).then(async () => {
      // Keep the last durable version before replacing it; never back up an unreadable file.
      await storage.setItem(`${key}-backup`, previous ?? raw);
      await storage.setItem(key, raw);
      previous = raw;
    });
    queue = write;
    return write;
  };

  const recover = (replacement?: T) => {
    const recovery = queue.catch(() => undefined).then(async () => {
      const raw = replacement === undefined ? await storage.getItem(`${key}-backup`) : JSON.stringify(replacement);
      if (raw === null) throw new Error("이 기기에 복원할 이전 기록이 없습니다.");
      const next = parse(raw);
      // Preserve the unreadable/current file for diagnosis instead of silently destroying it.
      const original = await storage.getItem(key);
      if (original !== null) await storage.setItem(`${key}-recovery-original`, original);
      await storage.setItem(key, raw);
      previous = raw;
      loaded = true;
      return next;
    });
    queue = recovery;
    return recovery;
  };

  const previewPrevious = async () => {
    await queue.catch(() => undefined);
    const raw = await storage.getItem(`${key}-backup`);
    if (raw === null) throw new Error("이 기기에 복원할 이전 기록이 없습니다.");
    return parse(raw);
  };

  return { load, save, recover, previewPrevious };
}
