"use client";
import { createContext, useContext, useCallback } from "react";
import type { TeamPermission } from "@/domain/teamPermissions";
type Workspace = { sellerId: string; permissions: TeamPermission[] };
const WorkspaceContext = createContext<Workspace | null>(null);
export const StoreWorkspaceProvider = WorkspaceContext.Provider;
export const useStoreWorkspace = () => useContext(WorkspaceContext);
export function useWorkspaceFetch() {
  const workspace = useStoreWorkspace();
  const sellerId = workspace?.sellerId;
  return useCallback(
    (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (sellerId) headers.set("x-routeflow-store", sellerId);
      return fetch(url, { cache: "no-store", ...init, headers });
    },
    [sellerId],
  );
}
export function useWorkspaceJson() {
  const request = useWorkspaceFetch();
  return useCallback(
    async <T,>(url: string, init?: RequestInit): Promise<T> => {
      const response = await request(url, init);
      const data = await response.json();
      if (!response.ok) throw Error(data.error?.message ?? "No se pudo completar la solicitud");
      return data;
    },
    [request],
  );
}
