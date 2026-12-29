import React, { useEffect, useRef } from 'react';
import { MonitorUp, MonitorOff } from 'lucide-react';

export default function ScreenShare({
  isScreenSharing,
  localScreenStream,
  remoteScreenStream,
  screenSharerId,
  users,
  selfId,
  onStartScreenShare,
  onStopScreenShare,
}) {
  const videoRef = useRef(null);
  const activeStream = isScreenSharing ? localScreenStream : remoteScreenStream;
  const sharerUser = users.find((u) => u.id === screenSharerId);

  useEffect(() => {
    if (videoRef.current && activeStream) {
      videoRef.current.srcObject = activeStream;
      videoRef.current.play().catch(() => {});
    }
  }, [activeStream]);

  return (
    <div className="screen-layout">
      <div className="screen-stage">
        {activeStream ? (
          <>
            <span className="screen-badge">
              <span className="dot" />
              {screenSharerId === selfId
                ? 'あなたが画面共有中'
                : `${sharerUser?.name || 'メンバー'} の画面を共有中`}
            </span>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={screenSharerId === selfId}
              controls
            />
          </>
        ) : (
          <div className="screen-empty">
            <div className="icon-wrap">
              <MonitorUp size={28} />
            </div>
            <h2>画面をみんなで共有しよう</h2>
            <p>
              ブラウザのタブ・ウィンドウ・画面全体をリアルタイム配信。スライド発表、ゲーム画面、コーディング配信などに使えます。
            </p>
            <button type="button" className="btn btn-primary" onClick={onStartScreenShare}>
              <MonitorUp size={16} />
              画面共有をはじめる
            </button>
          </div>
        )}
      </div>

      {isScreenSharing && (
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button type="button" className="btn btn-danger" onClick={onStopScreenShare}>
            <MonitorOff size={16} />
            画面共有を停止する
          </button>
        </div>
      )}
    </div>
  );
}
