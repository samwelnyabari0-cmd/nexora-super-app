import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallSession, type CallInvite } from "./CallSession";

const mocks = vi.hoisted(() => ({
  getUserMedia: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    functions: { invoke: mocks.invoke },
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
  },
}));

const incomingCall: CallInvite = {
  id: "call-1",
  caller: "caller-1",
  callee: "recipient-1",
  kind: "audio",
  status: "ringing",
  callee_peer_id: null,
};

class MockRTCPeerConnection {
  ontrack: ((event: unknown) => void) | null = null;
  onicecandidate: ((event: unknown) => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  iceConnectionState = "new";
  connectionState = "new";
  localDescription: { type: string; sdp: string; toJSON: () => { type: string; sdp: string } } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  addTrack = vi.fn();
  close = vi.fn();
  createOffer = vi.fn().mockResolvedValue({ type: "offer", sdp: "offer-sdp" });
  createAnswer = vi.fn().mockResolvedValue({ type: "answer", sdp: "answer-sdp" });
  setLocalDescription = vi.fn(async (description: { type: string; sdp: string }) => {
    this.localDescription = { ...description, toJSON: () => description };
  });
  setRemoteDescription = vi.fn(async (description: { type: string; sdp: string }) => {
    this.remoteDescription = description;
  });
  addIceCandidate = vi.fn().mockResolvedValue(undefined);
}

function makeChannel() {
  const channel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn((callback: (status: string) => void) => {
      queueMicrotask(() => callback("SUBSCRIBED"));
      return channel;
    }),
    send: mocks.send,
  };
  return channel;
}

describe("CallSession native WebRTC", () => {
  let previousMediaDevices: MediaDevices | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("RTCPeerConnection", MockRTCPeerConnection);
    mocks.rpc.mockResolvedValue({ data: { status: "accepted" }, error: null });
    mocks.invoke.mockResolvedValue({
      data: { iceServers: [{ urls: ["turn:relay.example.test:3478"], username: "test-user", credential: "test-credential" }] },
      error: null,
    });
    mocks.send.mockResolvedValue("ok");
    mocks.removeChannel.mockResolvedValue("ok");
    mocks.channel.mockImplementation(() => makeChannel());
    previousMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: mocks.getUserMedia },
    });
    const audioTrack = { stop: vi.fn(), enabled: true };
    const videoTrack = { stop: vi.fn(), enabled: true };
    mocks.getUserMedia.mockResolvedValue({
      getTracks: () => [audioTrack, videoTrack],
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [videoTrack],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousMediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: previousMediaDevices,
      });
    }
  });

  it("does not request microphone access before the recipient accepts", () => {
    render(<CallSession invite={incomingCall} userId="recipient-1" other={{ id: "caller-1", display_name: "Caller", handle: "caller" }} />);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("requests microphone access only after accepting an incoming audio call", async () => {
    render(<CallSession invite={incomingCall} userId="recipient-1" other={{ id: "caller-1", display_name: "Caller", handle: "caller" }} />);
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));

    await waitFor(() => {
      expect(mocks.getUserMedia).toHaveBeenCalledTimes(1);
      expect(mocks.getUserMedia).toHaveBeenCalledWith({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      expect(mocks.rpc).toHaveBeenCalledWith("respond_to_call", {
        p_call_id: "call-1",
        p_action: "accept",
        p_peer_id: "webrtc-v1",
      });
    });
  });

  it("requests camera and microphone only after accepting an incoming video call", async () => {
    render(<CallSession invite={{ ...incomingCall, kind: "video" }} userId="recipient-1" other={{ id: "caller-1", display_name: "Caller", handle: "caller" }} />);
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));

    await waitFor(() => {
      expect(mocks.getUserMedia).toHaveBeenCalledWith({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: { facingMode: "user" },
      });
    });
  });

  it("joins a private call channel before accepting the invitation", async () => {
    render(<CallSession invite={incomingCall} userId="recipient-1" other={{ id: "caller-1", display_name: "Caller", handle: "caller" }} />);
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));

    await waitFor(() => expect(mocks.channel).toHaveBeenCalledWith("call:call-1", {
      config: { private: true, broadcast: { ack: true, self: false } },
    }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("respond_to_call", expect.objectContaining({
      p_call_id: "call-1",
      p_action: "accept",
      p_peer_id: "webrtc-v1",
    })));
  });

  it("creates and broadcasts a WebRTC offer from the caller after the recipient accepts", async () => {
    render(<CallSession invite={{ ...incomingCall, status: "accepted", callee_peer_id: "webrtc-v1" }} userId="caller-1" other={{ id: "recipient-1", display_name: "Recipient", handle: "recipient" }} />);

    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      type: "broadcast",
      event: "signal",
      payload: expect.objectContaining({ call_id: "call-1", sender_id: "caller-1", type: "offer" }),
    })));
  });
});
