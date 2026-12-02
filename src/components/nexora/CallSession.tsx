import { useCallback, useEffect, useRef, useState } from "react";
import { PhoneCall, PhoneOff, Video, VideoOff, Mic, MicOff, SwitchCamera, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { nextCameraFacingMode, setMediaTracksEnabled, supportsCameraFacingMode } from "@/components/nexora/call-media";

type Person = { id: string; display_name: string | null; handle: string | null };
export type CallInvite = {
  id: string;
  caller: string;
  callee: string;
  kind: "audio" | "video";
  status: string;
  callee_peer_id: string | null;
  ring_expires_at?: string | null;
  created_at?: string;
};

type SignalType = "offer" | "answer" | "ice" | "hangup";
type CallSignal = { call_id: string; sender_id: string; type: SignalType; data?: RTCSessionDescriptionInit | RTCIceCandidateInit };

async function getPeerConfig(): Promise<RTCConfiguration> {
  const { data, error } = await supabase.functions.invoke("turn-credentials", { method: "POST" });
  if (error) throw new Error("Could not load secure call relay credentials. Check the Nexora TURN setup and try again.");
  if (!Array.isArray(data?.iceServers) || data.iceServers.length === 0) {
    throw new Error(data?.error || "No call relay servers were returned. Please try again.");
  }
  const hasRelay = data.iceServers.some((server: RTCIceServer) => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.some((url) => typeof url === "string" && (url.startsWith("turn:") || url.startsWith("turns:")));
  });
  if (!hasRelay) throw new Error("The relay service returned no TURN servers. Calls cannot connect reliably across mobile networks.");
  return {
    iceServers: [
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
      ...data.iceServers,
    ],
    iceTransportPolicy: "all",
    bundlePolicy: "max-bundle",
  };
}

function peerErrorMessage(error: unknown) {
  const detail = error && typeof error === "object"
    ? String((error as { message?: string; name?: string }).message || (error as { name?: string }).name || "")
    : "";
  const type = detail.toLowerCase();
  if (type.includes("notallowed") || type.includes("permission")) return "Allow microphone and camera access in your browser settings, then try again.";
  if (type.includes("notfound") || type.includes("devices")) return "This device could not find the requested microphone or camera.";
  if (type.includes("network") || type.includes("ice") || type.includes("failed")) return "The phones could not establish a media route. Check both connections and the TURN relay configuration.";
  return detail || "The call could not connect. Check both phones' internet connections and try again.";
}

const label = (p?: Person) => p?.display_name || (p?.handle ? "@" + p.handle : "NEXORA user");
const formatDuration = (seconds: number) =>
  String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");

function mediaFor(kind: "audio" | "video") {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser does not support secure microphone and camera access.");
  return navigator.mediaDevices.getUserMedia(kind === "video"
    ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: { facingMode: "user" } }
    : { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
}

export function CallSession({ invite, userId, other, onEnd }: { invite: CallInvite; userId: string; other?: Person; onEnd?: () => void }) {
  const isCaller = invite.caller === userId;
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [err, setErr] = useState("");
  const [muted, setMuted] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [ringSeconds, setRingSeconds] = useState(40);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [remoteEnded, setRemoteEnded] = useState(false);
  const [remoteReady, setRemoteReady] = useState(false);
  const mutedRef = useRef(false);
  const cameraOnRef = useRef(true);
  const endingRef = useRef(false);
  const startedRef = useRef(false);
  const local = useRef<HTMLVideoElement>(null);
  const remote = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peer = useRef<RTCPeerConnection | null>(null);
  const channel = useRef<any>(null);
  const mounted = useRef(true);
  const channelReady = useRef(false);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);
  const disconnectTimer = useRef<number | null>(null);
  const signalHandler = useRef<(signal: CallSignal) => void>(() => undefined);

  const cleanup = useCallback(() => {
    channelReady.current = false;
    const activeChannel = channel.current;
    channel.current = null;
    if (activeChannel) void supabase.removeChannel(activeChannel);
    const activePeer = peer.current;
    peer.current = null;
    if (activePeer) {
      activePeer.ontrack = null;
      activePeer.onicecandidate = null;
      activePeer.onconnectionstatechange = null;
      activePeer.oniceconnectionstatechange = null;
      activePeer.close();
    }
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    remoteStreamRef.current = null;
    pendingCandidates.current = [];
    if (disconnectTimer.current !== null) window.clearTimeout(disconnectTimer.current);
    disconnectTimer.current = null;
    if (local.current) local.current.srcObject = null;
    if (remote.current) remote.current.srcObject = null;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cleanup();
      if (!endingRef.current) void (supabase as any).rpc("end_call", { p_call_id: invite.id });
    };
  }, [cleanup, invite.id]);

  const attach = useCallback((localStream: MediaStream, remoteStream?: MediaStream) => {
    setMediaTracksEnabled(localStream.getAudioTracks(), !mutedRef.current);
    setMediaTracksEnabled(localStream.getVideoTracks(), cameraOnRef.current);
    if (local.current) local.current.srcObject = localStream;
    if (remoteStream) {
      remoteStreamRef.current = remoteStream;
      setRemoteReady(true);
      if (remote.current) remote.current.srcObject = remoteStream;
      if (remoteAudio.current) {
        remoteAudio.current.srcObject = remoteStream;
        void remoteAudio.current.play().then(() => {
          if (mounted.current) { setAudioBlocked(false); setErr(""); }
        }).catch(() => {
          if (mounted.current) { setAudioBlocked(true); setErr("Tap Enable call audio if you cannot hear the other person."); }
        });
      }
    }
  }, []);

  useEffect(() => {
    if (invite.status !== "accepted") return;
    if (local.current && stream.current) local.current.srcObject = stream.current;
    if (remoteStreamRef.current) {
      if (remote.current) remote.current.srcObject = remoteStreamRef.current;
      if (remoteAudio.current) {
        remoteAudio.current.srcObject = remoteStreamRef.current;
        void remoteAudio.current.play().then(() => {
          if (mounted.current) { setAudioBlocked(false); setErr(""); }
        }).catch(() => {
          if (mounted.current) setAudioBlocked(true);
        });
      }
    }
  }, [invite.status, invite.kind, remoteReady]);

  const sendSignal = useCallback(async (type: SignalType, data?: RTCSessionDescriptionInit | RTCIceCandidateInit) => {
    const activeChannel = channel.current;
    if (!activeChannel || !channelReady.current) throw new Error("Secure call signalling is not ready yet.");
    const result = await activeChannel.send({
      type: "broadcast",
      event: "signal",
      payload: { call_id: invite.id, sender_id: userId, type, data },
    });
    if (result !== "ok") throw new Error("The secure call signal could not be delivered.");
  }, [invite.id, userId]);

  const flushCandidates = useCallback(async () => {
    const activePeer = peer.current;
    if (!activePeer?.remoteDescription) return;
    const queued = pendingCandidates.current.splice(0);
    for (const candidate of queued) {
      try { await activePeer.addIceCandidate(new RTCIceCandidate(candidate)); }
      catch (error) { console.warn("NEXORA skipped an invalid ICE candidate:", error); }
    }
  }, []);

  const fail = useCallback((message: string) => {
    if (endingRef.current) return;
    endingRef.current = true;
    cleanup();
    if (mounted.current) {
      setConnected(false);
      setConnecting(false);
      setErr(message);
    }
    void (supabase as any).rpc("end_call", { p_call_id: invite.id });
  }, [cleanup, invite.id]);

  useEffect(() => {
    signalHandler.current = (signal: CallSignal) => {
    if (!mounted.current || signal.call_id !== invite.id || signal.sender_id === userId) return;
    const activePeer = peer.current;
    if (signal.type === "hangup") {
      endingRef.current = true;
      setRemoteEnded(true);
      setConnected(false);
      setConnecting(false);
      cleanup();
      onEnd?.();
      return;
    }
    if (!activePeer) return;
    void (async () => {
      try {
        if (signal.type === "offer" && !isCaller && signal.data) {
          await activePeer.setRemoteDescription(new RTCSessionDescription(signal.data as RTCSessionDescriptionInit));
          await flushCandidates();
          const answer = await activePeer.createAnswer();
          await activePeer.setLocalDescription(answer);
          await sendSignal("answer", activePeer.localDescription?.toJSON());
        } else if (signal.type === "answer" && isCaller && signal.data) {
          await activePeer.setRemoteDescription(new RTCSessionDescription(signal.data as RTCSessionDescriptionInit));
          await flushCandidates();
        } else if (signal.type === "ice" && signal.data) {
          const candidate = signal.data as RTCIceCandidateInit;
          if (activePeer.remoteDescription) await activePeer.addIceCandidate(new RTCIceCandidate(candidate));
          else pendingCandidates.current.push(candidate);
        }
      } catch (error) {
        fail(peerErrorMessage(error));
      }
    })();
    };
    return () => { signalHandler.current = () => undefined; };
  }, [cleanup, fail, flushCandidates, invite.id, isCaller, onEnd, sendSignal, userId]);

  const createConnection = useCallback(async (localStream: MediaStream, initiator: boolean) => {
    const config = await getPeerConfig();
    if (!mounted.current || endingRef.current) return;
    const connection = new RTCPeerConnection(config);
    peer.current = connection;
    localStream.getTracks().forEach((track) => connection.addTrack(track, localStream));
    connection.ontrack = (event) => {
      const remoteStream = event.streams?.[0] || new MediaStream([event.track]);
      attach(localStream, remoteStream);
    };
    connection.onicecandidate = (event) => {
      if (!event.candidate || endingRef.current) return;
      void sendSignal("ice", event.candidate.toJSON()).catch((error) => {
        if (mounted.current && !endingRef.current) fail(peerErrorMessage(error));
      });
    };
    connection.oniceconnectionstatechange = () => {
      const state = connection.iceConnectionState;
      if (state === "connected" || state === "completed") {
        if (disconnectTimer.current !== null) window.clearTimeout(disconnectTimer.current);
        disconnectTimer.current = null;
        if (mounted.current) { setConnected(true); setConnecting(false); setErr(""); }
      } else if (state === "checking" || state === "new") {
        if (mounted.current) setConnecting(true);
      } else if (state === "disconnected") {
        if (mounted.current) { setConnected(false); setConnecting(true); setErr("Connection interrupted. Reconnecting…"); }
        if (disconnectTimer.current !== null) window.clearTimeout(disconnectTimer.current);
        disconnectTimer.current = window.setTimeout(() => {
          if (peer.current?.iceConnectionState === "disconnected") fail("The call connection was lost. Please start a new call.");
        }, 12000);
      } else if (state === "failed") {
        fail("The phones could not establish a media connection. Check the TURN relay and both internet connections.");
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed") fail("The call connection failed. Please try again.");
    };

    const callChannel = supabase.channel("call:" + invite.id, {
      config: { private: true, broadcast: { ack: true, self: false } },
    });
    callChannel.on("broadcast", { event: "signal" }, ({ payload }: { payload: CallSignal }) => signalHandler.current(payload));
    channel.current = callChannel;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("Secure call signalling timed out. Please try again.")), 12000);
      callChannel.subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          window.clearTimeout(timeout);
          channelReady.current = true;
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          window.clearTimeout(timeout);
          reject(new Error("Could not join the private call channel. Check your connection and try again."));
        }
      });
    });

    if (!mounted.current || endingRef.current) throw new Error("The call was closed before signalling became ready.");

    if (initiator) {
      const offer = await connection.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: invite.kind === "video" });
      await connection.setLocalDescription(offer);
      await sendSignal("offer", connection.localDescription?.toJSON());
    } else {
      const { data, error } = await (supabase as any).rpc("respond_to_call", {
        p_call_id: invite.id,
        p_action: "accept",
        p_peer_id: "webrtc-v1",
      });
      if (error) throw error;
      if (data?.status !== "accepted") throw new Error("This call has expired or has already ended. Start a new call.");
    }
  }, [attach, fail, flushCandidates, invite.id, invite.kind, isCaller, sendSignal]);

  const accept = async () => {
    if (accepting || startedRef.current) return;
    startedRef.current = true;
    setAccepting(true);
    setConnecting(true);
    setErr("");
    try {
      const localStream = await mediaFor(invite.kind);
      if (!mounted.current || endingRef.current) {
        localStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = localStream;
      attach(localStream);
      await createConnection(localStream, false);
    } catch (error) {
      startedRef.current = false;
      if (mounted.current) { setConnecting(false); setErr(peerErrorMessage(error)); }
      cleanup();
    } finally {
      if (mounted.current) setAccepting(false);
    }
  };

  useEffect(() => {
    if (!isCaller || invite.status !== "accepted" || startedRef.current) return;
    let cancelled = false;
    startedRef.current = true;
    setConnecting(true);
    void (async () => {
      try {
        const localStream = await mediaFor(invite.kind);
        if (cancelled || !mounted.current || endingRef.current) {
          localStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = localStream;
        attach(localStream);
        await createConnection(localStream, true);
      } catch (error) {
        if (!cancelled && mounted.current) {
          startedRef.current = false;
          setConnecting(false);
          setErr(peerErrorMessage(error));
          cleanup();
          void (supabase as any).rpc("end_call", { p_call_id: invite.id });
        }
      }
    })();
    return () => { cancelled = true; };
  }, [attach, cleanup, createConnection, invite.id, invite.kind, invite.status, isCaller]);

  useEffect(() => {
    if (invite.status !== "accepted" || connected) return;
    const timeout = window.setTimeout(() => {
      if (mounted.current && !connected && !endingRef.current) fail("The call could not connect. Check both phones’ internet connections and try again.");
    }, 45000);
    return () => window.clearTimeout(timeout);
  }, [invite.status, connected, fail]);

  useEffect(() => {
    if (invite.status !== "ringing") return;
    const fallback = invite.created_at ? Date.parse(invite.created_at) + 40000 : Date.now() + 40000;
    const deadline = invite.ring_expires_at ? Date.parse(invite.ring_expires_at) : fallback;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRingSeconds(remaining);
      if (remaining === 0) void (supabase as any).rpc("expire_call_invites");
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [invite.created_at, invite.ring_expires_at, invite.status]);

  // A gentle repeating ringtone and vibration for a real incoming call.
  useEffect(() => {
    if (invite.status !== "ringing" || isCaller) return;
    let audioContext: AudioContext | null = null;
    let oscillator: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    let stopped = false;
    const ring = () => {
      if (stopped) return;
      try {
        audioContext ??= new AudioContext();
        oscillator = audioContext.createOscillator();
        gain = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = 440;
        gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.08, audioContext.currentTime + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.32);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start();
        oscillator.stop(audioContext.currentTime + 0.34);
      } catch { /* Browser autoplay policy may require a user gesture. */ }
      if ("vibrate" in navigator) navigator.vibrate([250, 150, 250]);
    };
    ring();
    const timer = window.setInterval(ring, 1500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      if ("vibrate" in navigator) navigator.vibrate(0);
      void audioContext?.close();
    };
  }, [invite.status, isCaller]);

  useEffect(() => {
    if (!connected) return;
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [connected]);

  useEffect(() => {
    if (remoteAudio.current) remoteAudio.current.volume = speakerOn ? 1 : 0.35;
  }, [speakerOn]);

  useEffect(() => {
    mutedRef.current = muted;
    if (stream.current) setMediaTracksEnabled(stream.current.getAudioTracks(), !muted);
  }, [muted]);

  useEffect(() => {
    cameraOnRef.current = cameraOn;
    if (stream.current) setMediaTracksEnabled(stream.current.getVideoTracks(), cameraOn);
  }, [cameraOn]);

  const switchCamera = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) { setErr("A video camera is not available for this call."); return; }
    const nextMode = nextCameraFacingMode(facingMode);
    try {
      const capabilities = track.getCapabilities?.();
      if (!supportsCameraFacingMode(capabilities?.facingMode, nextMode)) {
        setErr("This device does not expose another camera.");
        return;
      }
      await track.applyConstraints({ facingMode: { ideal: nextMode } });
      setFacingMode(nextMode);
      setErr("");
    } catch { setErr("Camera switching is not supported by this device or browser."); }
  };

  const hangUp = async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    try { await sendSignal("hangup"); } catch { /* The database state below remains the fallback. */ }
    cleanup();
    setConnected(false);
    setConnecting(false);
    const { error } = await (supabase as any).rpc("end_call", { p_call_id: invite.id });
    if (error) setErr("Call ended on this device, but the server could not confirm the final status. " + error.message);
    onEnd?.();
  };

  const decline = async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    cleanup();
    const { error } = await (supabase as any).rpc("respond_to_call", {
      p_call_id: invite.id,
      p_action: "decline",
      p_peer_id: null,
    });
    if (error) setErr("Could not decline this call. Check your connection and try again. " + error.message);
    onEnd?.();
  };

  const isIncoming = !isCaller && invite.status === "ringing";
  const statusText = remoteEnded ? "Call ended" : invite.status === "ringing"
    ? isCaller ? "Ringing…" : "Incoming call"
    : connected ? "Connected · " + formatDuration(elapsed)
    : connecting ? "Connecting securely…"
    : "Preparing call…";

  return (
    <div className="relative flex min-h-[min(88vh,820px)] flex-col overflow-hidden rounded-[2rem] bg-[#090d18] p-5 text-white shadow-2xl sm:p-8">
      <div className="flex items-center justify-between text-xs text-white/65">
        <span className="font-semibold tracking-[0.18em]">NEXORA CALL</span>
        <span className="flex items-center gap-1.5">{connected ? <Wifi className="h-3.5 w-3.5 text-emerald-400" /> : <WifiOff className="h-3.5 w-3.5" />}{invite.kind === "video" ? "Video call" : "Voice call"}</span>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <Avatar name={label(other)} size={112} ring />
        <p className="mt-5 text-2xl font-semibold">{label(other)}</p>
        <p className="mt-1 text-sm text-white/65" aria-live="polite">
          {statusText}{invite.status === "ringing" ? " · " + formatDuration(ringSeconds) : ""}
        </p>
        {err && <p role="alert" className="mt-3 max-w-sm text-sm text-rose-300">{err}</p>}
      </div>

      {invite.kind === "video" && invite.status === "accepted" && (
        <div className="relative mt-4 grid flex-1 gap-2 sm:grid-cols-2">
          <video ref={remote} autoPlay muted playsInline className="aspect-video max-h-[34vh] w-full rounded-2xl bg-black object-cover" />
          <video ref={local} autoPlay muted playsInline className="absolute bottom-3 right-3 aspect-[3/4] w-24 rounded-xl border border-white/30 bg-black object-cover shadow-lg sm:static sm:aspect-video sm:w-full" />
        </div>
      )}
      {invite.kind === "audio" && <video ref={local} autoPlay muted playsInline className="hidden" />}
      <audio ref={remoteAudio} autoPlay playsInline className="hidden" />

      {audioBlocked && (
        <div className="mt-3 text-center">
          <Button variant="outline" onClick={() => {
            void remoteAudio.current?.play().then(() => { setAudioBlocked(false); setErr(""); })
              .catch(() => setErr("Call audio is still blocked by the browser."));
          }}>Enable call audio</Button>
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-center gap-3 pt-7">
        {isIncoming ? (
          <>
            <Button variant="destructive" onClick={() => void decline()}><PhoneOff className="h-4 w-4" /> Decline</Button>
            <Button disabled={accepting} onClick={() => void accept()}>{accepting ? "Connecting…" : <PhoneCall className="h-4 w-4" />}{!accepting && "Accept"}</Button>
          </>
        ) : (
          <>
            {invite.status === "accepted" && (
              <>
                <Button className="h-14 w-14 rounded-full border-white/15 bg-white/10 text-white hover:bg-white/20" variant="outline" size="icon" aria-label={muted ? "Unmute microphone" : "Mute microphone"} onClick={() => setMuted((value) => !value)}>
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </Button>
                <Button className="h-14 w-14 rounded-full border-white/15 bg-white/10 text-white hover:bg-white/20" variant="outline" size="icon" aria-label={speakerOn ? "Turn speaker audio down" : "Turn speaker audio up"} onClick={() => setSpeakerOn((value) => !value)}>
                  {speakerOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
                </Button>
                {invite.kind === "video" && (
                  <>
                    <Button className="h-14 w-14 rounded-full border-white/15 bg-white/10 text-white hover:bg-white/20" variant="outline" size="icon" aria-label={cameraOn ? "Turn camera off" : "Turn camera on"} onClick={() => setCameraOn((value) => !value)}>
                      {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                    </Button>
                    <Button className="h-14 w-14 rounded-full border-white/15 bg-white/10 text-white hover:bg-white/20" variant="outline" size="icon" aria-label="Switch camera" onClick={() => void switchCamera()}>
                      <SwitchCamera className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </>
            )}
            <Button className="h-14 rounded-full bg-red-600 px-7 text-white hover:bg-red-700" variant="destructive" onClick={() => void hangUp()}>
              <PhoneOff className="h-4 w-4" /> {invite.status === "ringing" ? "Cancel call" : "Hang up"}
            </Button>
          </>
        )}
      </div>
      <p className="mt-4 text-center text-[11px] text-white/40">Private, encrypted peer-to-peer media with secure Nexora signalling.</p>
    </div>
  );
}
