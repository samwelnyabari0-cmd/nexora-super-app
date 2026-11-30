import { createFileRoute } from "@tanstack/react-router";
import { handleDarajaB2cCallback } from "@/lib/daraja-callback.server";

export const Route = createFileRoute("/api/mpesa/b2c/timeout/$token")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        handleDarajaB2cCallback(request, params.token, "timeout"),
    },
  },
});
