import React, { useState, useEffect, useContext, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AuthContext } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import { downloadPdfDocument } from '../../utils/pdfGenerator';
import api from '../../api';

const ExitModule = ({ searchQuery = '' }) => {
  const { user } = useContext(AuthContext);
  const { showToast } = useToast();

  // Employees work on their own exit case; company KPIs, all-case management, analytics and the audit trail are HR only
  const EMPLOYEE_TABS = ['ess-portal', 'notice-period', 'clearance', 'assets', 'interview', 'settlement', 'no-due', 'documents'];
  const [activeTab, setActiveTab] = useState(user?.role === 'hr' ? 'dashboard' : 'ess-portal');

  // Filters
  const [filterDept, setFilterDept] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');

  // Data States
  const [kpis, setKpis] = useState({
    activeExitRequests: 0,
    newResignations: 0,
    pendingReviews: 0,
    employeesInNoticePeriod: 0,
    clearanceInProgress: 0,
    pendingClearances: 0,
    pendingFF: 0,
    completedExits: 0
  });
  const [exitReasons, setExitReasons] = useState([]);

  const [resignations, setResignations] = useState([]);

  const [noticePeriods, setNoticePeriods] = useState([]);

  const [clearances, setClearances] = useState([]);

  const [assets, setAssets] = useState([]);

  const [interviews, setInterviews] = useState([]);

  const [settlements, setSettlements] = useState([]);

  const [historyLogs, setHistoryLogs] = useState([]);

  // Modal States
  const [showResignModal, setShowResignModal] = useState(false);
  const [showClearanceModal, setShowClearanceModal] = useState(false);
  const [showInterviewModal, setShowInterviewModal] = useState(false);
  const [showFfsModal, setShowFfsModal] = useState(false);

  // Form Inputs
  const [newResignation, setNewResignation] = useState({ reasonCategory: 'Career Growth', proposedLwd: '', reasonDetails: '' });
  const [newInterview, setNewInterview] = useState({ exitId: '', employeeId: '', employeeName: '', overallSatisfactionScore: '', primaryReason: '', feedbackComments: '' });
  const [newFfs, setNewFfs] = useState({ exitId: '', employeeId: '', employeeName: '', pendingSalary: '', leaveEncashmentAmount: '', gratuityAmount: '', noticePayRecovery: 0, loanRecovery: 0 });
  const [selectedExitCaseId, setSelectedExitCaseId] = useState('');

  // Keep the F&F form's exit case in sync with the dropdown: when the loaded exit cases don't include the
  // current one, the <select> shows the first option, so the submitted case must match it (Bug 041)
  useEffect(() => {
    if (resignations.length > 0 && !resignations.some((r) => r.exitId === newFfs.exitId)) {
      const first = resignations[0];
      setNewFfs((prev) => ({ ...prev, exitId: first.exitId, employeeId: first.employeeId, employeeName: first.employeeName }));
    }
  }, [resignations]);

  const selectedExitCase = resignations.find((r) => r.exitId === selectedExitCaseId) || resignations[0];
  const isHR = user?.role === 'hr';

  // Clearance status of the selected exit case, from its department clearance records.
  const [ndc, setNdc] = useState(null);
  const [ndcBusy, setNdcBusy] = useState(false);
  const selectedExitId = selectedExitCase?.exitId;
  useEffect(() => {
    if (!selectedExitId || (activeTab !== 'no-due' && activeTab !== 'documents')) return;
    let live = true;
    setNdc(null);
    api.get(`/exit/no-due/${selectedExitId}`)
      .then((res) => { if (live) setNdc(res.data); })
      .catch(() => { if (live) showToast('Could not load the clearance status.', 'error'); });
    return () => { live = false; };
  }, [activeTab, selectedExitId]);

  const ndcAction = async (path, okMsg) => {
    setNdcBusy(true);
    try {
      const res = await api.post(path);
      setNdc(res.data);
      showToast(okMsg, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not complete the request. Please try again.', 'error');
    } finally {
      setNdcBusy(false);
    }
  };

  // On Hold / Rejected need a reason, so they go through the remarks dialog; Approve is direct.
  const [clearanceDecision, setClearanceDecision] = useState(null); // { c, status, remarks }
  const [decisionBusy, setDecisionBusy] = useState(false);
  const handleClearanceDecision = async (c, status = 'Approved', remarks = '') => {
    if (status !== 'Approved' && !remarks.trim()) { showToast('Please enter the reason in Remarks.', 'error'); return; }
    setDecisionBusy(true);
    try {
      const res = await api.put(`/exit/clearance/${c.clearanceId}`, { clearanceStatus: status, remarks });
      setClearances((prev) => prev.map((x) => (x.clearanceId === c.clearanceId ? res.data : x)));
      setClearanceDecision(null);
      showToast(`${c.departmentName} clearance ${status === 'Approved' ? 'approved' : status === 'Rejected' ? 'rejected' : 'put on hold'}.`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not update the clearance. Please try again.', 'error');
    } finally {
      setDecisionBusy(false);
    }
  };

  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  // The page shows placeholder bars (.is-loading in index.css) while this runs, not zeros.
  const [loading, setLoading] = useState(true);
  // Function declaration (hoisted) because the load effect above calls it
  async function fetchData() {
    setLoading(true);
    try { await fetchDataInner(); } finally { setLoading(false); }
  };
  const fetchDataInner = async () => {
    try {
      if (activeTab === 'dashboard') {
        const res = await api.get('/exit/dashboard');
        if (res.data && res.data.kpis) setKpis(res.data.kpis);
        setExitReasons(res.data?.charts?.exitReasons || []);
      } else if (['ess-portal', 'hr-exits', 'no-due', 'documents'].includes(activeTab)) {
        const res = await api.get('/exit/resignations');
        if (Array.isArray(res.data)) setResignations(res.data);
      } else if (activeTab === 'notice-period') {
        const res = await api.get('/exit/notice-period');
        if (Array.isArray(res.data)) setNoticePeriods(res.data);
      } else if (activeTab === 'clearance') {
        const res = await api.get('/exit/clearance');
        if (Array.isArray(res.data)) setClearances(res.data);
      } else if (activeTab === 'assets') {
        const res = await api.get('/exit/assets');
        if (res.data && res.data.assets) setAssets(res.data.assets);
      } else if (activeTab === 'interview') {
        const [res, exitsRes] = await Promise.all([api.get('/exit/interview'), api.get('/exit/resignations')]);
        if (Array.isArray(res.data)) setInterviews(res.data);
        if (Array.isArray(exitsRes.data)) setResignations(exitsRes.data);
      } else if (activeTab === 'settlement') {
        const [res, exitsRes] = await Promise.all([api.get('/exit/settlement'), api.get('/exit/resignations')]);
        if (Array.isArray(exitsRes.data)) setResignations(exitsRes.data);
        if (Array.isArray(res.data)) {
          const seen = new Set();
          const deduped = [];
          for (const s of res.data) {
            const key = s.exitId || s.settlementId;
            if (!seen.has(key)) {
              seen.add(key);
              deduped.push(s);
            }
          }
          setSettlements(deduped);
        }
      } else if (activeTab === 'history') {
        const res = await api.get('/exit/history');
        if (Array.isArray(res.data)) setHistoryLogs(res.data);
      }
    } catch (err) {
      showToast('Could not load exit module data. Please refresh.', 'error');
    }
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingFfsRef = useRef(false);

  const handleCreateResignation = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await api.post('/exit/resignations', newResignation);
      showToast('Resignation submitted successfully. Exit request generated.', 'success');
      setResignations([res.data, ...resignations]);
      setShowResignModal(false);
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not save. Please check the details and try again.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateInterview = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await api.post('/exit/interview', newInterview);
      showToast('Exit interview feedback recorded successfully.', 'success');
      setInterviews([res.data, ...interviews]);
      setShowInterviewModal(false);
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not save. Please check the details and try again.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateFfs = async (e) => {
    e.preventDefault();
    if (submittingFfsRef.current || isSubmitting) return;
    submittingFfsRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await api.post('/exit/settlement/calculate', newFfs, { timeout: 30000 });
      showToast('Full & Final Settlement calculated and approved.', 'success');
      setSettlements((prev) => {
        const exitKey = res.data.exitId || newFfs.exitId;
        const settlementKey = res.data.settlementId;
        const filtered = prev.filter(
          (s) => s.settlementId !== settlementKey && s.exitId !== exitKey
        );
        return [res.data, ...filtered];
      });
      setShowFfsModal(false);
    } catch (err) {
      // Bug 041: the server answered with an error, so nothing was saved; don't fake a row
      if (err.response && err.response.status !== 0) { // status 0 = no answer (api.js timeout marker)
        showToast(err.response.data?.message || 'Failed to calculate F&F settlement.', 'error');
        return;
      }
      // Timeout / network error: the server may still have saved it, so reload the register instead of inserting a fake row
      try {
        const listRes = await api.get('/exit/settlement');
        if (Array.isArray(listRes.data)) {
          const seen = new Set();
          setSettlements(listRes.data.filter((s) => {
            const key = s.exitId || s.settlementId;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }));
          showToast('F&F request timed out; register refreshed from server.', 'info');
          setShowFfsModal(false);
          return;
        }
      } catch (refetchErr) {
        // Server unreachable: nothing to show
      }
      showToast('Could not reach the server. The settlement was not saved; please try again.', 'error');
    } finally {
      setIsSubmitting(false);
      submittingFfsRef.current = false;
    }
  };

  // Nav Items array matching spec
  const menuTabs = [
    { id: 'dashboard', label: 'Exit Dashboard', icon: 'fa-chart-pie' },
    { id: 'ess-portal', label: 'Employee Exit Portal', icon: 'fa-user-minus' },
    { id: 'hr-exits', label: 'HR Exit Management', icon: 'fa-user-gear' },
    { id: 'notice-period', label: 'Notice Period Tracker', icon: 'fa-clock' },
    { id: 'clearance', label: 'Department Clearances', icon: 'fa-list-check' },
    { id: 'assets', label: 'Asset Recovery & IT Revocation', icon: 'fa-laptop-code' },
    { id: 'interview', label: 'Exit Interview', icon: 'fa-comments' },
    { id: 'settlement', label: 'Full & Final (F&F)', icon: 'fa-calculator' },
    { id: 'no-due', label: 'No Due Certificate', icon: 'fa-certificate' },
    { id: 'documents', label: 'Exit Documents Center', icon: 'fa-folder-open' },
    { id: 'analytics', label: 'Exit Analytics & Reports', icon: 'fa-chart-line' },
    { id: 'history', label: 'Audit History', icon: 'fa-timeline' }
  ];

  return (
    <div className={`module-container p-6${loading ? ' is-loading' : ''}`} aria-busy={loading} style={{ background: 'hsl(var(--bg-main))', minHeight: '100vh', color: 'hsl(var(--text-primary))' }}>
      
      {/* Module Title Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <i className="fa-solid fa-door-open" style={{ fontSize: '1.6rem', color: 'hsl(var(--primary))' }}></i>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0 }}>Exit Workflow & Full & Final (F&F)</h1>
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
            Enterprise end-to-end separation lifecycle: Resignations, Notice Period, Department Clearances, Asset Recovery, Exit Interviews, F&F Settlement & Exit Letters.
          </p>
        </div>

        {/* Global Action Buttons */}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button className="btn btn-secondary" onClick={() => setShowInterviewModal(true)}>
            <i className="fa-solid fa-comments" style={{ marginRight: '6px' }}></i> Exit Interview
          </button>
          <button className="btn btn-primary" onClick={() => setShowResignModal(true)}>
            <i className="fa-solid fa-paper-plane" style={{ marginRight: '6px' }}></i> Submit Resignation
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs Bar */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid hsl(var(--border))', paddingBottom: '12px', marginBottom: '24px', overflowX: 'auto' }}>
        {menuTabs.filter((t) => user?.role === 'hr' || EMPLOYEE_TABS.includes(t.id)).map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              background: activeTab === t.id ? 'hsl(var(--primary))' : 'hsl(var(--bg-card))',
              color: activeTab === t.id ? '#ffffff' : 'hsl(var(--text-secondary))',
              boxShadow: activeTab === t.id ? '0 4px 12px rgba(99, 102, 241, 0.25)' : 'none',
              transition: 'all 0.2s ease'
            }}
          >
            <i className={`fa-solid ${t.icon}`}></i>
            {t.label}
          </button>
        ))}
      </div>

      {/* ======================================================== */}
      {/* 1. EXIT DASHBOARD VIEW                                   */}
      {/* ======================================================== */}
      {activeTab === 'dashboard' && (
        <div>
          {/* KPI Cards Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>ACTIVE EXITS</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.activeExitRequests}</h2>
              <span style={{ fontSize: '0.75rem', color: '#6366f1', fontWeight: 600 }}>In Separation Lifecycle</span>
            </div>

            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>NEW RESIGNATIONS</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.newResignations}</h2>
              <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>Pending Approval</span>
            </div>

            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>IN NOTICE PERIOD</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.employeesInNoticePeriod}</h2>
              <span style={{ fontSize: '0.75rem', color: '#f59e0b', fontWeight: 600 }}>Serving Notice</span>
            </div>

            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>PENDING CLEARANCES</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.pendingClearances}</h2>
              <span style={{ fontSize: '0.75rem', color: '#ec4899', fontWeight: 600 }}>IT / Admin / Finance</span>
            </div>

            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>PENDING F&F</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.pendingFF}</h2>
              <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>Ready for Settlement</span>
            </div>

            <div className="card" style={{ padding: '16px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))' }}>COMPLETED EXITS</span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 4px 0' }}>{kpis.completedExits}</h2>
              <span style={{ fontSize: '0.75rem', color: '#10b981', fontWeight: 600 }}>Separated FY 26-27</span>
            </div>
          </div>

          {/* Attrition & Exit Reason Analytics */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(400px, 100%), 1fr))', gap: '20px', marginBottom: '24px' }}>
            <div className="card" style={{ padding: '20px' }}>
              <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Resignation Reasons</span>
                <i className="fa-solid fa-chart-pie" style={{ color: 'hsl(var(--primary))' }}></i>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '16px' }}>
                {exitReasons.length === 0 && (
                  <span style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>No resignations recorded yet.</span>
                )}
                {exitReasons.map((item) => (
                  <div key={item.reason}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '4px', fontWeight: 600 }}>
                      <span>{item.reason}</span>
                      <span>{item.count} ({item.pct}%)</span>
                    </div>
                    <div style={{ height: '8px', background: 'rgba(255,255,255,0.08)', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${item.pct}%`, height: '100%', background: '#6366f1', borderRadius: '4px' }}></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card" style={{ padding: '20px' }}>
              <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Separation Workflow Milestones</span>
                <i className="fa-solid fa-list-check" style={{ color: 'hsl(var(--primary))' }}></i>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' }}>
                {[
                  { stage: '1. Resignation Submission', count: `${kpis.newResignations} submitted`, desc: 'Employee proposed LWD & reason details', icon: 'fa-paper-plane' },
                  { stage: '2. Manager & HR Review', count: `${kpis.pendingReviews} in review`, desc: 'Retention discussion & LWD confirmation', icon: 'fa-user-check' },
                  { stage: '3. Department Clearances', count: `${kpis.clearanceInProgress} in progress`, desc: 'IT, Admin, Security, Finance checklists', icon: 'fa-shield' },
                  { stage: '4. Exit Interview & F&F', count: `${kpis.pendingFF} pending`, desc: 'Settlement calculation & No Due Certificate', icon: 'fa-calculator' }
                ].map((s) => (
                  <div key={s.stage} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <i className={`fa-solid ${s.icon}`} style={{ color: 'hsl(var(--primary))' }}></i>
                      <div>
                        <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{s.stage}</div>
                        <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>{s.desc}</div>
                      </div>
                    </div>
                    <span className="badge badge-secondary">{s.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. EMPLOYEE EXIT PORTAL (ESS) & HR EXITS                 */}
      {/* ======================================================== */}
      {(activeTab === 'ess-portal' || activeTab === 'hr-exits') && (
        <div className="card p-5">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontWeight: 700 }}>Resignation Requests & Active Exits Directory</h3>
            <button className="btn btn-primary" onClick={() => setShowResignModal(true)}>
              <i className="fa-solid fa-plus"></i> Submit Resignation
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Exit Request No</th>
                  <th>Employee Name</th>
                  <th>Department</th>
                  <th>Resignation Date</th>
                  <th>Proposed LWD</th>
                  <th>Reason</th>
                  <th>Coordinator</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {resignations.map((r) => (
                  <tr key={r.exitId}>
                    <td><strong>{r.exitId}</strong></td>
                    <td>{r.employeeName} ({r.employeeId})</td>
                    <td>{r.department}</td>
                    <td>{r.resignationDate}</td>
                    <td><strong>{r.proposedLwd}</strong></td>
                    <td><span className="badge" style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1' }}>{r.reasonCategory}</span></td>
                    <td>{r.exitCoordinator}</td>
                    <td><span className={`badge ${r.status === 'Notice Active' ? 'badge-warning' : 'badge-primary'}`}>{r.status}</span></td>
                    <td>
                      <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.75rem' }} onClick={() => { setSelectedExitCaseId(r.exitId); setActiveTab('no-due'); }}>
                        <i className="fa-solid fa-folder-open"></i> Manage
                      </button>
                    </td>
                  </tr>
                ))}
                {resignations.length === 0 && (
                  <tr><td colSpan="9" style={{ textAlign: 'center', padding: '20px', color: 'hsl(var(--text-secondary))' }}>No resignations on record.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. NOTICE PERIOD TRACKER VIEW                            */}
      {/* ======================================================== */}
      {activeTab === 'notice-period' && (
        <div className="card p-5">
          <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>Notice Period Tracking & Exception Management</h3>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Notice ID</th>
                  <th>Exit ID</th>
                  <th>Employee Name</th>
                  <th>Policy Notice</th>
                  <th>Remaining Days</th>
                  <th>Notice Start Date</th>
                  <th>Last Working Day</th>
                  <th>Buyout Requested</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {noticePeriods.map((n) => (
                  <tr key={n.noticeId}>
                    <td><strong>{n.noticeId}</strong></td>
                    <td>{n.exitId}</td>
                    <td>{n.employeeName}</td>
                    <td>{n.policyNoticeDays} Days</td>
                    <td><strong style={{ color: '#f59e0b' }}>{n.remainingDays} Days Left</strong></td>
                    <td>{n.noticeStartDate}</td>
                    <td><strong>{n.lastWorkingDay}</strong></td>
                    <td>{n.buyoutRequested ? <span className="badge badge-warning">Yes</span> : 'No'}</td>
                    <td><span className="badge badge-success">{n.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. DEPARTMENT CLEARANCES VIEW                            */}
      {/* ======================================================== */}
      {activeTab === 'clearance' && (
        <div className="card p-5">
          <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>Multi-Department No Due Clearance Tasks</h3>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', minWidth: '850px', tableLayout: 'fixed', fontSize: '0.85rem', borderCollapse: 'collapse' }}>
              <colgroup>
                <col style={{ width: '11%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '17%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '13%' }} />
              </colgroup>
              <thead>
                <tr style={{ borderBottom: '2px solid hsl(var(--border))' }}>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>Clearance ID</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>Exit ID</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle' }}>Clearance Department</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle' }}>Approver Name</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>Action Date</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle' }}>Remarks / Handover Notes</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle' }}>Status</th>
                  <th style={{ padding: '12px 10px', textAlign: 'left', verticalAlign: 'middle' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {clearances.map((c) => (
                  <tr key={c.clearanceId} style={{ borderBottom: '1px solid hsl(var(--border))' }}>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}><strong>{c.clearanceId}</strong></td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>{c.exitId}</td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', overflowWrap: 'break-word', wordBreak: 'break-word' }}><strong style={{ color: 'hsl(var(--primary))' }}>{c.departmentName}</strong></td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', overflowWrap: 'break-word', wordBreak: 'break-word' }}>{c.approverName || '—'}</td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>{c.actionDate ? fmtDate(c.actionDate) : 'Pending'}</td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', overflowWrap: 'break-word', wordBreak: 'break-word' }}>{c.remarks}</td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}><span className={`badge ${c.clearanceStatus === 'Approved' ? 'badge-success' : c.clearanceStatus === 'Rejected' ? 'badge-danger' : 'badge-warning'}`}>{c.clearanceStatus}</span></td>
                    <td style={{ padding: '12px 10px', verticalAlign: 'middle' }}>
                      {c.clearanceStatus !== 'Approved' ? (isHR ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <button id={`btn-clr-approve-${c.clearanceId}`} className="btn btn-primary" style={{ padding: '4px 8px', fontSize: '0.75rem', whiteSpace: 'nowrap' }} disabled={decisionBusy} onClick={() => handleClearanceDecision(c)}>
                            Approve
                          </button>
                          {c.clearanceStatus !== 'On Hold' && (
                            <button id={`btn-clr-hold-${c.clearanceId}`} className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.75rem', whiteSpace: 'nowrap' }} disabled={decisionBusy} onClick={() => setClearanceDecision({ c, status: 'On Hold', remarks: '' })}>
                              On Hold
                            </button>
                          )}
                          {c.clearanceStatus !== 'Rejected' && (
                            <button id={`btn-clr-reject-${c.clearanceId}`} className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.75rem', whiteSpace: 'nowrap', color: '#dc2626' }} disabled={decisionBusy} onClick={() => setClearanceDecision({ c, status: 'Rejected', remarks: '' })}>
                              Reject
                            </button>
                          )}
                        </div>
                      ) : <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>Awaiting {c.departmentName}</span>
                      ) : (
                        <span className="badge badge-success">Completed</span>
                      )}
                    </td>
                  </tr>
                ))}
                {clearances.length === 0 && (
                  <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>No clearance checklists yet. HR starts one from the No Due Certificate tab.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {clearanceDecision && createPortal(
            <div className="modal-backdrop active" role="dialog" aria-modal="true" aria-labelledby="clr-decision-title" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999 }}>
              <form className="modal-content" style={{ width: '440px', maxWidth: '95vw', background: 'hsl(var(--bg-card))', padding: '24px', borderRadius: '12px', color: 'hsl(var(--text-primary))' }}
                onSubmit={(e) => { e.preventDefault(); handleClearanceDecision(clearanceDecision.c, clearanceDecision.status, clearanceDecision.remarks); }}>
                <h3 id="clr-decision-title" style={{ margin: '0 0 6px 0' }}>{clearanceDecision.status === 'Rejected' ? 'Reject' : 'Put on hold'}: {clearanceDecision.c.departmentName} clearance</h3>
                <p style={{ margin: '0 0 14px 0', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>{clearanceDecision.c.clearanceId} · Exit {clearanceDecision.c.exitId}. The certificate cannot be issued until this department approves.</p>
                <label htmlFor="clr-decision-remarks" style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Remarks (reason) *</label>
                <textarea id="clr-decision-remarks" className="form-control" rows={3} maxLength={500} required autoFocus value={clearanceDecision.remarks}
                  onChange={(e) => setClearanceDecision({ ...clearanceDecision, remarks: e.target.value })} placeholder="e.g. Laptop not yet returned" style={{ width: '100%', marginBottom: '16px' }} />
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setClearanceDecision(null)} disabled={decisionBusy}>Cancel</button>
                  <button type="submit" id="btn-confirm-clr-decision" className="btn btn-primary" style={clearanceDecision.status === 'Rejected' ? { background: '#dc2626', borderColor: '#dc2626' } : undefined} disabled={decisionBusy || !clearanceDecision.remarks.trim()}>
                    {decisionBusy ? 'Saving…' : clearanceDecision.status === 'Rejected' ? 'Reject' : 'Put on hold'}
                  </button>
                </div>
              </form>
            </div>, document.body
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. ASSET RECOVERY & IT REVOCATION VIEW                   */}
      {/* ======================================================== */}
      {activeTab === 'assets' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '20px' }}>
          <div className="card p-5">
            <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>Company Asset Return Register</h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th>Asset Name</th>
                    <th>Category</th>
                    <th>Serial / Tag No</th>
                    <th>Status</th>
                    <th>Recovery (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a.assetReturnId}>
                      <td><strong>{a.assetName}</strong></td>
                      <td>{a.category}</td>
                      <td>{a.assetSerialNo}</td>
                      <td><span className="badge badge-success">{a.status}</span></td>
                      <td>₹{a.recoveryAmount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card p-5">
            <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>IT & Security Systems Revocation Checklist</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[
                { system: 'Corporate GSuite / Microsoft 365 Email', status: 'Revoked', icon: 'fa-envelope-circle-check' },
                { system: 'VPN & Internal Network Tunnel Access', status: 'Revoked', icon: 'fa-shield-halved' },
                { system: 'SAP ERP & Finance Ledger Authorizations', status: 'Revoked', icon: 'fa-database' },
                { system: 'HR O HRMS Portal Login Access', status: 'Scheduled on LWD', icon: 'fa-user-lock' },
                { system: 'Biometric Gate Pass & Locker Access', status: 'Revoked', icon: 'fa-fingerprint' }
              ].map((s) => (
                <div key={s.system} style={{ padding: '12px 14px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <i className={`fa-solid ${s.icon}`} style={{ color: 'hsl(var(--primary))' }}></i>
                    <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{s.system}</span>
                  </div>
                  <span className="badge badge-success">{s.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 6. EXIT INTERVIEW VIEW                                   */}
      {/* ======================================================== */}
      {activeTab === 'interview' && (
        <div className="card p-5">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontWeight: 700 }}>Digital Exit Interview Records & Feedback</h3>
            <button className="btn btn-primary" onClick={() => setShowInterviewModal(true)}>
              <i className="fa-solid fa-comments"></i> Record Exit Interview
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Interview ID</th>
                  <th>Employee Name</th>
                  <th>Interviewer</th>
                  <th>Date</th>
                  <th>Satisfaction Rating</th>
                  <th>Primary Reason</th>
                  <th>Feedback Comments</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {interviews.map((i) => (
                  <tr key={i.interviewId}>
                    <td><strong>{i.interviewId}</strong></td>
                    <td>{i.employeeName}</td>
                    <td>{i.interviewerName}</td>
                    <td>{i.scheduledDate}</td>
                    <td><span className="badge badge-success">⭐ {i.overallSatisfactionScore} / 5</span></td>
                    <td><span className="badge" style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1' }}>{i.primaryReason}</span></td>
                    <td>{i.feedbackComments}</td>
                    <td><span className="badge badge-success">{i.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 7. FULL & FINAL SETTLEMENT (F&F) VIEW                   */}
      {/* ======================================================== */}
      {activeTab === 'settlement' && (
        <div className="card p-5">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontWeight: 700 }}>Automated Full & Final (F&F) Settlement Register</h3>
            <button className="btn btn-primary" onClick={() => setShowFfsModal(true)}>
              <i className="fa-solid fa-calculator"></i> Calculate F&F Settlement
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Settlement ID</th>
                  <th>Employee Name</th>
                  <th>LWD</th>
                  <th>Total Earnings (₹)</th>
                  <th>Total Deductions (₹)</th>
                  <th>Net Settlement (₹)</th>
                  <th>Clearances</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const seen = new Set();
                  const dedupedSettlements = settlements.filter((s) => {
                    const id = s.exitId || s.settlementId;
                    if (seen.has(id)) return false;
                    seen.add(id);
                    return true;
                  });
                  return dedupedSettlements.map((s) => (
                    <tr key={s.settlementId}>
                      <td><strong>{s.settlementId}</strong></td>
                      <td>{s.employeeName} ({s.employeeId})</td>
                      <td>{typeof s.lastWorkingDay === 'string' ? s.lastWorkingDay.split('T')[0] : s.lastWorkingDay}</td>
                      <td>₹{(s.totalEarnings || 0).toLocaleString()}</td>
                      <td>₹{(s.totalDeductions || 0).toLocaleString()}</td>
                      <td><strong style={{ color: '#10b981', fontSize: '0.95rem' }}>₹{(s.netSettlementAmount || 0).toLocaleString()}</strong></td>
                      <td>{s.clearanceVerified ? <span className="badge badge-success">Verified</span> : <span className="badge badge-warning">Pending</span>}</td>
                      <td><span className="badge badge-success">{s.status}</span></td>
                      <td>
                        <button
                          id={`btn-download-fnf-${s.settlementId}`}
                          className="btn btn-secondary"
                          style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                          onClick={() => {
                            showToast(`Generating F&F Statement PDF for ${s.employeeName}...`, 'info');
                            downloadPdfDocument({
                              title: 'FULL & FINAL (F&F) SETTLEMENT STATEMENT',
                              subtitle: 'Corporate Finance & Separation Settlement Voucher',
                              docNumber: s.settlementId,
                              recipient: `${s.employeeName} (${s.employeeId})`,
                              metadata: [
                                { label: 'Settlement ID', value: s.settlementId },
                                { label: 'Employee Name', value: s.employeeName },
                                { label: 'Employee ID', value: s.employeeId },
                                { label: 'Last Working Day', value: typeof s.lastWorkingDay === 'string' ? s.lastWorkingDay.split('T')[0] : String(s.lastWorkingDay) },
                                { label: 'Clearance Status', value: s.clearanceVerified ? 'Verified & Cleared' : 'Pending Verification' },
                                { label: 'Payment Status', value: s.status }
                              ],
                              sections: [
                                {
                                  heading: 'Earnings & Deductions Breakdown',
                                  table: {
                                    headers: ['Component', 'Type', 'Amount (INR)'],
                                    colWidths: [200, 140, 155],
                                    rows: [
                                      ['Pending Salary', 'Earning', `Rs. ${(s.pendingSalary || 0).toLocaleString()}`],
                                      ['Leave Encashment', 'Earning', `Rs. ${(s.leaveEncashmentAmount || 0).toLocaleString()}`],
                                      ['Gratuity Benefit', 'Earning', `Rs. ${(s.gratuityAmount || 0).toLocaleString()}`],
                                      ['Notice Pay Recovery', 'Deduction', `Rs. ${(s.noticePayRecovery || 0).toLocaleString()}`],
                                      ['Net Payable Settlement Amount', 'Total Net', `Rs. ${(s.netSettlementAmount || 0).toLocaleString()}`]
                                    ]
                                  }
                                },
                                {
                                  heading: 'Final Settlement Authorization',
                                  paragraphs: [
                                    'The net settlement amount stated above represents the final and absolute discharge of all liabilities arising out of employment with HR O Corp.',
                                    'Payment has been authorized for disbursement into the employee registered bank account on record.'
                                  ]
                                }
                              ],
                              footer: 'Authorized Finance & Payroll Controller - Digitally Locked'
                            }, `FnF_Settlement_${s.employeeName.replace(/\s+/g, '_')}_${s.settlementId}.pdf`);
                            showToast(`F&F Settlement Statement downloaded for ${s.employeeName}.`, 'success');
                          }}
                        >
                          <i className="fa-solid fa-file-pdf"></i> F&F Sheet
                        </button>
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 8. NO DUE CERTIFICATE & EXIT DOCUMENTS VIEWS             */}
      {/* ======================================================== */}
      {(activeTab === 'no-due' || activeTab === 'documents') && !selectedExitCase && (
        <div className="card p-5" style={{ color: 'hsl(var(--text-secondary))' }}>No exit cases yet. Documents are prepared once a resignation is on record.</div>
      )}
      {(activeTab === 'no-due' || activeTab === 'documents') && selectedExitCase && (
        <div>
          {/* Target Exit Case Selector Bar */}
          <div className="card p-4 mb-4" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px', background: 'rgba(99,102,241,0.04)', border: '1px solid rgba(99,102,241,0.2)' }}>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase' }}>Selected Exit Case for Documentation</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: '2px' }}>
                {selectedExitCase.employeeName} ({selectedExitCase.employeeId}) &mdash; <span style={{ color: 'hsl(var(--primary))' }}>{selectedExitCase.exitId}</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label htmlFor="select-ndc-exit-case" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Select Employee / Exit:</label>
              <select
                id="select-ndc-exit-case"
                className="form-control"
                value={selectedExitCaseId}
                onChange={(e) => setSelectedExitCaseId(e.target.value)}
                style={{ minWidth: '280px', fontSize: '0.82rem' }}
              >
                {resignations.map((r) => (
                  <option key={r.exitId} value={r.exitId}>
                    {r.employeeName} ({r.employeeId}) - {r.exitId} [{r.department}]
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!ndc ? (
            <div className="card p-5" role="status" style={{ color: 'hsl(var(--text-secondary))' }}><i className="fa-solid fa-spinner fa-spin"></i> Loading clearance status…</div>
          ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: '20px' }}>
            <div className="card p-5" id="ndc-panel">
              <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>No Due Certificate (NDC)</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                <strong style={{ fontSize: '1rem', color: 'hsl(var(--primary))' }}>{ndc.certificate ? ndc.certificate.certificateNumber : 'Not issued'}</strong>
                {ndc.certificate ? <span className="badge badge-success">Issued {fmtDate(ndc.certificate.issuedDate)}</span>
                  : !ndc.started ? <span className="badge badge-secondary">Clearance not started</span>
                  : ndc.allCleared ? <span className="badge badge-success">All clearances approved</span>
                  : <span className="badge badge-warning">{ndc.pending.length} of {ndc.required.length} pending</span>}
              </div>
              <p style={{ margin: '0 0 4px 0', fontSize: '0.85rem' }}>Employee: <strong>{selectedExitCase.employeeName} ({selectedExitCase.employeeId})</strong></p>
              <p style={{ margin: '0 0 12px 0', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>Last Working Day: <strong>{fmtDate(selectedExitCase.approvedLwd || selectedExitCase.proposedLwd)}</strong></p>
              {ndc.started && (
                <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 14px 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {ndc.required.map((dept) => {
                    const c = ndc.clearances.find((x) => x.departmentName === dept);
                    const ok = c?.clearanceStatus === 'Approved';
                    return (
                      <li key={dept} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.82rem' }}>
                        <span><i className={`fa-solid ${ok ? 'fa-circle-check' : 'fa-clock'}`} style={{ color: ok ? '#10b981' : '#f59e0b', marginRight: '6px' }}></i>{dept}</span>
                        <span style={{ color: 'hsl(var(--text-secondary))', textAlign: 'right' }}>{ok ? `${c.approverName || ''} · ${fmtDate(c.actionDate)}` : `${c?.clearanceStatus || 'Not started'}${c?.remarks ? ` · ${c.remarks}` : ''}`}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!ndc.started && (
                <p style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', margin: '0 0 14px 0' }}>
                  No department clearances are on record for this exit case. Required: {ndc.required.join(', ')}.
                </p>
              )}
              {ndc.started && !ndc.allCleared && !ndc.certificate && (
                <p style={{ fontSize: '0.82rem', color: '#b45309', margin: '0 0 14px 0' }}>Waiting for: {ndc.pending.join(', ')}. The certificate can be issued once every department has approved.</p>
              )}
              {isHR && !ndc.started && (
                <button id="btn-start-clearance" className="btn btn-primary" style={{ width: '100%', fontSize: '0.82rem' }} disabled={ndcBusy}
                  onClick={() => ndcAction(`/exit/clearance/start/${selectedExitCase.exitId}`, 'Clearance checklist created.')}>
                  <i className="fa-solid fa-list-check" style={{ marginRight: '6px' }}></i> Start Clearance Checklist
                </button>
              )}
              {isHR && ndc.started && !ndc.certificate && (
                <button id="btn-issue-ndc" className="btn btn-primary" style={{ width: '100%', fontSize: '0.82rem' }} disabled={ndcBusy || !ndc.allCleared}
                  title={ndc.allCleared ? '' : 'All required clearances must be approved first'}
                  onClick={() => ndcAction(`/exit/no-due/${selectedExitCase.exitId}`, 'No Due Certificate issued.')}>
                  <i className="fa-solid fa-certificate" style={{ marginRight: '6px' }}></i> Issue No Due Certificate
                </button>
              )}
              {ndc.certificate && (
                <button
                  id="btn-download-ndc-pdf"
                  className="btn btn-primary"
                  style={{ width: '100%', fontSize: '0.82rem' }}
                  onClick={() => {
                    downloadPdfDocument({
                      title: 'NO DUE CERTIFICATE',
                      subtitle: 'Exit Clearance Record',
                      docNumber: ndc.certificate.certificateNumber,
                      recipient: `${ndc.certificate.employeeName} (${ndc.certificate.employeeId})`,
                      metadata: [
                        { label: 'Employee Name', value: ndc.certificate.employeeName },
                        { label: 'Employee ID', value: ndc.certificate.employeeId },
                        { label: 'Department', value: ndc.certificate.department },
                        { label: 'Last Working Day', value: fmtDate(ndc.certificate.lastWorkingDay) },
                        { label: 'Issued On', value: fmtDate(ndc.certificate.issuedDate) }
                      ],
                      sections: [
                        {
                          heading: 'Department Clearance Sign-offs',
                          table: {
                            headers: ['Department', 'Approved By', 'Status', 'Date'],
                            colWidths: [130, 140, 110, 115],
                            rows: ndc.clearances.map((c) => [c.departmentName, c.approverName || '—', c.clearanceStatus, fmtDate(c.actionDate)])
                          }
                        },
                        {
                          heading: 'Confirmation',
                          paragraphs: [`Every required department (${ndc.required.join(', ')}) has recorded its clearance for this employee.`]
                        }
                      ],
                      footer: 'Generated from the clearance records in HR Orbit'
                    }, `No_Due_Certificate_${ndc.certificate.employeeId}.pdf`);
                  }}
                >
                  <i className="fa-solid fa-download" style={{ marginRight: '6px' }}></i> Download NDC PDF
                </button>
              )}
            </div>

            <div className="card p-5">
              <h3 style={{ margin: '0 0 16px 0', fontWeight: 700 }}>Exit Letters</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {[
                  { type: 'Relieving Letter', idBtn: 'btn-generate-relieving', desc: 'Confirms release and the last working day', icon: 'fa-envelope-open-text', ready: !!ndc.certificate, why: 'Available once the No Due Certificate is issued' },
                  { type: 'Experience Certificate', idBtn: 'btn-generate-experience', desc: 'Tenure and designation', icon: 'fa-award', ready: !!ndc.certificate, why: 'Available once the No Due Certificate is issued' },
                  { type: 'Full & Final Statement', idBtn: 'btn-generate-fnf', desc: 'Earnings, encashment and deductions', icon: 'fa-file-invoice-dollar', ready: !!ndc.settlement, why: 'Available once the F&F settlement is calculated' }
                ].map((doc) => (
                  <div key={doc.type} style={{ padding: '12px 14px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <i className={`fa-solid ${doc.icon}`} style={{ color: 'hsl(var(--primary))' }}></i>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{doc.type}</div>
                        <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>{doc.ready ? doc.desc : doc.why}</div>
                      </div>
                    </div>
                    {isHR && (
                    <button
                      id={doc.idBtn}
                      className="btn btn-secondary"
                      style={{ padding: '4px 10px', fontSize: '0.75rem', flexShrink: 0 }}
                      disabled={!doc.ready}
                      onClick={() => {
                        const ffs = ndc.settlement;
                        const lwd = fmtDate(selectedExitCase.approvedLwd || selectedExitCase.proposedLwd);
                        const body = doc.type === 'Full & Final Statement'
                          ? [{
                              heading: 'Settlement',
                              table: {
                                headers: ['Component', 'Amount (INR)'],
                                colWidths: [300, 195],
                                rows: [
                                  ['Pending Salary', ffs.pendingSalary], ['Leave Encashment', ffs.leaveEncashmentAmount], ['Gratuity', ffs.gratuityAmount],
                                  ['Notice Pay Recovery', -ffs.noticePayRecovery], ['Loan Recovery', -ffs.loanRecovery], ['Asset Recovery', -ffs.assetDamageRecovery],
                                  ['Net Settlement', ffs.netSettlementAmount]
                                ].map(([k, v]) => [k, `Rs. ${(v || 0).toLocaleString()}`])
                              }
                            }, { heading: 'Status', paragraphs: [`Settlement status: ${ffs.status}. Clearances: ${ndc.allCleared ? 'all approved' : 'pending - ' + ndc.pending.join(', ')}.`] }]
                          : [{
                              heading: 'Statement of Record',
                              paragraphs: [doc.type === 'Relieving Letter'
                                ? `${selectedExitCase.employeeName} is relieved of their duties with effect from ${lwd}. Department clearances are complete (No Due Certificate ${ndc.certificate.certificateNumber}).`
                                : `${selectedExitCase.employeeName} worked with us${selectedExitCase.joiningDate ? ` from ${fmtDate(selectedExitCase.joiningDate)}` : ''} until ${lwd}${selectedExitCase.designation ? `, last as ${selectedExitCase.designation}` : ''} in ${selectedExitCase.department}.`]
                            }];
                        downloadPdfDocument({
                          title: doc.type.toUpperCase(),
                          subtitle: 'Separation Record',
                          docNumber: `${selectedExitCase.exitId}-${doc.type === 'Relieving Letter' ? 'RL' : doc.type === 'Experience Certificate' ? 'EC' : 'FNF'}`,
                          recipient: `${selectedExitCase.employeeName} (${selectedExitCase.employeeId})`,
                          metadata: [
                            { label: 'Employee Name', value: selectedExitCase.employeeName },
                            { label: 'Employee ID', value: selectedExitCase.employeeId },
                            { label: 'Department', value: selectedExitCase.department },
                            { label: 'Designation', value: selectedExitCase.designation || '—' },
                            { label: 'Last Working Day', value: lwd }
                          ],
                          sections: body,
                          footer: 'Generated from the exit records in HR Orbit'
                        }, `${doc.type.replace(/\W+/g, '_')}_${selectedExitCase.employeeId}.pdf`);
                      }}
                    >
                      Generate
                    </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 9. ANALYTICS & AUDIT HISTORY VIEWS                       */}
      {/* ======================================================== */}
      {(activeTab === 'analytics' || activeTab === 'history') && (
        <div className="card p-5" style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
          <h3 style={{ margin: '0 0 16px 0', fontWeight: 700, whiteSpace: 'normal', overflowWrap: 'break-word' }}>
            Immutable Separation Audit Logs & History
          </h3>
          <div style={{ overflowX: 'auto', width: '100%', maxWidth: '100%' }}>
            <table className="table" style={{ width: '100%', tableLayout: 'fixed', fontSize: '0.85rem', borderCollapse: 'collapse' }}>
              <colgroup>
                <col style={{ width: '12%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '24%' }} />
                <col style={{ width: '12%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Audit ID</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Action</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Module</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Exit ID</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Performed By</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Details</th>
                  <th style={{ padding: '10px 8px', wordBreak: 'break-word' }}>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {historyLogs.map((h) => {
                  let parsedChanges = h.changes;
                  if (typeof parsedChanges === 'string') {
                    try {
                      const p = JSON.parse(parsedChanges);
                      if (typeof p === 'object' && p !== null) parsedChanges = p;
                    } catch (e) { /* ignore: best-effort */ }
                  }

                  return (
                    <tr key={h.auditId}>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                        <strong>{h.auditId}</strong>
                      </td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word' }}>
                        <span className="badge" style={{ background: 'rgba(16,185,129,0.1)', color: '#10b981', whiteSpace: 'normal', wordBreak: 'break-word', display: 'inline-block' }}>
                          {h.action}
                        </span>
                      </td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word' }}>{h.module}</td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{h.entityId}</td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word' }}>
                        <div style={{ fontWeight: 600 }}>{h.performedBy}</div>
                        <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))' }}>{h.userRole}</div>
                      </td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                        {typeof parsedChanges === 'object' && parsedChanges !== null ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', maxWidth: '100%' }}>
                            {Object.entries(parsedChanges).map(([k, v]) => {
                              if (['_id', '__v', 'createdAt', 'updatedAt', 'organizationId'].includes(k)) return null;
                              return (
                                <span key={k} className="badge" style={{ fontSize: '0.72rem', background: 'rgba(99,102,241,0.08)', color: 'hsl(var(--primary))', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'left' }}>
                                  <strong>{k}:</strong> {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.82rem', wordBreak: 'break-word', whiteSpace: 'normal' }}>{String(h.changes || '-')}</span>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', wordBreak: 'break-word', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                        {h.timestamp}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODALS SECTION                                           */}
      {/* ======================================================== */}
      {/* Resignation Modal */}
      {showResignModal && (
        <div className="modal-backdrop active" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999 }}>
          <div className="modal-content" style={{ width: '500px', maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', background: 'hsl(var(--bg-card))', padding: '24px', borderRadius: '12px', color: 'hsl(var(--text-primary))' }}>
            <h3 style={{ margin: '0 0 16px 0' }}>Submit Formal Resignation</h3>
            <form onSubmit={handleCreateResignation}>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Primary Resignation Reason</label>
                <select className="form-control" value={newResignation.reasonCategory} onChange={(e) => setNewResignation({ ...newResignation, reasonCategory: e.target.value })}>
                  <option>Career Growth</option>
                  <option>Higher Compensation</option>
                  <option>Personal / Relocation</option>
                  <option>Work-Life Balance</option>
                  <option>Higher Studies</option>
                  <option>Health Issue</option>
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Proposed Last Working Day</label>
                <input type="date" className="form-control" value={newResignation.proposedLwd} onChange={(e) => setNewResignation({ ...newResignation, proposedLwd: e.target.value })} required />
              </div>
              <div className="form-group" style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Remarks / Supporting Details</label>
                <textarea className="form-control" rows="3" value={newResignation.reasonDetails} onChange={(e) => setNewResignation({ ...newResignation, reasonDetails: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowResignModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Resignation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Exit Interview Modal */}
      {showInterviewModal && (
        <div className="modal-backdrop active" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999 }}>
          <div className="modal-content" style={{ width: '500px', maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', background: 'hsl(var(--bg-card))', padding: '24px', borderRadius: '12px', color: 'hsl(var(--text-primary))' }}>
            <h3 style={{ margin: '0 0 16px 0' }}>Record Exit Interview Feedback</h3>
            <form onSubmit={handleCreateInterview}>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label htmlFor="exit-interview-case" style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Exit Case *</label>
                <select
                  id="exit-interview-case"
                  className="form-control"
                  value={newInterview.exitId}
                  onChange={(e) => {
                    const sel = resignations.find((r) => r.exitId === e.target.value);
                    setNewInterview({ ...newInterview, exitId: e.target.value, employeeId: sel?.employeeId || '', employeeName: sel?.employeeName || '' });
                  }}
                  required
                >
                  <option value="">Select an exit case</option>
                  {resignations.map((r) => (
                    <option key={r.exitId} value={r.exitId}>{r.employeeName} ({r.employeeId}) - {r.exitId}</option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Overall Satisfaction Score (1-5) *</label>
                <input type="number" min="1" max="5" className="form-control" value={newInterview.overallSatisfactionScore} onChange={(e) => setNewInterview({ ...newInterview, overallSatisfactionScore: e.target.value })} required />
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Primary Reason *</label>
                <input type="text" className="form-control" value={newInterview.primaryReason} onChange={(e) => setNewInterview({ ...newInterview, primaryReason: e.target.value })} required />
              </div>
              <div className="form-group" style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Feedback & Suggestions</label>
                <textarea className="form-control" rows="3" value={newInterview.feedbackComments} onChange={(e) => setNewInterview({ ...newInterview, feedbackComments: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowInterviewModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Feedback</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* F&F Settlement Modal */}
      {showFfsModal && (
        <div className="modal-backdrop active" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999 }}>
          <div className="modal-content" style={{ width: '500px', maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', background: 'hsl(var(--bg-card))', padding: '24px', borderRadius: '12px', color: 'hsl(var(--text-primary))' }}>
            <h3 style={{ margin: '0 0 16px 0' }}>Calculate Full & Final (F&F) Settlement</h3>
            <form onSubmit={handleCreateFfs}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px', fontWeight: 600 }}>Select Employee / Exit Case</label>
                <select
                  className="form-control"
                  value={newFfs.exitId}
                  onChange={(e) => {
                    const sel = resignations.find((r) => r.exitId === e.target.value);
                    if (sel) {
                      setNewFfs({
                        ...newFfs,
                        exitId: sel.exitId,
                        employeeId: sel.employeeId,
                        employeeName: sel.employeeName
                      });
                    }
                  }}
                >
                  {resignations.map((r) => (
                    <option key={r.exitId} value={r.exitId}>
                      {r.employeeName} ({r.employeeId}) - Exit ID: {r.exitId}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Pending Salary (₹)</label>
                  <input type="number" className="form-control" value={newFfs.pendingSalary} onChange={(e) => setNewFfs({ ...newFfs, pendingSalary: e.target.value })} required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Leave Encashment (₹)</label>
                  <input type="number" className="form-control" value={newFfs.leaveEncashmentAmount} onChange={(e) => setNewFfs({ ...newFfs, leaveEncashmentAmount: e.target.value })} required />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Gratuity Amount (₹)</label>
                  <input type="number" className="form-control" value={newFfs.gratuityAmount} onChange={(e) => setNewFfs({ ...newFfs, gratuityAmount: e.target.value })} required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '4px' }}>Notice Pay Recovery (₹)</label>
                  <input type="number" className="form-control" value={newFfs.noticePayRecovery} onChange={(e) => setNewFfs({ ...newFfs, noticePayRecovery: e.target.value })} required />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowFfsModal(false)}>Cancel</button>
                <button type="submit" id="btn-approve-lock-fnf" className="btn btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? <><i className="fa-solid fa-spinner fa-spin"></i> Processing...</> : 'Approve & Lock F&F'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default ExitModule;
