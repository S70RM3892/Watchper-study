import { useCallback, useEffect, useRef, useState } from 'react';
import { lowLatencyAudio } from '../utils/sdp.js';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const STATS_INTERVAL_MS = 2000;

// What one connection's voice went through since the previous reading. Delay is an estimate of
// the way from the other member to here: half the round trip, the playout buffer and one packet.
function readVoiceStats(report, prev) {
  let audio = null;
  let pair = null;
  report.forEach((r) => {
    if (r.type === 'inbound-rtp' && r.kind === 'audio') audio = r;
    if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r;
  });
  const now = {
    delay: audio?.jitterBufferDelay || 0,
    emitted: audio?.jitterBufferEmittedCount || 0,
    received: audio?.packetsReceived || 0,
    lost: audio?.packetsLost || 0,
  };
  const emitted = now.emitted - (prev?.emitted || 0);
  const lost = Math.max(0, now.lost - (prev?.lost || 0));
  const total = now.received - (prev?.received || 0) + lost;
  const ready = emitted > 0 && Number.isFinite(pair?.currentRoundTripTime);
  const bufferMs = (1000 * (now.delay - (prev?.delay || 0))) / emitted;
  return {
    now,
    delayMs: ready ? Math.round(500 * pair.currentRoundTripTime + bufferMs + 10) : null,
    lossPct: total > 0 ? Math.round((100 * lost) / total) : 0,
  };
}

// Real WebRTC mesh hook for voice chat & screen sharing over Socket.IO signaling
export function useWebRTC({ socket, selfId, users, screenSharerId, onToast }) {
  const [voiceJoined, setVoiceJoined] = useState(false);
  const [muted, setMuted] = useState(true);
  const [deafened, setDeafened] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [remoteScreenStream, setRemoteScreenStream] = useState(null);
  const [localScreenStream, setLocalScreenStream] = useState(null);

  const localAudioStreamRef = useRef(null);
  const localScreenStreamRef = useRef(null);
  const audioPeersRef = useRef(new Map()); // peerId -> RTCPeerConnection
  const screenPeersRef = useRef(new Map()); // peerId -> RTCPeerConnection
  const remoteAudiosRef = useRef(new Map()); // peerId -> HTMLAudioElement
  const speakingIntervalRef = useRef(null);
  const audioCtxRef = useRef(null);
  const voiceJoinedRef = useRef(false);
  const deafenedRef = useRef(false);
  const joiningVoiceRef = useRef(false);
  const unmountedRef = useRef(false);
  const mutedRef = useRef(true);
  const prevSelfIdRef = useRef(selfId);
  const pendingCandidatesRef = useRef(new Map()); // `${channel}:${peerId}` -> candidates
  const [retryTick, setRetryTick] = useState(0); // bumped to rebuild failed connections
  const [peerStats, setPeerStats] = useState({}); // peerId -> { delayMs, lossPct }
  const volumesRef = useRef(new Map()); // peerId -> 0..1

  voiceJoinedRef.current = voiceJoined;
  deafenedRef.current = deafened;
  mutedRef.current = muted;

  const sendSignal = useCallback(
    (to, channel, signal) => {
      // Never buffer signals while offline: they would be useless after the reconnect
      if (socket.connected) socket.emit('webrtc:signal', { to, channel, signal });
    },
    [socket]
  );

  const ensureRemoteAudioEl = useCallback((peerId) => {
    let el = remoteAudiosRef.current.get(peerId);
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.playsInline = true;
      el.muted = deafenedRef.current;
      el.volume = volumesRef.current.get(peerId) ?? 1;
      el.style.display = 'none';
      document.body.appendChild(el);
      remoteAudiosRef.current.set(peerId, el);
    }
    return el;
  }, []);

  const closeAudioPeer = useCallback((peerId) => {
    audioPeersRef.current.get(peerId)?.close();
    audioPeersRef.current.delete(peerId);
    pendingCandidatesRef.current.delete(`audio:${peerId}`);
    const audioEl = remoteAudiosRef.current.get(peerId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      remoteAudiosRef.current.delete(peerId);
    }
  }, []);

  const closeScreenPeer = useCallback((peerId) => {
    screenPeersRef.current.get(peerId)?.close();
    screenPeersRef.current.delete(peerId);
    pendingCandidatesRef.current.delete(`screen:${peerId}`);
  }, []);

  // Shared by both channels: open a fresh connection, replacing any previous one with this peer
  const createPeer = useCallback(
    (channel, peerId, { initiator, stream, onTrack }) => {
      const peers = channel === 'screen' ? screenPeersRef.current : audioPeersRef.current;
      const closePeer = channel === 'screen' ? closeScreenPeer : closeAudioPeer;
      closePeer(peerId);

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peers.set(peerId, pc);
      stream?.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(peerId, channel, { type: 'candidate', candidate: event.candidate });
        }
      };
      pc.ontrack = onTrack;
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' && peers.get(peerId) === pc) {
          closePeer(peerId);
          setRetryTick((n) => n + 1);
        }
      };

      if (initiator) {
        pc.createOffer({ offerToReceiveAudio: channel === 'audio' })
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => sendSignal(peerId, channel, { type: 'sdp', sdp: pc.localDescription }))
          .catch(() => {});
      }
      return pc;
    },
    [closeAudioPeer, closeScreenPeer, sendSignal]
  );

  const createAudioPeer = useCallback(
    (peerId, initiator) =>
      createPeer('audio', peerId, {
        initiator,
        stream: localAudioStreamRef.current,
        onTrack: (event) => {
          const audioEl = ensureRemoteAudioEl(peerId);
          audioEl.srcObject = event.streams[0];
          audioEl.play().catch(() => {});
        },
      }),
    [createPeer, ensureRemoteAudioEl]
  );

  const createScreenPeer = useCallback(
    (peerId, isSender) =>
      createPeer('screen', peerId, {
        initiator: isSender,
        stream: isSender ? localScreenStreamRef.current : null,
        onTrack: (event) => setRemoteScreenStream(event.streams[0]),
      }),
    [createPeer]
  );

  const startSpeakingDetector = useCallback(
    (stream) => {
      if (speakingIntervalRef.current) {
        clearInterval(speakingIntervalRef.current);
      }
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const src = ctx.createMediaStreamSource(stream);
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        let lastSpeaking = false;
        speakingIntervalRef.current = setInterval(() => {
          const track = stream.getAudioTracks()[0];
          if (!track || !track.enabled) {
            if (lastSpeaking) {
              lastSpeaking = false;
              setSpeaking(false);
              socket.emit('user:status', { speaking: false });
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
          const nowSpeaking = avg > 22;
          if (nowSpeaking !== lastSpeaking) {
            lastSpeaking = nowSpeaking;
            setSpeaking(nowSpeaking);
            socket.emit('user:status', { speaking: nowSpeaking });
          }
        }, 160);
      } catch {
        // Ignore audio analyser failures
      }
    },
    [socket]
  );

  // Connections themselves are opened by the effect below, once everyone knows who is in the call
  const joinVoice = useCallback(async () => {
    if (joiningVoiceRef.current || voiceJoinedRef.current) return;
    joiningVoiceRef.current = true;
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch {
      // Allow listen-only mode if mic is unavailable/denied
    }
    joiningVoiceRef.current = false;
    if (unmountedRef.current) {
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }
    localAudioStreamRef.current = stream;
    voiceJoinedRef.current = true;
    setVoiceJoined(true);
    setMuted(!stream);
    socket.emit('user:status', { voiceJoined: true, muted: !stream, speaking: false });
    if (stream) startSpeakingDetector(stream);
    onToast?.(
      stream
        ? 'ボイス通話に参加しました 🎙'
        : 'マイクが見つからないか許可されていないため、聞き専モードで参加しました'
    );
  }, [onToast, socket, startSpeakingDetector]);

  const leaveVoice = useCallback(() => {
    if (speakingIntervalRef.current) {
      clearInterval(speakingIntervalRef.current);
      speakingIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localAudioStreamRef.current) {
      localAudioStreamRef.current.getTracks().forEach((t) => t.stop());
      localAudioStreamRef.current = null;
    }
    [...audioPeersRef.current.keys()].forEach(closeAudioPeer);

    voiceJoinedRef.current = false;
    setVoiceJoined(false);
    setMuted(true);
    setSpeaking(false);
    socket.emit('user:status', { voiceJoined: false, muted: true, speaking: false });
  }, [closeAudioPeer, socket]);

  const setMicMuted = useCallback(
    (nextMuted) => {
      const stream = localAudioStreamRef.current;
      if (!stream || !voiceJoinedRef.current) return;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
      setMuted(nextMuted);
      if (nextMuted) {
        setSpeaking(false);
      }
      socket.emit('user:status', { muted: nextMuted, speaking: false });
    },
    [socket]
  );

  const toggleMute = useCallback(async () => {
    if (!voiceJoinedRef.current) {
      await joinVoice();
      return;
    }
    if (!localAudioStreamRef.current) {
      onToast?.('マイクが利用できません（聞き専モード）');
      return;
    }
    setMicMuted(!muted);
  }, [joinVoice, muted, onToast, setMicMuted]);

  // Hold to talk: opens the microphone only if it was muted, and tells whether it did
  const holdToTalk = useCallback(
    (talk) => {
      if (!voiceJoinedRef.current || !localAudioStreamRef.current) return false;
      if (talk && !mutedRef.current) return false;
      setMicMuted(!talk);
      return talk;
    },
    [setMicMuted]
  );

  const setPeerVolume = useCallback((peerId, volume) => {
    volumesRef.current.set(peerId, volume);
    const el = remoteAudiosRef.current.get(peerId);
    if (el) el.volume = volume;
  }, []);

  const toggleDeafen = useCallback(() => {
    const next = !deafened;
    setDeafened(next);
    remoteAudiosRef.current.forEach((el) => {
      el.muted = next;
    });
    socket.emit('user:status', { deafened: next });
  }, [deafened, socket]);

  const stopScreenShare = useCallback(() => {
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current = null;
    }
    setLocalScreenStream(null);
    setIsScreenSharing(false);
    [...screenPeersRef.current.keys()].forEach(closeScreenPeer);
    socket.emit('screen:stop');
  }, [closeScreenPeer, socket]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onToast?.('このブラウザは画面共有に対応していません');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' },
        audio: true,
      });
      // Drop the connections we were watching someone else through: they only receive
      [...screenPeersRef.current.keys()].forEach(closeScreenPeer);
      setRemoteScreenStream(null);
      localScreenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setIsScreenSharing(true);
      socket.emit('screen:start');

      stream.getVideoTracks()[0].onended = () => {
        stopScreenShare();
      };

      onToast?.('画面共有を開始しました');
    } catch {
      onToast?.('画面共有がキャンセルされました');
    }
  }, [closeScreenPeer, onToast, socket, stopScreenShare]);

  // Keep the open connections in line with who is in the room, in the call, and sharing.
  // Running this on every member update also covers late joiners, reconnects and failures.
  useEffect(() => {
    if (prevSelfIdRef.current !== selfId) {
      // Reconnected under a new id: the others have dropped us, so start over
      prevSelfIdRef.current = selfId;
      [...audioPeersRef.current.keys()].forEach(closeAudioPeer);
      [...screenPeersRef.current.keys()].forEach(closeScreenPeer);
      if (voiceJoinedRef.current) {
        socket.emit('user:status', {
          voiceJoined: true,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      }
      if (localScreenStreamRef.current) socket.emit('screen:start');
    }

    const others = new Map(users.filter((u) => u.id !== selfId).map((u) => [u.id, u]));

    for (const peerId of [...audioPeersRef.current.keys()]) {
      if (!others.get(peerId)?.voiceJoined) closeAudioPeer(peerId);
    }
    if (voiceJoined) {
      for (const peer of others.values()) {
        // Exactly one side of each pair makes the offer, so offers never collide
        if (peer.voiceJoined && selfId < peer.id && !audioPeersRef.current.has(peer.id)) {
          createAudioPeer(peer.id, true);
        }
      }
    }

    for (const peerId of [...screenPeersRef.current.keys()]) {
      if (!others.has(peerId)) closeScreenPeer(peerId);
    }
  }, [
    closeAudioPeer,
    closeScreenPeer,
    createAudioPeer,
    retryTick,
    selfId,
    socket,
    users,
    voiceJoined,
  ]);

  // Socket signaling handlers
  useEffect(() => {
    if (!socket) return;

    const handleSignal = async ({ from, signal, channel }) => {
      const isScreen = channel === 'screen';
      // Nobody hears the call without having joined it
      if (!isScreen && !voiceJoinedRef.current) return;
      const peers = isScreen ? screenPeersRef.current : audioPeersRef.current;
      const pendingKey = `${channel}:${from}`;

      try {
        if (signal.type === 'candidate' && signal.candidate) {
          const pc = peers.get(from);
          if (pc?.remoteDescription) {
            await pc.addIceCandidate(signal.candidate);
          } else {
            // Candidates often overtake the description they belong to
            const waiting = pendingCandidatesRef.current.get(pendingKey) || [];
            pendingCandidatesRef.current.set(pendingKey, [...waiting, signal.candidate]);
          }
          return;
        }
        if (signal.type === 'request') {
          if (isScreen && localScreenStreamRef.current) createScreenPeer(from, true);
          return;
        }
        if (signal.type !== 'sdp') return;

        const isOffer = signal.sdp.type === 'offer';
        const pc = isOffer
          ? (isScreen ? createScreenPeer : createAudioPeer)(from, false)
          : peers.get(from);
        if (!pc) return;
        await pc.setRemoteDescription(isScreen ? signal.sdp : lowLatencyAudio(signal.sdp));
        const waiting = pendingCandidatesRef.current.get(pendingKey) || [];
        pendingCandidatesRef.current.delete(pendingKey);
        for (const candidate of waiting) await pc.addIceCandidate(candidate);
        if (isOffer) {
          await pc.setLocalDescription(await pc.createAnswer());
          sendSignal(from, channel, { type: 'sdp', sdp: pc.localDescription });
        }
      } catch {
        // The connection was replaced or closed meanwhile
      }
    };

    const handleScreenStopped = ({ socketId }) => {
      if (socketId !== selfId) {
        closeScreenPeer(socketId);
        setRemoteScreenStream(null);
      }
    };

    // Someone else took over the shared screen
    const handleScreenStarted = ({ socketId }) => {
      if (socketId !== selfId && localScreenStreamRef.current) {
        stopScreenShare();
        onToast?.('ほかのメンバーが画面共有を始めたため、あなたの共有を停止しました');
      }
    };

    socket.on('webrtc:signal', handleSignal);
    socket.on('screen:stopped', handleScreenStopped);
    socket.on('screen:started', handleScreenStarted);

    return () => {
      socket.off('webrtc:signal', handleSignal);
      socket.off('screen:stopped', handleScreenStopped);
      socket.off('screen:started', handleScreenStarted);
    };
  }, [
    closeScreenPeer,
    createAudioPeer,
    createScreenPeer,
    onToast,
    selfId,
    sendSignal,
    socket,
    stopScreenShare,
  ]);

  // Viewers ask for the screen once they are listening. If the sharer offered on its own, the
  // offer could arrive before a late joiner is ready for it and would be lost.
  // Declared after the signaling handlers so that those are registered first.
  useEffect(() => {
    if (screenSharerId && screenSharerId !== selfId) {
      sendSignal(screenSharerId, 'screen', { type: 'request' });
    }
  }, [retryTick, screenSharerId, selfId, sendSignal]);

  // Clear remote stream if nobody is sharing
  useEffect(() => {
    if (!screenSharerId) {
      setRemoteScreenStream(null);
    }
  }, [screenSharerId]);

  // Measure the call while in it
  useEffect(() => {
    if (!voiceJoined) {
      setPeerStats({});
      return undefined;
    }
    const previous = new WeakMap(); // connection -> last reading
    let busy = false;
    const interval = setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      const entries = await Promise.all(
        [...audioPeersRef.current].map(async ([peerId, pc]) => {
          try {
            const { now, ...stats } = readVoiceStats(await pc.getStats(), previous.get(pc));
            previous.set(pc, now);
            return [peerId, stats];
          } catch {
            return [peerId, { delayMs: null, lossPct: 0 }];
          }
        })
      );
      busy = false;
      if (voiceJoinedRef.current) setPeerStats(Object.fromEntries(entries));
    }, STATS_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [voiceJoined]);

  // Cleanup on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (speakingIntervalRef.current) clearInterval(speakingIntervalRef.current);
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioPeersRef.current.forEach((pc) => pc.close());
      screenPeersRef.current.forEach((pc) => pc.close());
      remoteAudiosRef.current.forEach((el) => el.remove());
    };
  }, []);

  return {
    voiceJoined,
    muted,
    deafened,
    speaking,
    isScreenSharing,
    localScreenStream,
    remoteScreenStream,
    peerStats,
    joinVoice,
    leaveVoice,
    toggleMute,
    holdToTalk,
    setPeerVolume,
    toggleDeafen,
    startScreenShare,
    stopScreenShare,
  };
}
