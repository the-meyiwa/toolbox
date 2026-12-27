import { useState } from 'react';
import { formatFileSize, type StagedAttachmentMeta } from '@runtime/task-router';

export interface ExternalConsentSheetProps {
  attachments: StagedAttachmentMeta[];
  prompt: string;
  oversized?: Array<{ name: string; limitBytes: number }>;
  onConfirm: (rememberForSession: boolean) => void;
  onCancel: () => void;
}

export function ExternalConsentSheet({
  attachments,
  prompt,
  oversized,
  onConfirm,
  onCancel,
}: ExternalConsentSheetProps) {
  const [rememberSession, setRememberSession] = useState(false);
  const hasOversized = Boolean(oversized && oversized.length > 0);

  return (
    <div
      className="tb-mob-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="External file processing consent"
      onClick={onCancel}
    >
      <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="tb-mob-sheet-handle" />
        <div>
          <h3 className="tb-mob-sheet-title">
            {hasOversized ? 'File exceeds Assistant size limit' : 'Send file to Assistant?'}
          </h3>
          <p className="tb-mob-sheet-copy" style={{ marginTop: 6 }}>
            {hasOversized
              ? 'One or more attached files are larger than the Assistant upload limit. Compress or split the file locally first, or remove it before continuing.'
              : 'Toolbox processes files locally whenever possible. Completing this request requires sending the attached file content to an external AI service.'}
          </p>
        </div>

        <div className="tb-mob-card-list">
          {attachments.map((att) => {
            const over = oversized?.find((o) => o.name === att.name);
            return (
              <div key={att.id} className="tb-mob-switch-row" style={{ minHeight: 46 }}>
                <div className="tb-mob-row-text">
                  <span className="tb-mob-row-title" style={{ fontSize: 14 }}>
                    {att.name}
                  </span>
                  <span className="tb-mob-row-sub" style={{ fontSize: 12 }}>
                    {formatFileSize(att.size)}
                    {over ? ` · Limit ${formatFileSize(over.limitBytes)}` : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {!hasOversized && prompt ? (
          <p className="tb-mob-sheet-copy" style={{ fontSize: 13 }}>
            Request: <strong>{prompt}</strong>
          </p>
        ) : null}

        {!hasOversized ? (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              color: 'var(--tb-text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={rememberSession}
              onChange={(e) => setRememberSession(e.target.checked)}
            />
            <span>Allow external file processing for this session</span>
          </label>
        ) : null}

        <div className="tb-mob-sheet-actions">
          {!hasOversized ? (
            <button
              type="button"
              className="tb-mob-btn is-primary"
              onClick={() => onConfirm(rememberSession)}
            >
              Send & continue
            </button>
          ) : null}
          <button type="button" className="tb-mob-btn" onClick={onCancel}>
            {hasOversized ? 'Close' : 'Keep local & cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
