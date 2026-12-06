import * as Crypto from "expo-crypto";

const baseUrl = (process.env.EXPO_PUBLIC_HANDOVER_API_URL ?? "").trim().replace(/\/+$/, "");
export const handoverConfigured = Boolean(baseUrl);
export const newAccessToken = () => `${Crypto.randomUUID()}${Crypto.randomUUID()}`.replace(/-/g, "");

export type HandoverResponse<T> = {
  code: string;
  status: "waiting" | "buyer_requested" | "seller_approved" | "completed" | "expired";
  createdAt: string;
  expiresAt: string;
  data?: T;
};

export class HandoverError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(path: string, token: string, method = "GET", data?: unknown): Promise<HandoverResponse<T>> {
  if (!baseUrl) throw new Error("차량 인계 서비스 준비 중입니다.");
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" && !(__DEV__ && ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname))) {
    throw new Error("인계 서비스에 안전하게 연결할 수 없습니다.");
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const response = await fetch(`${baseUrl}/handovers${path}`, {
      method, signal: abort.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      ...(data === undefined ? {} : { body: JSON.stringify(data) })
    });
    const body = await response.json();
    if (!response.ok) throw new HandoverError(body.error ?? "인계 요청을 처리하지 못했습니다.", response.status);
    return body;
  } finally { clearTimeout(timer); }
}

export const handoverClient = {
  create: <T>(data: T, token: string) => request<T>("", token, "POST", { data }),
  get: <T>(code: string, token: string) => request<T>(`/${code}`, token),
  request: <T>(code: string, token: string) => request<T>(`/${code}/request`, token, "POST"),
  approve: <T>(code: string, token: string) => request<T>(`/${code}/approve`, token, "POST"),
  complete: <T>(code: string, token: string) => request<T>(`/${code}/complete`, token, "POST"),
  withdraw: (code: string, token: string) => request<never>(`/${code}/withdraw`, token, "POST"),
  cancel: (code: string, token: string) => request<never>(`/${code}`, token, "DELETE")
};
