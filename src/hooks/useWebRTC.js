import { useCallback, useEffect, useRef, useState } from 'react';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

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
  const usersRef = useRef(users);

  voiceJoinedRef.current = voiceJoined;
  deafenedRef.current = deafened;
  usersRef.current = users;

  const ensureRemoteAudioEl = useCallback((peerId) => {
    let el = remoteAudiosRef.current.get(peerId);
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.playsInline = true;
      el.muted = deafenedRef.current;
      el.style.display = 'none';
      document.body.appendChild(el);
      remoteAudiosRef.current.set(peerId, el);
    }
    return el;
  }, []);

  const cleanupPeer = useCallback((peerId) => {
    const apc = audioPeersRef.current.get(peerId);
    if (apc) {
      apc.close();
      audioPeersRef.current.delete(peerId);
    }
    const spc = screenPeersRef.current.get(peerId);
    if (spc) {
      spc.close();
      screenPeersRef.current.delete(peerId);
    }
    const audioEl = remoteAudiosRef.current.get(peerId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      remoteAudiosRef.current.delete(peerId);
    }
  }, []);

  const createAudioPeer = useCallback(
    (peerId, initiator) => {
      if (audioPeersRef.current.has(peerId)) {
        return audioPeersRef.current.get(peerId);
      }
      const pc = new RTCPeerConnection(ICE_SERVERS);
      audioPeersRef.current.set(peerId, pc);

      if (localAudioStreamRef.current) {
        localAudioStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localAudioStreamRef.current);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc:signal', {
            to: peerId,
            channel: 'audio',
            signal: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      pc.ontrack = (event) => {
        const audioEl = ensureRemoteAudioEl(peerId);
        audioEl.srcObject = event.streams[0];
        audioEl.play().catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          audioPeersRef.current.delete(peerId);
        }
      };

      if (initiator) {
        pc.createOffer({ offerToReceiveAudio: true })
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            socket.emit('webrtc:signal', {
              to: peerId,
              channel: 'audio',
              signal: { type: 'sdp', sdp: pc.localDescription },
            });
          })
          .catch(() => {});
      }

      return pc;
    },
    [ensureRemoteAudioEl, socket]
  );

  const createScreenPeer = useCallback(
    (peerId, isSender) => {
      const existing = screenPeersRef.current.get(peerId);
      if (existing) {
        existing.close();
        screenPeersRef.current.delete(peerId);
      }
      const pc = new RTCPeerConnection(ICE_SERVERS);
      screenPeersRef.current.set(peerId, pc);

      if (isSender && localScreenStreamRef.current) {
        localScreenStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localScreenStreamRef.current);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc:signal', {
            to: peerId,
            channel: 'screen',
            signal: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      pc.ontrack = (event) => {
        setRemoteScreenStream(event.streams[0]);
      };

      if (isSender) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            socket.emit('webrtc:signal', {
              to: peerId,
              channel: 'screen',
              signal: { type: 'sdp', sdp: pc.localDescription },
            });
          })
          .catch(() => {});
      }

      return pc;
    },
    [socket]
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

  const joinVoice = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localAudioStreamRef.current = stream;
      setVoiceJoined(true);
      setMuted(false);
      socket.emit('user:status', { voiceJoined: true, muted: false, speaking: false });
      startSpeakingDetector(stream);

      // Connect to existing peers
      usersRef.current.forEach((u) => {
        if (u.id !== selfId) {
          createAudioPeer(u.id, true);
        }
      });
      onToast?.('ボイス通話に参加しました 🎙');
    } catch {
      // Allow listen-only mode if mic is unavailable/denied
      setVoiceJoined(true);
      setMuted(true);
      socket.emit('user:status', { voiceJoined: true, muted: true });
      usersRef.current.forEach((u) => {
        if (u.id !== selfId) {
          createAudioPeer(u.id, true);
        }
      });
      onToast?.('マイクが見つからないか許可されていないため、聞き専モードで参加しました');
    }
  }, [createAudioPeer, onToast, selfId, socket, startSpeakingDetector]);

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
    audioPeersRef.current.forEach((pc) => pc.close());
    audioPeersRef.current.clear();
    remoteAudiosRef.current.forEach((el) => {
      el.srcObject = null;
      el.remove();
    });
    remoteAudiosRef.current.clear();

    setVoiceJoined(false);
    setMuted(true);
    setSpeaking(false);
    socket.emit('user:status', { voiceJoined: false, muted: true, speaking: false });
  }, [socket]);

  const toggleMute = useCallback(async () => {
    if (!voiceJoinedRef.current) {
      await joinVoice();
      return;
    }
    const stream = localAudioStreamRef.current;
    if (!stream) {
      onToast?.('マイクが利用できません（聞き専モード）');
      return;
    }
    const nextMuted = !muted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
    if (nextMuted) {
      setSpeaking(false);
    }
    socket.emit('user:status', { muted: nextMuted, speaking: false });
  }, [joinVoice, muted, onToast, socket]);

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
    screenPeersRef.current.forEach((pc) => pc.close());
    screenPeersRef.current.clear();
    socket.emit('screen:stop');
  }, [socket]);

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
      localScreenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setIsScreenSharing(true);
      socket.emit('screen:start');

      stream.getVideoTracks()[0].onended = () => {
        stopScreenShare();
      };

      usersRef.current.forEach((u) => {
        if (u.id !== selfId) {
          createScreenPeer(u.id, true);
        }
      });
      onToast?.('画面共有を開始しました');
    } catch {
      onToast?.('画面共有がキャンセルされました');
    }
  }, [createScreenPeer, onToast, selfId, socket, stopScreenShare]);

  // Socket signaling handlers
  useEffect(() => {
    if (!socket) return;

    const handlePeerJoined = ({ socketId }) => {
      if (localScreenStreamRef.current) {
        createScreenPeer(socketId, true);
      }
      if (voiceJoinedRef.current) {
        createAudioPeer(socketId, true);
      }
    };

    const handlePeerLeft = ({ socketId }) => {
      cleanupPeer(socketId);
    };

    const handleSignal = async ({ from, signal, channel }) => {
      const mapRef = channel === 'screen' ? screenPeersRef : audioPeersRef;
      let pc = mapRef.current.get(from);
      if (!pc) {
        pc = channel === 'screen' ? createScreenPeer(from, false) : createAudioPeer(from, false);
      }
      try {
        if (signal.type === 'sdp') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          if (signal.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('webrtc:signal', {
              to: from,
              channel,
              signal: { type: 'sdp', sdp: pc.localDescription },
            });
          }
        } else if (signal.type === 'candidate' && signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // Ignore transient signaling errors
      }
    };

    const handleScreenStopped = ({ socketId }) => {
      if (socketId !== selfId) {
        setRemoteScreenStream(null);
      }
    };

    socket.on('webrtc:peer-joined', handlePeerJoined);
    socket.on('webrtc:peer-left', handlePeerLeft);
    socket.on('webrtc:signal', handleSignal);
    socket.on('screen:stopped', handleScreenStopped);

    return () => {
      socket.off('webrtc:peer-joined', handlePeerJoined);
      socket.off('webrtc:peer-left', handlePeerLeft);
      socket.off('webrtc:signal', handleSignal);
      socket.off('screen:stopped', handleScreenStopped);
    };
  }, [cleanupPeer, createAudioPeer, createScreenPeer, selfId, socket]);

  // Clear remote stream if nobody is sharing
  useEffect(() => {
    if (!screenSharerId) {
      setRemoteScreenStream(null);
    }
  }, [screenSharerId]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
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
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    startScreenShare,
    stopScreenShare,
  };
}
