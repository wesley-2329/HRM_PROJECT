import React, { useState, useEffect, useContext, useRef } from 'react';
import { AuthContext } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import api from '../../api';
import { useConfirm } from '../../components/ConfirmDialog';

const EngagementModule = ({ searchQuery = '' }) => {
  const { user } = useContext(AuthContext);
  const { showToast } = useToast();
  const confirm = useConfirm();
  const isHR = user?.role === 'hr';
  const myIds = [user?.employeeId, user?.id, user?._id].filter(Boolean).map(String);
  const isMine = (who) => !!who && myIds.includes(String(who.id));

  const [activeTab, setActiveTab] = useState('overview');
  // Tab strip scrolls sideways when it does not fit; arrows show only when there is more to see
  const tabsRef = useRef(null);
  const [tabScroll, setTabScroll] = useState({ left: false, right: false });
  const updateTabScroll = () => {
    const el = tabsRef.current;
    if (el) setTabScroll({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  useEffect(() => {
    updateTabScroll();
    window.addEventListener('resize', updateTabScroll);
    return () => window.removeEventListener('resize', updateTabScroll);
  }, []);
  useEffect(() => {
    tabsRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTab]);

  // Module Data States
  const [dashboardMetrics, setDashboardMetrics] = useState({
    activeCommunications: 0,
    openGrievances: 0,
    openHelpdeskTickets: 0,
    overdueHelpdeskTickets: 0,
    welfareRequestsPending: 0,
    recognitionPosts: 0,
    suggestionCount: 0
  });

  const [suggestions, setSuggestions] = useState([]);
  const [grievances, setGrievances] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [welfares, setWelfares] = useState([]);
  const [recognitions, setRecognitions] = useState([]);
  const [communications, setCommunications] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  // Modals & Form States
  const [showSuggestionModal, setShowSuggestionModal] = useState(false);
  const [showGrievanceModal, setShowGrievanceModal] = useState(false);
  const [showHelpdeskModal, setShowHelpdeskModal] = useState(false);
  const [showWelfareModal, setShowWelfareModal] = useState(false);
  const [showRecognitionModal, setShowRecognitionModal] = useState(false);
  const [showCommunicationModal, setShowCommunicationModal] = useState(false);

  // Ticket creation states & locks
  const submittingTicketRef = useRef(false);
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [ticketConfirmation, setTicketConfirmation] = useState(null);

  // Welfare request states & locks
  const submittingWelfareRef = useRef(false);
  const [isSubmittingWelfare, setIsSubmittingWelfare] = useState(false);
  const [welfareConfirmation, setWelfareConfirmation] = useState(null);

  // Form Fields
  const [newSuggestion, setNewSuggestion] = useState({ title: '', category: 'Process Improvement', description: '', businessImpact: '', estimatedBenefit: '', priority: 'Medium' });
  const [newGrievance, setNewGrievance] = useState({ category: 'Workplace Environment', subject: '', description: '', severity: 'Medium', isConfidential: false });
  const [newTicket, setNewTicket] = useState({ category: 'IT Support', subcategory: 'General', subject: '', description: '', priority: 'Medium' });
  const [newWelfare, setNewWelfare] = useState({ welfareType: 'Medical Assistance', description: '', amount: 10000 });
  const [newRecognition, setNewRecognition] = useState({ recipientName: '', recipientId: 'EMP-1003', category: 'Spot Award', badge: '🏆 Outstanding Execution', appreciationMessage: '' });
  const [newComm, setNewComm] = useState({ title: '', category: 'Announcement', content: '', targetAudience: 'All Employees', acknowledgementRequired: true });

  // Status Action Modals
  const [selectedItem, setSelectedItem] = useState(null);
  const [statusActionModal, setStatusActionModal] = useState(''); // 'review_sug', 'resolve_grv', 'resolve_hd', 'approve_wel'
  const [actionComments, setActionComments] = useState('');
  const [actionStatus, setActionStatus] = useState('');

  // Comment input state for Recognition Wall
  const [commentInputs, setCommentInputs] = useState({});

  useEffect(() => {
    fetchModuleData();
  }, [activeTab]);

  // The page shows placeholder bars (.is-loading in index.css) while this runs, not zeros.
  const [loading, setLoading] = useState(true);
  // Function declaration (hoisted) because the load effect above calls it
  async function fetchModuleData() {
    // Placeholders only on the first load; refreshes after a save keep the current figures on screen.
    try { await fetchModuleDataInner(); } finally { setLoading(false); }
  };
  const fetchModuleDataInner = async () => {
    try {
      const [dashRes, sugRes, grvRes, hdRes, welRes, recRes, commRes, auditRes] = await Promise.allSettled([
        api.get('/engagement/dashboard'),
        api.get('/engagement/suggestions'),
        api.get('/engagement/grievances'),
        api.get('/engagement/helpdesk'),
        api.get('/engagement/welfare'),
        api.get('/engagement/recognition'),
        api.get('/engagement/communications'),
        user?.role === 'hr' ? api.get('/engagement/audit') : Promise.resolve({ data: [] }) // audit trail is HR only
      ]);

      if (dashRes.status === 'fulfilled' && dashRes.value.data && !Array.isArray(dashRes.value.data)) setDashboardMetrics(prev => ({ ...prev, ...dashRes.value.data }));
      if (sugRes.status === 'fulfilled') setSuggestions(sugRes.value.data);
      if (grvRes.status === 'fulfilled') setGrievances(grvRes.value.data);
      if (hdRes.status === 'fulfilled') setTickets(hdRes.value.data);
      if (welRes.status === 'fulfilled') setWelfares(welRes.value.data);
      if (recRes.status === 'fulfilled') setRecognitions(recRes.value.data);
      if (commRes.status === 'fulfilled') setCommunications(commRes.value.data);
      if (auditRes.status === 'fulfilled') setAuditLogs(auditRes.value.data);
    } catch (e) {
      console.error('Failed to load engagement module data:', e);
    }
  };

  // Handler: Submit Suggestion
  const handleCreateSuggestion = async (e) => {
    e.preventDefault();
    try {
      await api.post('/engagement/suggestions', newSuggestion);
      showToast('Suggestion submitted successfully!', 'success');
      setShowSuggestionModal(false);
      setNewSuggestion({ title: '', category: 'Process Improvement', description: '', businessImpact: '', estimatedBenefit: '', priority: 'Medium' });
      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit suggestion', 'error');
    }
  };

  // Handler: Update Suggestion Status
  const handleUpdateSuggestionStatus = async () => {
    if (!selectedItem) return;
    try {
      await api.put(`/engagement/suggestions/${selectedItem._id}/status`, {
        status: actionStatus,
        reviewerComments: actionComments,
        rewardBadge: actionStatus === 'Approved' ? '💡 Innovator Badge' : '',
        rewardPoints: actionStatus === 'Approved' ? 250 : 0
      });
      showToast(`Suggestion marked as ${actionStatus}`, 'success');
      setStatusActionModal('');
      setSelectedItem(null);
      fetchModuleData();
    } catch (err) {
      showToast('Failed to update suggestion status', 'error');
    }
  };

  // Handler: Raise Grievance
  const handleCreateGrievance = async (e) => {
    e.preventDefault();
    try {
      await api.post('/engagement/grievances', newGrievance);
      showToast('Grievance recorded confidentially', 'success');
      setShowGrievanceModal(false);
      setNewGrievance({ category: 'Workplace Environment', subject: '', description: '', severity: 'Medium', isConfidential: false });
      fetchModuleData();
    } catch (err) {
      showToast('Failed to raise grievance', 'error');
    }
  };

  // Handler: Resolve Grievance
  const handleResolveGrievance = async () => {
    if (!selectedItem) return;
    try {
      await api.put(`/engagement/grievances/${selectedItem._id}`, {
        status: actionStatus,
        resolution: actionComments
      });
      showToast(`Grievance updated to ${actionStatus}`, 'success');
      setStatusActionModal('');
      setSelectedItem(null);
      fetchModuleData();
    } catch (err) {
      showToast('Failed to update grievance', 'error');
    }
  };

  // Handler: Raise Helpdesk Ticket
  const handleCreateTicket = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (submittingTicketRef.current) return;

    if (!newTicket.subject?.trim()) {
      showToast('Please provide a ticket subject', 'error');
      return;
    }
    if (!newTicket.description?.trim()) {
      showToast('Please provide a ticket description', 'error');
      return;
    }

    submittingTicketRef.current = true;
    setIsSubmittingTicket(true);

    try {
      const res = await api.post('/engagement/helpdesk', {
        subject: newTicket.subject.trim(),
        category: newTicket.category || 'IT Support',
        subcategory: newTicket.subcategory?.trim() || 'General',
        priority: newTicket.priority || 'Medium',
        description: newTicket.description.trim()
      });

      const created = res.data;
      const ticketIdDisplay = created?.ticketId || 'New';
      showToast(`Support Ticket ${ticketIdDisplay} created successfully!`, 'success');
      setTicketConfirmation(created);
      setShowHelpdeskModal(false);
      setNewTicket({ category: 'IT Support', subcategory: 'General', subject: '', description: '', priority: 'Medium' });

      // Immediate in-place table update
      if (created && created._id) {
        setTickets(prev => [created, ...(prev || []).filter(t => t._id !== created._id && t.ticketId !== created.ticketId)]);
        setDashboardMetrics(prev => ({
          ...prev,
          openHelpdeskTickets: (prev.openHelpdeskTickets || 0) + 1
        }));
      }

      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to open helpdesk ticket', 'error');
    } finally {
      submittingTicketRef.current = false;
      setIsSubmittingTicket(false);
    }
  };

  // Handler: Resolve Helpdesk Ticket
  const handleResolveTicket = async () => {
    if (!selectedItem) return;
    try {
      await api.put(`/engagement/helpdesk/${selectedItem._id}`, {
        status: actionStatus,
        resolutionNotes: actionComments
      });
      showToast(`Ticket status updated to ${actionStatus}`, 'success');
      setStatusActionModal('');
      setSelectedItem(null);
      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update ticket status', 'error');
    }
  };

  // Handler: Submit Welfare Request
  const handleCreateWelfare = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (submittingWelfareRef.current) return;

    if (!newWelfare.description?.trim()) {
      showToast('Please provide a description for the welfare request', 'error');
      return;
    }
    if (!newWelfare.amount || newWelfare.amount <= 0) {
      showToast('Please specify a valid requested amount', 'error');
      return;
    }

    submittingWelfareRef.current = true;
    setIsSubmittingWelfare(true);

    try {
      const res = await api.post('/engagement/welfare', {
        welfareType: newWelfare.welfareType || 'Medical Assistance',
        description: newWelfare.description.trim(),
        amount: Number(newWelfare.amount) || 0
      });

      const created = res.data;
      const reqIdDisplay = created?.requestId || 'New';
      showToast(`Welfare request ${reqIdDisplay} submitted successfully!`, 'success');
      setWelfareConfirmation(created);
      setShowWelfareModal(false);
      setNewWelfare({ welfareType: 'Medical Assistance', description: '', amount: 10000 });

      // Immediate in-place table update
      if (created && created._id) {
        setWelfares(prev => [created, ...(prev || []).filter(w => w._id !== created._id && w.requestId !== created.requestId)]);
        setDashboardMetrics(prev => ({
          ...prev,
          welfareRequestsPending: (prev.welfareRequestsPending || 0) + 1
        }));
      }

      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit welfare request', 'error');
    } finally {
      submittingWelfareRef.current = false;
      setIsSubmittingWelfare(false);
    }
  };

  // Handler: Approve Welfare Request
  const handleApproveWelfare = async () => {
    if (!selectedItem) return;
    try {
      await api.put(`/engagement/welfare/${selectedItem._id}/status`, {
        status: actionStatus,
        approvalRemarks: actionComments
      });
      showToast(`Welfare request marked as ${actionStatus}`, 'success');
      setStatusActionModal('');
      setSelectedItem(null);
      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update welfare request', 'error');
    }
  };

  // Employee withdraws their own open ticket / submitted welfare request (Bugs 083, 085)
  const handleWithdraw = async (kind, item) => {
    const label = kind === 'helpdesk' ? `ticket ${item.ticketId}` : `welfare request ${item.requestId}`;
    const ok = await confirm({
      title: 'Withdraw request',
      message: <>Withdraw <strong>{label}</strong>? HR will no longer act on it.</>,
      confirmText: 'Yes, Withdraw',
      cancelText: 'No',
      irreversible: true
    });
    if (!ok) return;
    try {
      await api.put(`/engagement/${kind}/${item._id}/withdraw`);
      showToast(`${kind === 'helpdesk' ? 'Ticket' : 'Welfare request'} withdrawn.`, 'success');
      fetchModuleData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not withdraw. Please try again.', 'error');
    }
  };

  // Handler: Post Recognition
  const handleCreateRecognition = async (e) => {
    e.preventDefault();
    try {
      await api.post('/engagement/recognition', {
        recipient: { id: newRecognition.recipientId, name: newRecognition.recipientName || 'Karthik Potur', dept: 'Engineering' },
        category: newRecognition.category,
        badge: newRecognition.badge,
        appreciationMessage: newRecognition.appreciationMessage
      });
      showToast('Kudos published on Recognition Wall!', 'success');
      setShowRecognitionModal(false);
      setNewRecognition({ recipientName: '', recipientId: 'EMP-1003', category: 'Spot Award', badge: '🏆 Outstanding Execution', appreciationMessage: '' });
      fetchModuleData();
    } catch (err) {
      showToast('Failed to post recognition', 'error');
    }
  };

  // Handler: Like / Comment Recognition
  const handleInteractRecognition = async (postId, action) => {
    try {
      const text = commentInputs[postId] || '';
      await api.post(`/engagement/recognition/${postId}/interact`, { action, commentText: text });
      if (action === 'comment') {
        setCommentInputs({ ...commentInputs, [postId]: '' });
      }
      fetchModuleData();
    } catch (err) {
      showToast('Interaction failed', 'error');
    }
  };

  // Handler: Publish Communication
  const handleCreateComm = async (e) => {
    e.preventDefault();
    try {
      await api.post('/engagement/communications', newComm);
      showToast('Communication broadcasted to organization', 'success');
      setShowCommunicationModal(false);
      setNewComm({ title: '', category: 'Announcement', content: '', targetAudience: 'All Employees', acknowledgementRequired: true });
      fetchModuleData();
    } catch (err) {
      showToast('Failed to publish communication', 'error');
    }
  };

  // Handler: Acknowledge Communication
  const handleAcknowledgeComm = async (commId) => {
    try {
      await api.post(`/engagement/communications/${commId}/read`, { acknowledge: true });
      showToast('Communication acknowledged', 'success');
      fetchModuleData();
    } catch (err) {
      showToast('Failed to record acknowledgement', 'error');
    }
  };

  return (
    <div className={`engagement-module-container${loading ? ' is-loading' : ''}`} aria-busy={loading} style={{ padding: '0 0 24px 0', width: '100%', maxWidth: '100%', margin: '0 auto' }}>
      
      {/* Header Banner */}
      <div className="glass-card" style={{
        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15), rgba(168, 85, 247, 0.15))',
        border: '1px solid rgba(168, 85, 247, 0.2)',
        borderRadius: '16px',
        padding: '24px',
        marginBottom: '20px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '16px',
        justifyContent: 'space-between',
        alignItems: 'center',
        boxShadow: '0 8px 32px rgba(0,0,0,0.08)'
      }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 'clamp(1.2rem, 1rem + 1.5vw, 1.75rem)', fontWeight: 800, color: 'hsl(var(--foreground))', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{
              background: 'linear-gradient(135deg, #6366f1, #a855f7)',
              color: '#fff',
              padding: '10px 14px',
              borderRadius: '12px',
              fontSize: '1.25rem'
            }}>
              <i className="fa-solid fa-heart-pulse"></i>
            </span>
            Employee Experience & Engagement
          </h1>
          <p style={{ margin: '6px 0 0 0', color: 'hsl(var(--muted-foreground))', fontSize: '0.95rem' }}>
            Enterprise workplace culture suite — Suggestions, Grievances, IT/HR Helpdesk, Welfare, Kudos Wall & Broadcasts.
          </p>
        </div>
        
        <div style={{ display: 'flex', gap: '10px' }}>
          <button className="btn btn-outline" onClick={fetchModuleData} style={{ borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <i className="fa-solid fa-rotate"></i> Refresh Data
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div style={{ position: 'relative', marginBottom: '24px', borderBottom: '1px solid hsl(var(--border))' }}>
      {tabScroll.left && (
        <button type="button" aria-label="Scroll tabs left" onClick={() => tabsRef.current.scrollBy({ left: -240, behavior: 'smooth' })}
          className="btn btn-secondary" style={{ position: 'absolute', left: 0, top: '4px', zIndex: 2, width: '36px', height: '40px', padding: 0, borderRadius: '10px', boxShadow: '6px 0 12px hsl(var(--bg-main, 0 0% 100%))' }}>
          <i className="fa-solid fa-chevron-left"></i>
        </button>
      )}
      {tabScroll.right && (
        <button type="button" aria-label="Scroll tabs right" onClick={() => tabsRef.current.scrollBy({ left: 240, behavior: 'smooth' })}
          className="btn btn-secondary" style={{ position: 'absolute', right: 0, top: '4px', zIndex: 2, width: '36px', height: '40px', padding: 0, borderRadius: '10px', boxShadow: '-6px 0 12px hsl(var(--bg-main, 0 0% 100%))' }}>
          <i className="fa-solid fa-chevron-right"></i>
        </button>
      )}
      <div className="sub-nav-tabs" role="tablist" ref={tabsRef} onScroll={updateTabScroll} style={{
        display: 'flex',
        gap: '8px',
        overflowX: 'auto',
        padding: '4px 2px 12px',
        scrollPaddingInline: '44px',
        scrollbarWidth: 'thin'
      }}>
        {[
          { id: 'overview', label: 'Dashboard Overview', icon: 'fa-chart-pie' },
          { id: 'suggestions', label: 'Suggestion Scheme', icon: 'fa-lightbulb' },
          { id: 'grievances', label: 'Grievance Desk', icon: 'fa-shield-heart' },
          { id: 'helpdesk', label: 'IT/HR Helpdesk', icon: 'fa-headset' },
          { id: 'welfare', label: 'Welfare Support', icon: 'fa-hand-holding-hand' },
          { id: 'recognition', label: 'Recognition Wall', icon: 'fa-award' },
          { id: 'communications', label: 'Company Bulletins', icon: 'fa-bullhorn' },
          { id: 'reports', label: 'Reports & Audits', icon: 'fa-file-invoice' },
          { id: 'framework', label: 'Framework Config', icon: 'fa-gears' }
        ].filter(tab => tab.id !== 'reports' || user?.role === 'hr').map(tab => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              flexShrink: 0,
              padding: '10px 18px',
              borderRadius: '10px',
              border: activeTab === tab.id ? 'none' : '1px solid hsl(var(--border))',
              cursor: 'pointer',
              fontWeight: activeTab === tab.id ? 700 : 500,
              fontSize: '0.9rem',
              whiteSpace: 'nowrap',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s ease',
              background: activeTab === tab.id ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'hsl(var(--bg-card))',
              color: activeTab === tab.id ? '#ffffff' : 'hsl(var(--foreground))',
              boxShadow: activeTab === tab.id ? '0 4px 14px rgba(99,102,241,0.35)' : 'none'
            }}
          >
            <i className={`fa-solid ${tab.icon}`}></i>
            {tab.label}
          </button>
        ))}
      </div>
      </div>

      {/* TAB 1: OVERVIEW DASHBOARD */}
      {activeTab === 'overview' && (
        <div>
          {/* KPI Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', fontWeight: 600 }}>SUGGESTIONS</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '4px', color: '#6366f1' }}>{dashboardMetrics.suggestionCount}</div>
              <div style={{ fontSize: '0.75rem', color: 'hsl(var(--muted-foreground))', marginTop: '4px' }}>Ideas submitted by employees</div>
            </div>

            <div className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', fontWeight: 600 }}>ACTIVE BULLETINS</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '4px', color: '#a855f7' }}>{dashboardMetrics.activeCommunications}</div>
              <div style={{ fontSize: '0.75rem', color: 'hsl(var(--muted-foreground))', marginTop: '4px' }}>Broadcast announcements</div>
            </div>

            <div className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', fontWeight: 600 }}>OPEN GRIEVANCES</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '4px', color: '#ef4444' }}>{dashboardMetrics.openGrievances}</div>
              <div style={{ fontSize: '0.75rem', color: 'hsl(var(--muted-foreground))', marginTop: '4px' }}>Under investigation</div>
            </div>

            <div className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', fontWeight: 600 }}>OPEN HELPDESK TICKETS</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '4px', color: '#3b82f6' }}>{dashboardMetrics.openHelpdeskTickets}</div>
              <div style={{ fontSize: '0.75rem', color: dashboardMetrics.overdueHelpdeskTickets > 0 ? '#ef4444' : '#10b981', marginTop: '4px' }}>{dashboardMetrics.overdueHelpdeskTickets || 0} past SLA due time</div>
            </div>

            <div className="glass-card" style={{ padding: '20px', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', fontWeight: 600 }}>RECOGNITION KUDOS</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '4px', color: '#f59e0b' }}>{dashboardMetrics.recognitionPosts}</div>
              <div style={{ fontSize: '0.75rem', color: 'hsl(var(--muted-foreground))', marginTop: '4px' }}>Spot awards & Badges</div>
            </div>
          </div>

          {/* Quick Action Bar */}
          <div className="glass-card" style={{ padding: '20px', borderRadius: '14px', marginBottom: '24px' }}>
            <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '14px', color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-bolt text-warning"></i> Quick Actions</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
              {[
                ['fa-lightbulb', 'Submit Suggestion', setShowSuggestionModal],
                ['fa-headset', 'Raise IT/HR Ticket', setShowHelpdeskModal],
                ['fa-shield-heart', 'Raise Grievance', setShowGrievanceModal],
                ['fa-hand-holding-hand', 'Request Welfare Benefit', setShowWelfareModal],
                ['fa-award', 'Give Kudos', setShowRecognitionModal]
              ].map(([icon, label, open], i) => (
                <button key={label} className={`btn ${i === 0 ? 'btn-primary' : 'btn-secondary'}`} onClick={() => open(true)}
                  style={{ borderRadius: '8px', fontSize: '0.85rem', minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%' }}>
                  <i className={`fa-solid ${icon}`}></i> {label}
                </button>
              ))}
            </div>
          </div>

          {/* Recent Communications Feed */}
          <div className="glass-card mb-6" style={{ padding: '20px', borderRadius: '14px', width: '100%' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '1.15rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-thumbtack" aria-hidden="true"></i> Company Announcements & Bulletins</h3>
            {communications.length === 0 ? (
              <p style={{ color: 'hsl(var(--muted-foreground))' }}>No announcements published yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {communications.slice(0, 3).map(c => (
                  <div key={c._id} style={{
                    padding: '16px',
                    borderRadius: '10px',
                    background: 'hsl(var(--bg-main))',
                    border: '1px solid hsl(var(--border))',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="badge badge-info">{c.category}</span>
                        <span style={{ fontWeight: 700, fontSize: '1rem', color: 'hsl(var(--foreground))' }}>{c.title}</span>
                      </div>
                      <p style={{ margin: '6px 0 0 0', fontSize: '0.88rem', color: 'hsl(var(--muted-foreground))' }}>{c.content}</p>
                    </div>
                    {c.acknowledgementRequired && (
                      <button
                        className={`btn ${c.isAcknowledged ? 'btn-success' : 'btn-primary'}`}
                        disabled={c.isAcknowledged}
                        onClick={() => handleAcknowledgeComm(c.communicationId)}
                        style={{ borderRadius: '8px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                      >
                        {c.isAcknowledged ? '✓ Acknowledged' : 'Acknowledge Read'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SUGGESTIONS */}
      {activeTab === 'suggestions' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-lightbulb" aria-hidden="true"></i> Innovation & Suggestion Scheme</h3>
            <button className="btn btn-primary" onClick={() => setShowSuggestionModal(true)} style={{ borderRadius: '8px' }}>
              <i className="fa-solid fa-plus"></i> Submit Suggestion
            </button>
          </div>

          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))', textAlign: 'left', fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>
                  <th style={{ padding: '12px' }}>ID</th>
                  <th style={{ padding: '12px' }}>Title & Category</th>
                  <th style={{ padding: '12px' }}>Impact / Benefit</th>
                  <th style={{ padding: '12px' }}>Submitted By</th>
                  <th style={{ padding: '12px' }}>Status</th>
                  <th style={{ padding: '12px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {suggestions.length === 0 ? (
                  <tr><td colSpan="6" style={{ padding: '24px', textAlign: 'center', color: 'hsl(var(--muted-foreground))' }}>No suggestions recorded yet.</td></tr>
                ) : suggestions.map(s => (
                  <tr key={s._id} style={{ borderBottom: '1px solid hsl(var(--border))', color: 'hsl(var(--foreground))' }}>
                    <td style={{ padding: '12px', fontWeight: 700 }}>{s.suggestionId}</td>
                    <td style={{ padding: '12px' }}>
                      <div style={{ fontWeight: 600 }}>{s.title}</div>
                      <span className="badge badge-secondary" style={{ fontSize: '0.75rem' }}>{s.category}</span>
                    </td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>
                      <div>{s.businessImpact || s.description}</div>
                      {s.estimatedBenefit && <span style={{ color: '#10b981', fontWeight: 600 }}>Val: {s.estimatedBenefit}</span>}
                    </td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>{s.submittedBy?.name}</td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${s.status === 'Approved' || s.status === 'Implemented' ? 'badge-success' : s.status === 'Rejected' ? 'badge-danger' : 'badge-warning'}`}>
                        {s.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {user?.role === 'hr' && (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => {
                          setSelectedItem(s);
                          setActionStatus('Approved');
                          setStatusActionModal('review_sug');
                        }}>
                          Evaluate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: GRIEVANCES */}
      {activeTab === 'grievances' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-shield-halved" aria-hidden="true"></i> Confidential Grievance Management Desk</h3>
            <button className="btn btn-primary" onClick={() => setShowGrievanceModal(true)} style={{ borderRadius: '8px' }}>
              <i className="fa-solid fa-plus"></i> Raise Grievance
            </button>
          </div>

          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))', textAlign: 'left', fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>
                  <th style={{ padding: '12px' }}>ID</th>
                  <th style={{ padding: '12px' }}>Category & Subject</th>
                  <th style={{ padding: '12px' }}>Severity</th>
                  <th style={{ padding: '12px' }}>Confidential</th>
                  <th style={{ padding: '12px' }}>Assigned Officer</th>
                  <th style={{ padding: '12px' }}>Status</th>
                  <th style={{ padding: '12px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {grievances.length === 0 ? (
                  <tr><td colSpan="7" style={{ padding: '24px', textAlign: 'center', color: 'hsl(var(--muted-foreground))' }}>No grievances on record.</td></tr>
                ) : grievances.map(g => (
                  <tr key={g._id} style={{ borderBottom: '1px solid hsl(var(--border))', color: 'hsl(var(--foreground))' }}>
                    <td style={{ padding: '12px', fontWeight: 700 }}>{g.grievanceId}</td>
                    <td style={{ padding: '12px' }}>
                      <div style={{ fontWeight: 600 }}>{g.subject}</div>
                      <span className="badge badge-secondary" style={{ fontSize: '0.75rem' }}>{g.category}</span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${g.severity === 'Critical' || g.severity === 'High' ? 'badge-danger' : 'badge-warning'}`}>
                        {g.severity}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {g.isConfidential ? <span style={{ color: '#ef4444', fontWeight: 700 }}><i className="fa-solid fa-lock" aria-hidden="true"></i> Confidential</span> : 'Standard'}
                    </td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>{g.assignedOfficer?.name || 'Unassigned'}</td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${g.status === 'Resolved' || g.status === 'Closed' ? 'badge-success' : 'badge-warning'}`}>
                        {g.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {user?.role === 'hr' && (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => {
                          setSelectedItem(g);
                          setActionStatus('Resolved');
                          setStatusActionModal('resolve_grv');
                        }}>
                          Investigate / Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: HELPDESK TICKETS */}
      {activeTab === 'helpdesk' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}>🎧 IT & HR Helpdesk Support Desk</h3>
            <button id="btn-open-new-ticket" className="btn btn-primary" onClick={() => setShowHelpdeskModal(true)} style={{ borderRadius: '8px' }}>
              <i className="fa-solid fa-plus"></i> Open New Ticket
            </button>
          </div>

          {ticketConfirmation && (
            <div id="ticket-confirmation-banner" style={{
              marginBottom: '20px',
              padding: '14px 18px',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid #10b981',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <span style={{ color: '#10b981', fontWeight: 700, fontSize: '0.95rem' }}>
                  <i className="fa-solid fa-circle-check" style={{ marginRight: '8px' }}></i>
                  Ticket {ticketConfirmation.ticketId} Created Successfully!
                </span>
                <div style={{ fontSize: '0.85rem', color: 'hsl(var(--foreground))', marginTop: '4px' }}>
                  Subject: <strong>{ticketConfirmation.subject}</strong> | Category: <strong>{ticketConfirmation.category}</strong> | Priority: <strong>{ticketConfirmation.priority}</strong> ({ticketConfirmation.slaHours || 24}h SLA Target)
                </div>
              </div>
              <button
                className="btn btn-outline"
                style={{ padding: '4px 10px', fontSize: '0.8rem', borderColor: '#10b981', color: '#10b981' }}
                onClick={() => setTicketConfirmation(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))', textAlign: 'left', fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>
                  <th style={{ padding: '12px' }}>Ticket ID</th>
                  <th style={{ padding: '12px' }}>Subject & Category</th>
                  <th style={{ padding: '12px' }}>Priority</th>
                  <th style={{ padding: '12px' }}>Raised By</th>
                  <th style={{ padding: '12px' }}>Assigned To</th>
                  <th style={{ padding: '12px' }}>SLA Target</th>
                  <th style={{ padding: '12px' }}>Status</th>
                  <th style={{ padding: '12px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {tickets.length === 0 ? (
                  <tr><td colSpan="8" style={{ padding: '24px', textAlign: 'center', color: 'hsl(var(--muted-foreground))' }}>No support tickets active.</td></tr>
                ) : tickets.map(t => (
                  <tr key={t._id} style={{ borderBottom: '1px solid hsl(var(--border))', color: 'hsl(var(--foreground))' }}>
                    <td style={{ padding: '12px', fontWeight: 700 }}>{t.ticketId}</td>
                    <td style={{ padding: '12px' }}>
                      <div style={{ fontWeight: 600 }}>{t.subject}</div>
                      <span className="badge badge-secondary" style={{ fontSize: '0.75rem' }}>{t.category} ({t.subcategory})</span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${t.priority === 'Critical' ? 'badge-danger' : 'badge-info'}`}>{t.priority}</span>
                    </td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>{t.raisedBy?.name}</td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>{t.assignedTo?.name}</td>
                    <td style={{ padding: '12px', fontSize: '0.85rem', color: '#10b981', fontWeight: 600 }}>{t.slaHours}h SLA</td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${t.status === 'Resolved' || t.status === 'Closed' ? 'badge-success' : 'badge-warning'}`}>
                        {t.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {isHR && t.status !== 'Closed' ? (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => {
                          setSelectedItem(t);
                          setActionStatus(t.status === 'Open' ? 'In Progress' : 'Resolved');
                          setStatusActionModal('resolve_hd');
                        }}>
                          Update
                        </button>
                      ) : !isHR && isMine(t.raisedBy) && !['Resolved', 'Closed'].includes(t.status) ? (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => handleWithdraw('helpdesk', t)}>
                          Withdraw
                        </button>
                      ) : (
                        <span style={{ color: 'hsl(var(--muted-foreground))' }} title={isHR ? 'Closed tickets cannot change' : 'HR updates ticket status'}>--</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: WELFARE REQUESTS */}
      {activeTab === 'welfare' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-handshake" aria-hidden="true"></i> Employee Welfare & Benefit Grants</h3>
            <button id="btn-request-welfare-benefit" className="btn btn-primary" onClick={() => setShowWelfareModal(true)} style={{ borderRadius: '8px' }}>
              <i className="fa-solid fa-plus"></i> Request Welfare Benefit
            </button>
          </div>

          {welfareConfirmation && (
            <div id="welfare-confirmation-banner" style={{
              marginBottom: '20px',
              padding: '14px 18px',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid #10b981',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <span style={{ color: '#10b981', fontWeight: 700, fontSize: '0.95rem' }}>
                  <i className="fa-solid fa-circle-check" style={{ marginRight: '8px' }}></i>
                  Welfare Request {welfareConfirmation.requestId} Submitted Successfully!
                </span>
                <div style={{ fontSize: '0.85rem', color: 'hsl(var(--foreground))', marginTop: '4px' }}>
                  Type: <strong>{welfareConfirmation.welfareType}</strong> | Amount: <strong>₹{welfareConfirmation.amount?.toLocaleString()}</strong> | Status: <strong>{welfareConfirmation.status}</strong>
                </div>
              </div>
              <button
                className="btn btn-outline"
                style={{ padding: '4px 10px', fontSize: '0.8rem', borderColor: '#10b981', color: '#10b981' }}
                onClick={() => setWelfareConfirmation(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))', textAlign: 'left', fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>
                  <th style={{ padding: '12px' }}>Request ID</th>
                  <th style={{ padding: '12px' }}>Welfare Benefit Type</th>
                  <th style={{ padding: '12px' }}>Requested Amount</th>
                  <th style={{ padding: '12px' }}>Employee</th>
                  <th style={{ padding: '12px' }}>Status</th>
                  <th style={{ padding: '12px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {welfares.length === 0 ? (
                  <tr><td colSpan="6" style={{ padding: '24px', textAlign: 'center', color: 'hsl(var(--muted-foreground))' }}>No welfare requests recorded.</td></tr>
                ) : welfares.map(w => (
                  <tr key={w._id} style={{ borderBottom: '1px solid hsl(var(--border))', color: 'hsl(var(--foreground))' }}>
                    <td style={{ padding: '12px', fontWeight: 700 }}>{w.requestId}</td>
                    <td style={{ padding: '12px', fontWeight: 600 }}>{w.welfareType}</td>
                    <td style={{ padding: '12px', fontWeight: 700, color: '#10b981' }}>₹{w.amount?.toLocaleString()}</td>
                    <td style={{ padding: '12px', fontSize: '0.85rem' }}>{w.requestedBy?.name}</td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge ${w.status === 'Benefit Issued' || w.status === 'Management Approved' ? 'badge-success' : (w.status === 'Rejected' || w.status === 'Withdrawn') ? 'badge-secondary' : 'badge-warning'}`}>
                        {w.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {isHR && !['Benefit Issued', 'Rejected', 'Withdrawn'].includes(w.status) ? (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => {
                          setSelectedItem(w);
                          setActionStatus(w.status === 'Submitted' ? 'HR Verified' : w.status === 'HR Verified' ? 'Management Approved' : 'Benefit Issued');
                          setStatusActionModal('approve_wel');
                        }}>
                          Update Status
                        </button>
                      ) : !isHR && isMine(w.requestedBy) && w.status === 'Submitted' ? (
                        <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => handleWithdraw('welfare', w)}>
                          Withdraw
                        </button>
                      ) : (
                        <span style={{ color: 'hsl(var(--muted-foreground))' }} title={isHR ? 'Final status reached' : 'HR processes welfare requests'}>--</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: RECOGNITION WALL */}
      {activeTab === 'recognition' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-trophy" aria-hidden="true"></i> Organization Wall of Honor & Kudos</h3>
            <button className="btn btn-primary" onClick={() => setShowRecognitionModal(true)} style={{ borderRadius: '8px' }}>
              <i className="fa-solid fa-award"></i> Give Kudos
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px', width: '100%' }}>
            {recognitions.map(r => (
              <div key={r._id} className="glass-card" style={{ padding: '20px', borderRadius: '14px', borderTop: '4px solid #f59e0b', width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <span className="badge badge-warning" style={{ fontSize: '0.8rem' }}>{r.badge}</span>
                  <span style={{ fontSize: '0.75rem', color: 'hsl(var(--muted-foreground))' }}>{new Date(r.date).toLocaleDateString()}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
                  <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#fff' }}>
                    {r.recipient?.name?.charAt(0) || 'E'}
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}>{r.recipient?.name}</h4>
                    <span style={{ fontSize: '0.8rem', color: 'hsl(var(--muted-foreground))' }}>Recognized by {r.recognizedBy?.name}</span>
                  </div>
                </div>

                <p style={{ fontSize: '0.9rem', fontStyle: 'italic', background: 'hsl(var(--bg-main))', padding: '12px', borderRadius: '8px', color: 'hsl(var(--foreground))' }}>
                  "{r.appreciationMessage}"
                </p>

                {/* Interactions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '14px', borderTop: '1px solid hsl(var(--border))', paddingTop: '12px' }}>
                  <button onClick={() => handleInteractRecognition(r._id, 'like')} style={{ background: 'none', border: 'none', color: '#f59e0b', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="fa-solid fa-thumbs-up"></i> {r.likes?.length || 0} Likes
                  </button>
                  <span style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}><i className="fa-solid fa-comment" aria-hidden="true"></i> {r.comments?.length || 0} Comments</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: COMPANY BULLETINS */}
      {activeTab === 'communications' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-bullhorn" aria-hidden="true"></i> Enterprise Communication & Circulars</h3>
            {user?.role === 'hr' && (
              <button className="btn btn-primary" onClick={() => setShowCommunicationModal(true)} style={{ borderRadius: '8px' }}>
                <i className="fa-solid fa-bullhorn"></i> Publish Bulletin
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {communications.map(c => (
              <div key={c._id} style={{ padding: '20px', borderRadius: '12px', background: 'hsl(var(--bg-main))', border: '1px solid hsl(var(--border))' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span className="badge badge-info">{c.category}</span>
                  <span style={{ fontSize: '0.8rem', color: 'hsl(var(--muted-foreground))' }}>Published: {new Date(c.publishDate).toLocaleDateString()}</span>
                </div>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}>{c.title}</h4>
                <p style={{ margin: 0, fontSize: '0.92rem', color: 'hsl(var(--muted-foreground))', lineHeight: 1.5 }}>{c.content}</p>
                <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', color: 'hsl(var(--muted-foreground))' }}>Audience: {c.targetAudience}</span>
                  {c.acknowledgementRequired && (
                    <button
                      className={`btn ${c.isAcknowledged ? 'btn-success' : 'btn-primary'}`}
                      disabled={c.isAcknowledged}
                      onClick={() => handleAcknowledgeComm(c.communicationId)}
                      style={{ borderRadius: '8px', fontSize: '0.8rem' }}
                    >
                      {c.isAcknowledged ? '✓ Acknowledged' : 'Acknowledge Document'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 8: REPORTS & AUDITS */}
      {activeTab === 'reports' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <h3 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-chart-column" aria-hidden="true"></i> Audit Trail & Governance Logs</h3>
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))', textAlign: 'left', fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>
                  <th style={{ padding: '12px' }}>Timestamp</th>
                  <th style={{ padding: '12px' }}>Entity Type</th>
                  <th style={{ padding: '12px' }}>Entity ID</th>
                  <th style={{ padding: '12px' }}>Action</th>
                  <th style={{ padding: '12px' }}>Performed By</th>
                  <th style={{ padding: '12px' }}>Comments</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map(l => (
                  <tr key={l._id} style={{ borderBottom: '1px solid hsl(var(--border))', fontSize: '0.85rem', color: 'hsl(var(--foreground))' }}>
                    <td style={{ padding: '12px' }}>{new Date(l.timestamp).toLocaleString()}</td>
                    <td style={{ padding: '12px', fontWeight: 600 }}>{l.entityType}</td>
                    <td style={{ padding: '12px', fontWeight: 700 }}>{l.entityId}</td>
                    <td style={{ padding: '12px' }}><span className="badge badge-info">{l.action}</span></td>
                    <td style={{ padding: '12px' }}>{l.performedBy?.name} ({l.performedBy?.role})</td>
                    <td style={{ padding: '12px', color: 'hsl(var(--muted-foreground))' }}>{l.comments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 9: FRAMEWORK CONFIG */}
      {activeTab === 'framework' && (
        <div className="glass-card" style={{ padding: '24px', borderRadius: '14px', width: '100%' }}>
          <h3 style={{ margin: '0 0 16px 0', fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}>⚙️ Employee Experience Framework Settings</h3>
          <p style={{ color: 'hsl(var(--muted-foreground))' }}>Configure SLAs, categories, escalation metrics, and notification rules for Employee Experience.</p>
          
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginTop: '20px', width: '100%' }}>
            <div style={{ padding: '18px', borderRadius: '10px', background: 'hsl(var(--bg-main))', border: '1px solid hsl(var(--border))' }}>
              <h4 style={{ margin: '0 0 8px 0', color: 'hsl(var(--foreground))' }}>Helpdesk SLA Matrix</h4>
              <p style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>Critical: 4 Hours | High: 12 Hours | Medium: 24 Hours</p>
            </div>
            <div style={{ padding: '18px', borderRadius: '10px', background: 'hsl(var(--bg-main))', border: '1px solid hsl(var(--border))' }}>
              <h4 style={{ margin: '0 0 8px 0', color: 'hsl(var(--foreground))' }}>Grievance Escalation SLA</h4>
              <p style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))' }}>HR Investigation SLA: 48 Hours | Resolution SLA: 7 Days</p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SUBMIT SUGGESTION */}
      {showSuggestionModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '500px', padding: '24px', borderRadius: '16px' }}>
            <h3 style={{ marginTop: 0 }}><i className="fa-solid fa-lightbulb" aria-hidden="true"></i> Submit Innovation Suggestion</h3>
            <form onSubmit={handleCreateSuggestion}>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Title</label>
                <input type="text" className="input" required value={newSuggestion.title} onChange={e => setNewSuggestion({ ...newSuggestion, title: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Description</label>
                <textarea className="input" required rows="3" value={newSuggestion.description} onChange={e => setNewSuggestion({ ...newSuggestion, description: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }}></textarea>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Business Impact</label>
                <input type="text" className="input" placeholder="e.g. Saves 10 hours weekly" value={newSuggestion.businessImpact} onChange={e => setNewSuggestion({ ...newSuggestion, businessImpact: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowSuggestionModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Suggestion</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RAISE GRIEVANCE */}
      {showGrievanceModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '500px', padding: '24px', borderRadius: '16px' }}>
            <h3 style={{ marginTop: 0 }}><i className="fa-solid fa-shield-halved" aria-hidden="true"></i> Confidential Grievance Form</h3>
            <form onSubmit={handleCreateGrievance}>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Subject</label>
                <input type="text" className="input" required value={newGrievance.subject} onChange={e => setNewGrievance({ ...newGrievance, subject: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Description</label>
                <textarea className="input" required rows="3" value={newGrievance.description} onChange={e => setNewGrievance({ ...newGrievance, description: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }}></textarea>
              </div>
              <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" id="conf" checked={newGrievance.isConfidential} onChange={e => setNewGrievance({ ...newGrievance, isConfidential: e.target.checked })} />
                <label htmlFor="conf" style={{ fontSize: '0.85rem' }}>Mark as Confidential Case</label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowGrievanceModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Grievance</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: HELPDESK TICKET */}
      {showHelpdeskModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '540px', maxWidth: '95vw', padding: '24px', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}>🎧 Open Helpdesk Ticket</h3>
              <button type="button" className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.85rem' }} onClick={() => setShowHelpdeskModal(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleCreateTicket}>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px', fontWeight: 600 }}>Ticket Subject *</label>
                <input
                  type="text"
                  className="input form-control"
                  required
                  placeholder="e.g. VPN Access Timeout or Payroll Slip Inquiry"
                  value={newTicket.subject}
                  onChange={e => setNewTicket({ ...newTicket, subject: e.target.value })}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px', fontWeight: 600 }}>Category *</label>
                  <select
                    className="form-control"
                    value={newTicket.category}
                    onChange={e => setNewTicket({ ...newTicket, category: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px' }}
                  >
                    <option value="IT Support">IT Support</option>
                    <option value="HR Query">HR Query</option>
                    <option value="Payroll Issue">Payroll Issue</option>
                    <option value="Facilities & Workplace">Facilities & Workplace</option>
                    <option value="Leave & Attendance">Leave & Attendance</option>
                    <option value="Hardware & Equipment">Hardware & Equipment</option>
                    <option value="Software & Access">Software & Access</option>
                    <option value="General Support">General Support</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px', fontWeight: 600 }}>Priority *</label>
                  <select
                    className="form-control"
                    value={newTicket.priority}
                    onChange={e => setNewTicket({ ...newTicket, priority: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px' }}
                  >
                    <option value="Low">Low (24h SLA)</option>
                    <option value="Medium">Medium (24h SLA)</option>
                    <option value="High">High (12h SLA)</option>
                    <option value="Critical">Critical (4h SLA)</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px', fontWeight: 600 }}>Subcategory</label>
                <input
                  type="text"
                  className="input form-control"
                  placeholder="e.g. Network Access, Laptop, Reimbursement"
                  value={newTicket.subcategory}
                  onChange={e => setNewTicket({ ...newTicket, subcategory: e.target.value })}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px', fontWeight: 600 }}>Description *</label>
                <textarea
                  className="input form-control"
                  required
                  rows="3"
                  placeholder="Detailed description of the support request..."
                  value={newTicket.description}
                  onChange={e => setNewTicket({ ...newTicket, description: e.target.value })}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px' }}
                ></textarea>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowHelpdeskModal(false)}>Cancel</button>
                <button
                  type="submit"
                  id="btn-submit-ticket"
                  className="btn btn-primary"
                  disabled={isSubmittingTicket}
                >
                  {isSubmittingTicket ? (
                    <><i className="fa-solid fa-spinner fa-spin"></i> Submitting...</>
                  ) : (
                    <><i className="fa-solid fa-paper-plane"></i> Submit Ticket</>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: WELFARE REQUEST */}
      {showWelfareModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '500px', maxWidth: '95vw', padding: '24px', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--foreground))' }}><i className="fa-solid fa-handshake" aria-hidden="true"></i> Request Welfare Support</h3>
              <button type="button" className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '0.85rem' }} onClick={() => setShowWelfareModal(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleCreateWelfare}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '6px', fontWeight: 600, color: 'hsl(var(--foreground))' }}>Welfare Type *</label>
                <select
                  id="welfare-type-select"
                  className="form-control" value={newWelfare.welfareType}
                  onChange={e => setNewWelfare({ ...newWelfare, welfareType: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'hsl(var(--card, #ffffff))',
                    color: 'hsl(var(--foreground, #0f172a))',
                    border: '1px solid hsl(var(--border, #cbd5e1))',
                    cursor: 'pointer'
                  }}
                >
                  <option value="Medical Assistance" style={{ backgroundColor: '#ffffff', color: '#0f172a' }}>Medical Assistance</option>
                  <option value="Education Support" style={{ backgroundColor: '#ffffff', color: '#0f172a' }}>Education Support</option>
                  <option value="Travel Support" style={{ backgroundColor: '#ffffff', color: '#0f172a' }}>Travel Support</option>
                  <option value="Emergency Fund" style={{ backgroundColor: '#ffffff', color: '#0f172a' }}>Emergency Fund</option>
                  <option value="Festival Benefits" style={{ backgroundColor: '#ffffff', color: '#0f172a' }}>Festival Benefits</option>
                </select>
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '6px', fontWeight: 600, color: 'hsl(var(--foreground))' }}>Requested Amount (₹) *</label>
                <input
                  type="number"
                  className="input form-control"
                  required
                  min="1"
                  value={newWelfare.amount}
                  onChange={e => setNewWelfare({ ...newWelfare, amount: Number(e.target.value) })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px' }}
                />
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '6px', fontWeight: 600, color: 'hsl(var(--foreground))' }}>Description *</label>
                <textarea
                  className="input form-control"
                  required
                  rows="3"
                  placeholder="Detail your request and medical/educational justification..."
                  value={newWelfare.description}
                  onChange={e => setNewWelfare({ ...newWelfare, description: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px' }}
                ></textarea>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowWelfareModal(false)}>Cancel</button>
                <button
                  type="submit"
                  id="btn-submit-welfare"
                  className="btn btn-primary"
                  disabled={isSubmittingWelfare}
                >
                  {isSubmittingWelfare ? (
                    <><i className="fa-solid fa-spinner fa-spin"></i> Submitting...</>
                  ) : (
                    <><i className="fa-solid fa-paper-plane"></i> Submit Request</>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RECOGNITION POST */}
      {showRecognitionModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '500px', padding: '24px', borderRadius: '16px' }}>
            <h3 style={{ marginTop: 0 }}><i className="fa-solid fa-trophy" aria-hidden="true"></i> Give Recognition & Kudos</h3>
            <form onSubmit={handleCreateRecognition}>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Recipient Name</label>
                <input type="text" className="input" required placeholder="e.g. Karthik Potur" value={newRecognition.recipientName} onChange={e => setNewRecognition({ ...newRecognition, recipientName: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Badge Award</label>
                <input type="text" className="input" required value={newRecognition.badge} onChange={e => setNewRecognition({ ...newRecognition, badge: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Appreciation Message</label>
                <textarea className="input" required rows="3" value={newRecognition.appreciationMessage} onChange={e => setNewRecognition({ ...newRecognition, appreciationMessage: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }}></textarea>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowRecognitionModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Publish Kudos</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: COMMUNICATION BULLETIN */}
      {showCommunicationModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '500px', padding: '24px', borderRadius: '16px' }}>
            <h3 style={{ marginTop: 0 }}><i className="fa-solid fa-bullhorn" aria-hidden="true"></i> Broadcast Announcement Bulletin</h3>
            <form onSubmit={handleCreateComm}>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Bulletin Title</label>
                <input type="text" className="input" required value={newComm.title} onChange={e => setNewComm({ ...newComm, title: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Content Body</label>
                <textarea className="input" required rows="3" value={newComm.content} onChange={e => setNewComm({ ...newComm, content: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px' }}></textarea>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowCommunicationModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Broadcast</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STATUS EVALUATION MODAL */}
      {statusActionModal && selectedItem && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-card" style={{ width: '450px', padding: '24px', borderRadius: '16px' }}>
            <h3 style={{ marginTop: 0 }}>Action Case #{selectedItem.suggestionId || selectedItem.grievanceId || selectedItem.ticketId || selectedItem.requestId}</h3>
            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Select Target Status</label>
              <select className="input" value={actionStatus} onChange={e => setActionStatus(e.target.value)} style={{ width: '100%', padding: '8px', borderRadius: '6px' }}>
                {statusActionModal === 'review_sug' && (
                  <>
                    <option value="Approved">Approved</option>
                    <option value="Under Review">Under Review</option>
                    <option value="Implemented">Implemented</option>
                    <option value="Rejected">Rejected</option>
                  </>
                )}
                {statusActionModal === 'resolve_grv' && (
                  <>
                    <option value="Under Investigation">Under Investigation</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                  </>
                )}
                {statusActionModal === 'resolve_hd' && (
                  <>
                    <option value="In Progress">In Progress</option>
                    <option value="On Hold">On Hold</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                  </>
                )}
                {statusActionModal === 'approve_wel' && (
                  <>
                    <option value="HR Verified">HR Verified</option>
                    <option value="Management Approved">Management Approved</option>
                    <option value="Benefit Issued">Benefit Issued</option>
                    <option value="Rejected">Rejected</option>
                  </>
                )}
              </select>
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '4px' }}>Notes / Remarks</label>
              <textarea className="input" rows="3" value={actionComments} onChange={e => setActionComments(e.target.value)} placeholder="Provide resolution or evaluation comments..." style={{ width: '100%', padding: '8px', borderRadius: '6px' }}></textarea>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-outline" onClick={() => { setStatusActionModal(''); setSelectedItem(null); }}>Cancel</button>
              <button className="btn btn-primary" onClick={() => {
                if (statusActionModal === 'review_sug') handleUpdateSuggestionStatus();
                else if (statusActionModal === 'resolve_grv') handleResolveGrievance();
                else if (statusActionModal === 'resolve_hd') handleResolveTicket();
                else if (statusActionModal === 'approve_wel') handleApproveWelfare();
              }}>Confirm Update</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default EngagementModule;
