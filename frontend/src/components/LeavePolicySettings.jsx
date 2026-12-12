import React, { useEffect, useState } from 'react';
import api from '../api';
import { useToast } from './Toast';

const TYPES = ['Casual', 'Sick', 'Earned'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// HR: yearly leave quotas, weekend days and the company holiday list. Leave days skip weekends and holidays.
const LeavePolicySettings = () => {
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [newHoliday, setNewHoliday] = useState({ date: '', name: '' });
  const [saving, setSaving] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());

  useEffect(() => {
    api.get('/leaves/settings')
      .then(res => setForm({ quotas: { Casual: '', Sick: '', Earned: '', ...(res.data?.quotas || {}) }, weekendDays: Array.isArray(res.data?.weekendDays) ? res.data.weekendDays : [0, 6], holidays: Array.isArray(res.data?.holidays) ? res.data.holidays : [] }))
      .catch(() => showToast('Could not load the leave policy.', 'error'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return null;

  const addHoliday = () => {
    const name = newHoliday.name.trim();
    if (!newHoliday.date || !name) return showToast('Enter both a date and a holiday name.', 'warning');
    if (form.holidays.some(h => h.date === newHoliday.date)) return showToast('That date is already a holiday.', 'warning');
    setForm({ ...form, holidays: [...form.holidays, { date: newHoliday.date, name }].sort((a, b) => a.date.localeCompare(b.date)) });
    setYear(Number(newHoliday.date.slice(0, 4)));
    setNewHoliday({ date: '', name: '' });
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put('/leaves/settings', { ...form, quotas: Object.fromEntries(TYPES.map(t => [t, Number(form.quotas[t])])) });
      setForm({ quotas: res.data.quotas, weekendDays: res.data.weekendDays, holidays: res.data.holidays });
      showToast('Leave policy saved. Balances now use these settings.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not save the leave policy.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const shown = form.holidays.filter(h => h.date.startsWith(String(year)));
  return (
    <div className="card" id="leave-policy-settings" style={{ marginTop: '24px' }}>
      <div className="card-title">Leave Policy &amp; Holidays</div>
      <p style={{ margin: '0 0 16px', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
        Leave days do not count weekends or holidays. Employee balances use these quotas.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        {TYPES.map(t => (
          <label key={t} className="form-group" style={{ margin: 0 }}>
            <span style={{ fontSize: '0.8rem' }}>{t} leave (days / year)</span>
            <input type="number" min="0" max="365" className="form-control" value={form.quotas[t]}
              onChange={e => setForm({ ...form, quotas: { ...form.quotas, [t]: e.target.value } })} />
          </label>
        ))}
      </div>
      <div style={{ marginBottom: '16px' }}>
        <div style={{ fontSize: '0.8rem', marginBottom: '6px' }}>Weekly off days</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          {DAYS.map((d, i) => (
            <label key={d} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem' }}>
              <input type="checkbox" checked={form.weekendDays.includes(i)}
                onChange={e => setForm({ ...form, weekendDays: e.target.checked ? [...form.weekendDays, i] : form.weekendDays.filter(x => x !== i) })} />
              {d}
            </label>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
        <strong style={{ fontSize: '0.9rem' }}>Holidays</strong>
        <select className="form-control" style={{ width: 'auto' }} value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Holiday year">
          {[year - 1, year, year + 1].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
        {shown.length === 0 && <p style={{ margin: 0, fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>No holidays for {year} yet.</p>}
        {shown.map(h => (
          <div key={h.date} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', borderBottom: '1px solid hsl(var(--border))', padding: '4px 0' }}>
            <span><strong>{new Date(h.date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', weekday: 'short', timeZone: 'UTC' })}</strong> · {h.name}</span>
            <button type="button" className="btn btn-secondary" style={{ padding: '2px 8px', fontSize: '0.75rem' }} aria-label={`Remove ${h.name}`}
              onClick={() => setForm({ ...form, holidays: form.holidays.filter(x => x.date !== h.date) })}>Remove</button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <input type="date" className="form-control" style={{ width: 'auto' }} value={newHoliday.date} onChange={e => setNewHoliday({ ...newHoliday, date: e.target.value })} aria-label="Holiday date" />
        <input type="text" className="form-control" style={{ flex: 1, minWidth: '160px' }} placeholder="Holiday name, e.g. Diwali" maxLength={80}
          value={newHoliday.name} onChange={e => setNewHoliday({ ...newHoliday, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addHoliday(); } }} />
        <button type="button" className="btn btn-secondary" onClick={addHoliday}>Add holiday</button>
      </div>
      <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
        {saving ? <><i className="fa-solid fa-spinner fa-spin"></i> Saving…</> : 'Save Leave Policy'}
      </button>
    </div>
  );
};

export default LeavePolicySettings;
