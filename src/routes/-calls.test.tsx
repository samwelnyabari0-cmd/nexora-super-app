import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CallsPage } from "./calls";

const mocks = vi.hoisted(() => ({ user: null as { id: string } | null, ready: true }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (_options: Record<string, unknown>) => ({
    useSearch: () => ({ invite: undefined }),
  }),
  Link: ({ children, to, ...props }: any) => <a href={String(to)} {...props}>{children}</a>,
}));

vi.mock("@/lib/session", () => ({
  useSession: () => ({ user: mocks.user, ready: mocks.ready }),
}));

vi.mock("@/components/nexora/ui", () => ({
  Panel: ({ children, className }: any) => <section className={className}>{children}</section>,
  Avatar: ({ name }: any) => <span>{name}</span>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({ children }: any) => <div>{children}</div>,
}));

describe("Calls Hub route", () => {
  beforeEach(() => {
    mocks.user = null;
    mocks.ready = true;
  });

  it("shows a loading state while the session is being resolved", () => {
    mocks.ready = false;
    render(<CallsPage />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
  });

  it("shows the Tools & Services navigation, sign-in prompt and Free plan for signed-out visitors", () => {
    render(<CallsPage />);

    expect(screen.getByRole("heading", { name: "NEXORA Calls" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tools & Services/i })).toHaveAttribute("href", "/hub");
    expect(screen.getByRole("link", { name: "Sign in to make calls" })).toHaveAttribute("href", "/auth");
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.getByText("Calling included")).toBeInTheDocument();
  });

  it("exposes the reference Calls header and quick actions for voice, video, group rooms and device checks", () => {
    render(<CallsPage />);

    expect(screen.getByRole("button", { name: /Voice Call/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Video Call/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Group Room \(Jitsi\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mic\/Cam Test/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Test Incoming/i })).toBeInTheDocument();
  });
});
