import React, { useEffect, useRef } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { nextExamYear } from '../utils/exam.js';
import { exportBackup, importBackup } from '../utils/backup.js';
import { dayKey } from '../utils/dates.js';

const SHORTCUTS = [
  ['M', 'マイクのオン・オフ'],
  ['V 長押し', '押している間だけ話す（ミュート中）'],
  ['D', '相手の声を消す・戻す'],
  ['/', 'チャットを書く'],
  ['B', 'サイドバーの開閉'],
  ['?', 'この画面を開く'],
];

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="setting-row">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

export default function SettingsDialog({ settings, onChange, onClose, onToast }) {
  const dialogRef = useRef(null);
  const fileRef = useRef(null);
  const firstYear = nextExamYear();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const canNotify = 'Notification' in window;
  const handleNotify = async (enabled) => {
    if (enabled && (await Notification.requestPermission()) !== 'granted') {
      onToast('ブラウザの設定で通知が拒否されています');
      return;
    }
    onChange({ notify: enabled });
  };

  const handleExport = () => {
    const url = URL.createObjectURL(new Blob([exportBackup()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `watchper-${dayKey()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImport = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      importBackup(await file.text());
      onToast('記録を読み込みました');
    } catch {
      onToast('このファイルは読み込めません。Watchperで保存したファイルを選んでください');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-label="設定"
      onClose={onClose}
      onClick={(e) => e.target === dialogRef.current && onClose()}
    >
      <div className="settings-body">
        <header>
          <h2>設定</h2>
          <button type="button" className="btn-icon" aria-label="閉じる" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <h3>勉強</h3>
        <label className="setting-row">
          <span>
            受験年度
            <small>共通テストと京大二次（2/25）までの日数に使います</small>
          </span>
          <select
            id="select-exam-year"
            className="select"
            value={settings.examYear || firstYear}
            onChange={(e) => onChange({ examYear: Number(e.target.value) })}
          >
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={firstYear + n}>
                {firstYear + n}年
              </option>
            ))}
          </select>
        </label>
        <Toggle
          label="過去問の残り時間を予告"
          hint="30分・10分・5分前に音で知らせます"
          checked={settings.examAlerts}
          onChange={(examAlerts) => onChange({ examAlerts })}
        />
        <Toggle
          label="タイマー中は画面を消さない"
          checked={settings.keepAwake}
          onChange={(keepAwake) => onChange({ keepAwake })}
        />
        <Toggle
          label="終了をデスクトップに通知"
          hint={canNotify ? 'ほかの画面を見ているときに届きます（PC向け）' : 'このブラウザは対応していません'}
          checked={settings.notify && canNotify}
          disabled={!canNotify}
          onChange={handleNotify}
        />

        <h3>睡眠</h3>
        <Toggle
          label="就寝ガード"
          hint="1時間前に予告し、就寝時刻を過ぎるタイマーは始める前に確認します"
          checked={settings.bedtimeOn}
          onChange={(bedtimeOn) => onChange({ bedtimeOn })}
        />
        <label className="setting-row">
          <span>就寝時刻</span>
          <input
            id="input-bedtime"
            className="input"
            type="time"
            value={settings.bedtime}
            disabled={!settings.bedtimeOn}
            onChange={(e) => e.target.value && onChange({ bedtime: e.target.value })}
          />
        </label>

        <h3>記録のバックアップ</h3>
        <p className="hint">
          勉強記録と間違いノートはこの端末だけにあります。機種変更やブラウザのデータ削除に備えて保存できます。
        </p>
        <div className="setting-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExport}>
            <Download size={14} />
            保存
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current.click()}>
            <Upload size={14} />
            読み込み
          </button>
          <input ref={fileRef} id="input-backup" type="file" accept="application/json,.json" hidden onChange={handleImport} />
        </div>

        <h3>キーボード</h3>
        <dl className="shortcut-list">
          {SHORTCUTS.map(([key, text]) => (
            <div key={key}>
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  );
}
