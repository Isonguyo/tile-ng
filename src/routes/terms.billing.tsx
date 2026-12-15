import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/terms/billing")({
  beforeLoad: () => {
    throw redirect({ to: "/billing-terms" });
  },
});
