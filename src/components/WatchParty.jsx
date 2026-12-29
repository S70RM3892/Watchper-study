import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RefreshCw,
  SkipForward,
  Plus,
  Trash2,
  ListVideo,
  Lock,
  Unlock,
  Sparkles,
} from 'lucide-react';
import { getVideoTime, parseVideoUrl } from '../utils/helpers.js';
import { isClockSynced, serverNow } from '../utils/clock.js';

const PRESET_VIDEOS = [
  {
    type: 'youtube',
    videoId: 'jfKfPfyJRdk',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    title: 'Lofi Girl — 作業用BGM (Live)',
  },
  {
    type: 'youtube',
    videoId: '4xDzrJKXOOY',
    url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
    title: 'Synthwave Radio — Chill Beats',
  },
];

// Do not jump for differences this small: a jump makes the player buffer again.
// They are closed by playing slightly faster or slower instead.
const SYNC_TOLERANCE_SEC = 2.2;

// When to start and stop closing a gap (seconds), and by how much to change the speed.
// YouTube only offers steps of 0.25 and reports its position less precisely.
const CATCH_UP = {
  youtube: { from: 0.5, until: 0.15, step: 0.25 },
  direct: { from: 0.15, until: 0.04, step: 0.15 },
};

const sentAt = () => (isClockSynced() ? { at: serverNow() } : {});

let ytApiPromise = null;
function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve) => {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      const first = document.getElementsByTagName('script')[0];
      first.parentNode.insertBefore(tag, first);
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      tag.onerror = () => {
        ytApiPromise = null; // allow another try with the next video
        tag.remove();
      };
    });
  }
  return ytApiPromise;
}

export default function WatchParty({
  socket,
  videoState,
  isHost,
  hostOnlyVideoControl,
  selfId,
  onToast,
}) {
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const ytPlayerRef = useRef(null);
  const ytHostRef = useRef(null);
  const directVideoRef = useRef(null);
  const ignoreEventsRef = useRef(false);
  const loadedVideoKeyRef = useRef('');

  // YouTube keeps the callbacks it was created with, so they have to read the latest state here
  const stateRef = useRef(videoState);
  stateRef.current = videoState;
  const syncedRef = useRef(false);

  const canControl = !hostOnlyVideoControl || isHost;
  const current = videoState?.current;
  const queue = videoState?.queue || [];

  const canControlRef = useRef(canControl);
  canControlRef.current = canControl;

  // Report what the user did in the player itself, unless the room is already in that state
  const reportPlayerAction = (action, time) => {
    const state = stateRef.current;
    if (ignoreEventsRef.current || !canControlRef.current) return;
    const inSync = Math.abs(time - getVideoTime(state)) < SYNC_TOLERANCE_SEC;
    if (action === 'pause' ? !state.playing : inSync && (action === 'seek' || state.playing)) return;
    socket.emit('video:control', { action, currentTime: time, ...sentAt() });
  };

  const reportEnded = () => {
    const { queue: waiting, playId } = stateRef.current;
    if (waiting.length > 0) socket.emit('video:queue-play-next', { playId });
  };

  const applySyncToYouTube = (state) => {
    const player = ytPlayerRef.current;
    if (!player || typeof player.getCurrentTime !== 'function') return;
    ignoreEventsRef.current = true;
    try {
      const targetTime = getVideoTime(state);
      const curTime = player.getCurrentTime() || 0;
      if (Math.abs(curTime - targetTime) > SYNC_TOLERANCE_SEC) {
        player.seekTo(targetTime, true);
      }
      if (state.playbackRate && player.setPlaybackRate) {
        player.setPlaybackRate(state.playbackRate);
      }
      if (state.playing) {
        player.playVideo();
      } else {
        player.pauseVideo();
      }
    } catch {
      // ignore player timing errors
    }
    setTimeout(() => {
      ignoreEventsRef.current = false;
    }, 350);
  };

  // Initialize or update YouTube player
  useEffect(() => {
    if (!current || current.type !== 'youtube' || !current.videoId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
        loadedVideoKeyRef.current = '';
      }
      return;
    }

    let cancelled = false;
    const key = `yt:${current.videoId}`;

    loadYouTubeAPI().then((YT) => {
      if (cancelled || !ytHostRef.current) return;

      if (ytPlayerRef.current && loadedVideoKeyRef.current !== key) {
        loadedVideoKeyRef.current = key;
        ignoreEventsRef.current = true;
        ytPlayerRef.current.loadVideoById({
          videoId: current.videoId,
          startSeconds: getVideoTime(stateRef.current),
        });
        if (!stateRef.current.playing) {
          setTimeout(() => ytPlayerRef.current?.pauseVideo?.(), 400);
        }
        setTimeout(() => {
          ignoreEventsRef.current = false;
        }, 600);
        return;
      }

      if (!ytPlayerRef.current) {
        loadedVideoKeyRef.current = key;
        // YouTube replaces this element with its iframe, so it must not be one React manages
        const mount = document.createElement('div');
        ytHostRef.current.replaceChildren(mount);
        ytPlayerRef.current = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          videoId: current.videoId,
          playerVars: {
            autoplay: stateRef.current.playing ? 1 : 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: () => {
              if (stateRef.current.current?.type === 'youtube') {
                applySyncToYouTube(stateRef.current);
              }
            },
            onStateChange: (ev) => {
              const t = ev.target.getCurrentTime?.() || 0;
              if (ev.data === YT.PlayerState.PLAYING) reportPlayerAction('play', t);
              else if (ev.data === YT.PlayerState.PAUSED) reportPlayerAction('pause', t);
              else if (ev.data === YT.PlayerState.ENDED) reportEnded();
            },
          },
        });
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.type, current?.videoId]);

  const applySync = (state) => {
    if (state.current?.type === 'youtube') {
      applySyncToYouTube(state);
    } else if (state.current?.type === 'direct' && directVideoRef.current) {
      const el = directVideoRef.current;
      ignoreEventsRef.current = true;
      const target = getVideoTime(state);
      if (Math.abs(el.currentTime - target) > SYNC_TOLERANCE_SEC) {
        el.currentTime = target;
      }
      if (state.playbackRate) {
        el.playbackRate = state.playbackRate;
      }
      if (state.playing) {
        el.play().catch(() => {});
      } else {
        el.pause();
      }
      setTimeout(() => {
        ignoreEventsRef.current = false;
      }, 300);
    }
  };

  // Sync remote videoState updates. Our own player already did what we reported ourselves,
  // except right after (re)opening this tab, when it starts from scratch.
  useEffect(() => {
    if (!videoState || (videoState.byId === selfId && syncedRef.current)) return;
    syncedRef.current = true;
    applySync(videoState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selfId, videoState]);

  // Close small gaps to the shared position while playing
  useEffect(() => {
    const type = videoState?.current?.type;
    if (!videoState?.playing || !CATCH_UP[type]) return undefined;
    const { from, until, step } = CATCH_UP[type];
    const baseRate = videoState.playbackRate || 1;
    let correcting = false;

    const setRate = (rate) => {
      if (type === 'youtube') ytPlayerRef.current?.setPlaybackRate?.(rate);
      else if (directVideoRef.current) directVideoRef.current.playbackRate = rate;
    };
    // null while the player is loading, buffering or showing an ad
    const getPosition = () => {
      if (type === 'youtube') {
        const player = ytPlayerRef.current;
        return player?.getPlayerState?.() === 1 ? player.getCurrentTime() : null;
      }
      const el = directVideoRef.current;
      return el && !el.paused && !el.seeking && el.readyState >= 3 ? el.currentTime : null;
    };

    const interval = setInterval(() => {
      const position = getPosition();
      if (position === null) return;
      const gap = getVideoTime(stateRef.current) - position;
      const size = Math.abs(gap);
      const next = size < SYNC_TOLERANCE_SEC && size > (correcting ? until : from);
      if (next) setRate(baseRate + Math.sign(gap) * step);
      else if (correcting) setRate(baseRate);
      correcting = next;
    }, 250);
    return () => {
      clearInterval(interval);
      if (correcting) setRate(baseRate);
    };
  }, [videoState]);

  useEffect(
    () => () => {
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
      loadedVideoKeyRef.current = '';
      syncedRef.current = false;
    },
    []
  );

  const handleLoadUrl = (e, addToQueue = false) => {
    e?.preventDefault();
    const parsed = parseVideoUrl(urlInput);
    if (!parsed) {
      onToast?.('有効なYouTube URLまたは動画URLを入力してください');
      return;
    }
    const item = {
      ...parsed,
      title: titleInput.trim() || parsed.title,
    };
    if (addToQueue) {
      socket.emit('video:queue-add', { item });
      onToast?.(`キューに追加しました: ${item.title}`);
    } else {
      if (!canControl) {
        onToast?.('現在はホストのみ動画を切り替えできます');
        return;
      }
      socket.emit('video:set', { item, autoPlay: true });
    }
    setUrlInput('');
    setTitleInput('');
  };

  const handleDirectControl = (action) => {
    if (directVideoRef.current) reportPlayerAction(action, directVideoRef.current.currentTime || 0);
  };

  const getCurrentPlaybackTime = () => {
    if (current?.type === 'youtube' && ytPlayerRef.current?.getCurrentTime) {
      return ytPlayerRef.current.getCurrentTime() || 0;
    }
    if (current?.type === 'direct' && directVideoRef.current) {
      return directVideoRef.current.currentTime || 0;
    }
    return videoState?.currentTime || 0;
  };

  const emitPlayToggle = () => {
    if (!canControl || !current) return;
    const t = getCurrentPlaybackTime();
    const playing = !videoState.playing;
    applySync({ ...videoState, playing, currentTime: t, receivedAt: Date.now() });
    socket.emit('video:control', {
      action: playing ? 'play' : 'pause',
      currentTime: t,
      ...sentAt(),
    });
  };

  return (
    <div className="watch-layout">
      <div className="watch-controls-bar">
        <form className="watch-url-form" onSubmit={(e) => handleLoadUrl(e, false)}>
          <input
            id="input-video-url"
            className="input"
            type="text"
            placeholder="YouTubeのURL・動画ID・MP4 URLを貼り付け…"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
          />
          <input
            className="input hide-sm"
            style={{ maxWidth: 170 }}
            type="text"
            placeholder="タイトル (任意)"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!urlInput.trim()}>
            <Play size={14} />
            再生
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!urlInput.trim()}
            onClick={(e) => handleLoadUrl(e, true)}
          >
            <Plus size={14} />
            キュー
          </button>
        </form>
      </div>

      <div className="watch-player-shell">
        {current?.type === 'youtube' ? (
          <div id="yt-player-container" ref={ytHostRef} />
        ) : current?.type === 'direct' ? (
          <video
            ref={directVideoRef}
            src={current.url}
            controls
            playsInline
            onPlay={() => handleDirectControl('play')}
            onPause={() => handleDirectControl('pause')}
            onSeeked={() => handleDirectControl('seek')}
            onEnded={reportEnded}
          />
        ) : (
          <div className="watch-empty">
            <div className="icon-wrap">
              <Play size={26} />
            </div>
            <h2>観たい動画を貼り付けよう</h2>
            <p>YouTubeのURLを上に貼り付けると、全員で同時に再生できます</p>
          </div>
        )}
      </div>

      <div className="watch-meta-bar">
        <div className="watch-title-info">
          <h2>{current?.title || '動画が選択されていません'}</h2>
          {current && (
            <span>
              セット: {current.addedBy} · {videoState.playing ? '再生中' : '一時停止中'}
            </span>
          )}
        </div>

        <div className="watch-playback-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canControl || !current}
            onClick={emitPlayToggle}
          >
            {videoState?.playing ? <Pause size={14} /> : <Play size={14} />}
            {videoState?.playing ? '全員停止' : '全員再生'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canControl || queue.length === 0}
            onClick={() => socket.emit('video:queue-play-next', { playId: videoState.playId })}
          >
            <SkipForward size={14} />
            次の動画
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              socket.emit('video:request-sync');
              onToast?.('全員の再生位置に同期しました');
            }}
          >
            <RefreshCw size={14} />
            同期
          </button>
          {isHost && (
            <button
              type="button"
              className={`btn btn-sm ${hostOnlyVideoControl ? 'btn-primary' : 'btn-ghost'}`}
              title="ホストのみ操作モード切替"
              onClick={() => socket.emit('video:host-only', { enabled: !hostOnlyVideoControl })}
            >
              {hostOnlyVideoControl ? <Lock size={14} /> : <Unlock size={14} />}
              {hostOnlyVideoControl ? 'ホスト限定' : '全員操作OK'}
            </button>
          )}
        </div>
      </div>

      <div className="watch-bottom-grid">
        <div className="panel-card">
          <div className="panel-header">
            <h3>
              <ListVideo size={16} color="var(--accent)" />
              再生キュー ({queue.length})
            </h3>
          </div>
          {queue.length === 0 ? (
            <p className="hint">
              URL欄の「キュー」ボタンから次に流す動画を追加できます。
            </p>
          ) : (
            <div className="queue-list">
              {queue.map((item, idx) => (
                <div key={item.id} className="queue-item">
                  <div className="queue-item-meta">
                    <div className="title">
                      {idx + 1}. {item.title}
                    </div>
                    <div className="sub">追加: {item.addedBy}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 28, height: 28 }}
                      title="今すぐ再生"
                      disabled={!canControl}
                      onClick={() => {
                        socket.emit('video:set', { item, autoPlay: true });
                        socket.emit('video:queue-remove', { id: item.id });
                      }}
                    >
                      <Play size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 28, height: 28 }}
                      title="削除"
                      onClick={() => socket.emit('video:queue-remove', { id: item.id })}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="panel-card">
          <div className="panel-header">
            <h3>
              <Sparkles size={16} color="var(--accent)" />
              作業用BGM
            </h3>
          </div>
          <div className="preset-chips">
            {PRESET_VIDEOS.map((pv) => (
              <button
                key={pv.url}
                type="button"
                className="preset-chip"
                onClick={() => {
                  if (!canControl) {
                    onToast?.('ホストのみ動画を切り替えできます');
                    return;
                  }
                  socket.emit('video:set', { item: pv, autoPlay: true });
                }}
              >
                {pv.title}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
