import { QueryClient } from "@tanstack/react-query";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        // Remount only fetches stale or explicitly invalidated queries.
        refetchOnMount: true,
      },
    },
  });
}

export const queryClient = createQueryClient();
