import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import Modal from './Modal';

// In-app replacement for window.confirm. Usage:
//   const confirm = useConfirm();
//   if (!(await confirm({ title: 'Delete company', message: <>Delete <strong>abc</strong>?</> }))) return;
// Pass `action` (async) to run it while the dialog shows a spinner; the promise then resolves after it finishes
// (or rejects with its error, so the caller's try/catch still works).
const ConfirmContext = createContext(null);

export const ConfirmProvider = ({ children }) => {
  const [opts, setOpts] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);

  const confirm = useCallback((o) => new Promise((resolve, reject) => {
    pending.current = { resolve, reject };
    setOpts(typeof o === 'string' ? { message: o } : o);
  }), []);

  const close = (value, error) => {
    const p = pending.current;
    pending.current = null;
    setOpts(null);
    setBusy(false);
    if (!p) return;
    if (error) p.reject(error); else p.resolve(value);
  };

  const onYes = async () => {
    if (busy) return;
    if (!opts.action) return close(true);
    setBusy(true);
    try { await opts.action(); close(true); } catch (e) { close(false, e); }
  };

  const danger = opts?.danger !== false;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal isOpen={!!opts} onClose={() => { if (!busy) close(false); }} title={opts?.title || 'Please confirm'} dismissible>
        {opts && (
          <div>
            <p className="confirm-dialog-message" style={{ fontSize: '0.95rem', color: 'hsl(var(--text-primary))', margin: '0 0 8px', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{opts.message}</p>
            {danger && opts.irreversible !== false && (
              <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: '0 0 20px' }}>This cannot be undone.</p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', flexWrap: 'wrap', marginTop: 16 }}>
              <button type="button" className="btn btn-secondary confirm-dialog-cancel" onClick={() => close(false)} disabled={busy} style={{ padding: '8px 20px' }}>
                {opts.cancelText || (danger ? 'No, Cancel' : 'No')}
              </button>
              <button type="button" autoFocus className={`btn ${danger ? 'btn-danger' : 'btn-primary'} confirm-dialog-confirm`} onClick={onYes} disabled={busy}
                style={{ padding: '8px 20px', ...(danger ? { background: 'hsl(var(--danger))', color: '#fff' } : {}) }}>
                {busy ? <><i className="fa-solid fa-spinner fa-spin"></i> Working…</> : (opts.confirmText || (danger ? 'Yes, Delete' : 'Yes'))}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
};

export const useConfirm = () => useContext(ConfirmContext);
