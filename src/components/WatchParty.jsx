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
import { parseVideoUrl } from '../utils/helpers.js';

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
  {
    type: 'youtube',
    videoId: '5qap5aO4i9A',
    url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
    title: 'Chillhop Essentials',
  },
  {
    type: 'direct',
    videoId: '',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    title: 'Big Buck Bunny (サンプルMP4)',
  },
];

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
  const ytContainerRef = useRef(null);
  const directVideoRef = useRef(null);
  const ignoreEventsRef = useRef(false);
  const loadedVideoKeyRef = useRef('');

  const canControl = !hostOnlyVideoControl || isHost;
  const current = videoState?.current;
  const queue = videoState?.queue || [];

  const applySyncToYouTube = (state) => {
    const player = ytPlayerRef.current;
    if (!player || typeof player.getCurrentTime !== 'function') return;
    ignoreEventsRef.current = true;
    try {
      const targetTime = state.currentTime || 0;
      const curTime = player.getCurrentTime() || 0;
      if (Math.abs(curTime - targetTime) > 2.2) {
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
      if (cancelled || !ytContainerRef.current) return;

      if (ytPlayerRef.current && loadedVideoKeyRef.current !== key) {
        loadedVideoKeyRef.current = key;
        ignoreEventsRef.current = true;
        ytPlayerRef.current.loadVideoById({
          videoId: current.videoId,
          startSeconds: videoState.currentTime || 0,
        });
        if (!videoState.playing) {
          setTimeout(() => ytPlayerRef.current?.pauseVideo?.(), 400);
        }
        setTimeout(() => {
          ignoreEventsRef.current = false;
        }, 600);
        return;
      }

      if (!ytPlayerRef.current) {
        loadedVideoKeyRef.current = key;
        ytPlayerRef.current = new YT.Player(ytContainerRef.current, {
          videoId: current.videoId,
          playerVars: {
            autoplay: videoState.playing ? 1 : 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: (ev) => {
              if (videoState.currentTime > 1) {
                ev.target.seekTo(videoState.currentTime, true);
              }
              if (videoState.playing) {
                ev.target.playVideo();
              }
            },
            onStateChange: (ev) => {
              if (ignoreEventsRef.current || !canControl) return;
              const t = ev.target.getCurrentTime?.() || 0;
              if (ev.data === YT.PlayerState.PLAYING) {
                socket.emit('video:control', { action: 'play', currentTime: t });
              } else if (ev.data === YT.PlayerState.PAUSED) {
                socket.emit('video:control', { action: 'pause', currentTime: t });
              } else if (ev.data === YT.PlayerState.ENDED && queue.length > 0) {
                socket.emit('video:queue-play-next');
              }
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

  // Sync remote videoState updates
  useEffect(() => {
    if (!videoState || videoState.byId === selfId) return;
    if (videoState.current?.type === 'youtube') {
      applySyncToYouTube(videoState);
    } else if (videoState.current?.type === 'direct' && directVideoRef.current) {
      const el = directVideoRef.current;
      ignoreEventsRef.current = true;
      const target = videoState.currentTime || 0;
      if (Math.abs(el.currentTime - target) > 2) {
        el.currentTime = target;
      }
      if (videoState.playbackRate) {
        el.playbackRate = videoState.playbackRate;
      }
      if (videoState.playing) {
        el.play().catch(() => {});
      } else {
        el.pause();
      }
      setTimeout(() => {
        ignoreEventsRef.current = false;
      }, 300);
    }
  }, [selfId, videoState]);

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
    if (ignoreEventsRef.current || !canControl || !directVideoRef.current) return;
    socket.emit('video:control', {
      action,
      currentTime: directVideoRef.current.currentTime || 0,
    });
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
    if (!canControl) return;
    const t = getCurrentPlaybackTime();
    socket.emit('video:control', {
      action: videoState.playing ? 'pause' : 'play',
      currentTime: t,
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
          <div id="yt-player-container" ref={ytContainerRef} />
        ) : current?.type === 'direct' ? (
          <video
            ref={directVideoRef}
            src={current.url}
            controls
            playsInline
            onPlay={() => handleDirectControl('play')}
            onPause={() => handleDirectControl('pause')}
            onSeeked={() => handleDirectControl('seek')}
            onEnded={() => queue.length > 0 && socket.emit('video:queue-play-next')}
          />
        ) : null}
      </div>

      <div className="watch-meta-bar">
        <div className="watch-title-info">
          <h2>{current?.title || '動画が選択されていません'}</h2>
          <span>
            {current?.addedBy ? `セット: ${current.addedBy}` : ''} ·{' '}
            {videoState?.playing ? '再生中' : '一時停止中'}
          </span>
        </div>

        <div className="watch-playback-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canControl}
            onClick={emitPlayToggle}
          >
            {videoState?.playing ? <Pause size={14} /> : <Play size={14} />}
            {videoState?.playing ? '全員停止' : '全員再生'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canControl || queue.length === 0}
            onClick={() => socket.emit('video:queue-play-next')}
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
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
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
              おすすめ・すぐ試せる動画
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
