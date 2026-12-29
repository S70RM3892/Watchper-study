import { useEffect, useState } from 'react';

const IN_APP_BROWSER = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);

// Says why there is no sound, and offers the way out. Shows only the most important reason.
export default function CallAlert({ webrtc, others }) {
  const inCall = others.filter((u) => u.voiceJoined);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (inCall.length === 0) setDismissed(false);
  }, [inCall.length]);

  let alert = null;
  if (webrtc.playBlocked) {
    alert = ['ブラウザが音を止めています', '音を出す', webrtc.unlockAudio];
  } else if (webrtc.voiceJoined && webrtc.deafened) {
    alert = ['相手の声を消しています（Dキーでも切り替わります）', '声を出す', webrtc.toggleDeafen];
  } else if (webrtc.voiceJoined && !webrtc.hasMic) {
    alert = [
      IN_APP_BROWSER
        ? 'マイクが使えず、あなたの声は届いていません。SafariかChromeで開き直してください'
        : 'マイクが使えず、あなたの声は届いていません。ブラウザの設定でマイクを許可してください',
      'もう一度試す',
      webrtc.retryMic,
    ];
  } else if (!webrtc.voiceJoined && inCall.length > 0 && !dismissed) {
    alert = [
      `${inCall[0].name}さん${inCall.length > 1 ? `ほか${inCall.length - 1}人` : ''}が通話中。参加するまで声は聞こえません`,
      '参加する',
      webrtc.joinVoice,
      () => setDismissed(true),
    ];
  }
  if (!alert) return null;
  const [text, label, action, onDismiss] = alert;
  return (
    <div className="call-alert" role="status">
      <span>{text}</span>
      <button type="button" className="btn btn-sm" onClick={() => action()}>
        {label}
      </button>
      {onDismiss && (
        <button type="button" className="call-alert-close" aria-label="閉じる" onClick={onDismiss}>
          ×
        </button>
      )}
    </div>
  );
}
