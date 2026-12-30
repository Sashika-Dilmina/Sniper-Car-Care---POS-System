import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from '../config/axios';
import toast from 'react-hot-toast';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const getInitials = (name) => {
  if (!name) return 'AP';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const formatDateShort = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatHourLabel = (h) => {
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
};

const avatarColors = [
  'from-red-600 to-rose-700',
  'from-sky-600 to-blue-700',
  'from-slate-700 to-slate-900',
  'from-amber-500 to-orange-600',
  'from-emerald-600 to-teal-700',
];

const getAvatarGradient = (seed) => {
  let hash = 0;
  const s = String(seed || '');
  for (let i = 0; i < s.length; i++) hash = s.charCodeAt(i) + ((hash << 5) - hash);
  return avatarColors[Math.abs(hash) % avatarColors.length];
};

const BathaqueDashboard = () => {
  const [activeTab, setActiveTab] = useState('customers'); // 'customers' | 'reports'

  // Customers tab state
  const [customers, setCustomers] = useState([]);
  const [custSummary, setCustSummary] = useState({
    total_members: 0,
    reward_ready_count: 0,
    one_away_count: 0,
    apple_wallet_count: 0,
  });
  const [custLoading, setCustLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [cardFilter, setCardFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Reports tab state
  const [reportDays, setReportDays] = useState(30);
  const [reportData, setReportData] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [hoveredCell, setHoveredCell] = useState(null);

  // Activity log modal state
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [activities, setActivities] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);

  // Live auto-refresh state
  const [lastUpdated, setLastUpdated] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Business Location (Apple Wallet Geofence) modal state
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationSaving, setLocationSaving] = useState(false);
  const [walletStats, setWalletStats] = useState({ registered_devices: 0, registered_passes: 0 });
  const [locForm, setLocForm] = useState({
    location_enabled: true,
    location_name: 'APEX Protection Car Care',
    location_address: 'S113 - Hay Tiraf - Sharjah - United Arab Emirates',
    latitude: '25.058722',
    longitude: '56.340324',
    max_distance: 100,
    relevant_text: "🚗 You're near APEX Protection Car Care! Drop in today for a showroom shine & special offers!",
  });
  const [geoSearch, setGeoSearch] = useState('');
  const [geoResults, setGeoResults] = useState([]);
  const [geoSearching, setGeoSearching] = useState(false);

  const openLocationModal = async () => {
    setShowLocationModal(true);
    setLocationLoading(true);
    setGeoSearch('');
    setGeoResults([]);
    try {
      const res = await axios.get('/api/apple-wallet/settings');
      if (res.data?.settings) {
        const s = res.data.settings;
        setLocForm({
          location_enabled: Boolean(s.location_enabled),
          location_name: s.location_name || 'APEX Protection Car Care',
          location_address: s.location_address || 'S113 - Hay Tiraf - Sharjah - United Arab Emirates',
          latitude: String(s.latitude ?? 25.058722),
          longitude: String(s.longitude ?? 56.340324),
          max_distance: Number(s.max_distance) || 100,
          relevant_text: s.relevant_text || '',
        });
      }
      if (res.data?.stats) {
        setWalletStats(res.data.stats);
      }
    } catch (err) {
      console.error('Failed to load Apple Wallet location settings:', err);
      toast.error('Failed to load location settings');
    } finally {
      setLocationLoading(false);
    }
  };

  const handleGeoSearch = async () => {
    const q = geoSearch.trim();
    if (!q) return;
    setGeoSearching(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      const data = await resp.json();
      setGeoResults(Array.isArray(data) ? data : []);
      if (!data || data.length === 0) {
        toast.error('No matching places found — try a broader address or enter coordinates directly.');
      }
    } catch (err) {
      toast.error('Address search failed. You can enter Latitude & Longitude directly.');
    } finally {
      setGeoSearching(false);
    }
  };

  const handleSaveLocation = async (e) => {
    e.preventDefault();
    const lat = parseFloat(locForm.latitude);
    const lng = parseFloat(locForm.longitude);
    if (isNaN(lat) || isNaN(lng)) {
      toast.error('Please enter valid Latitude and Longitude numbers');
      return;
    }
    setLocationSaving(true);
    try {
      const res = await axios.put('/api/apple-wallet/settings', {
        location_enabled: locForm.location_enabled,
        location_name: locForm.location_name,
        location_address: locForm.location_address,
        latitude: lat,
        longitude: lng,
        max_distance: parseInt(locForm.max_distance, 10) || 100,
        relevant_text: locForm.relevant_text,
      });
      toast.success(res.data?.message || 'Business location saved & pushed to all Apple Wallet passes!');
      setShowLocationModal(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save location settings');
    } finally {
      setLocationSaving(false);
    }
  };

  const fetchCustomers = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setCustLoading(true);
    else setIsRefreshing(true);
    try {
      const res = await axios.get('/api/bathaque/dashboard/customers', {
        params: {
          search,
          card_filter: cardFilter,
          status: statusFilter,
          page,
          limit: 25,
        },
      });
      setCustomers(res.data.customers || []);
      setCustSummary(res.data.summary || {
        total_members: 0,
        reward_ready_count: 0,
        one_away_count: 0,
        apple_wallet_count: 0,
      });
      setTotalPages(res.data.totalPages || 1);
      setTotalCount(res.data.total || 0);
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Failed to load Bathaque customers:', err);
      if (!silent) toast.error('Failed to load Bathaque customers');
    } finally {
      if (!silent) setCustLoading(false);
      else setIsRefreshing(false);
    }
  }, [search, cardFilter, statusFilter, page]);

  const fetchReports = useCallback(async (days, { silent = false } = {}) => {
    if (!silent) setReportLoading(true);
    else setIsRefreshing(true);
    try {
      const res = await axios.get('/api/bathaque/dashboard/reports', {
        params: { days },
      });
      setReportData(res.data);
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Failed to load Bathaque reports:', err);
      if (!silent) toast.error('Failed to load Bathaque reports');
    } finally {
      if (!silent) setReportLoading(false);
      else setIsRefreshing(false);
    }
  }, []);

  const fetchActivityLog = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setShowActivityModal(true);
      setActivityLoading(true);
    }
    try {
      const res = await axios.get('/api/bathaque/dashboard/activity');
      setActivities(res.data.activities || []);
    } catch (err) {
      console.error('Failed to load activity log:', err);
      if (!silent) toast.error('Failed to load Bathaque activity log');
    } finally {
      if (!silent) setActivityLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCustomers();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchCustomers]);

  useEffect(() => {
    if (activeTab === 'reports') {
      fetchReports(reportDays);
    }
  }, [activeTab, reportDays, fetchReports]);

  // Silent real-time auto-polling every 10 seconds (pauses when browser tab is hidden)
  useEffect(() => {
    const runLiveSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (activeTab === 'customers') {
        fetchCustomers({ silent: true });
      } else if (activeTab === 'reports') {
        fetchReports(reportDays, { silent: true });
      }
      if (showActivityModal) {
        fetchActivityLog({ silent: true });
      }
    };

    const intervalId = setInterval(runLiveSync, 10000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runLiveSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeTab, reportDays, showActivityModal, fetchCustomers, fetchReports, fetchActivityLog]);

  const handleExportCustomersCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await axios.get('/api/bathaque/dashboard/customers', {
        params: {
          search,
          card_filter: cardFilter,
          status: statusFilter,
          export: 'true',
        },
      });
      const rows = res.data.customers || [];
      if (rows.length === 0) {
        toast.error('No Bathaque customers to export');
        return;
      }
      const headers = [
        'Bathaque ID',
        'Customer Name',
        'Phone',
        'Vehicles',
        'Card',
        'Progress',
        'Pending Free Washes',
        'Total Visits',
        'Free Washes Earned',
        'Free Washes Redeemed',
        'Apple Wallet',
        'Last Visit',
      ];
      const csvLines = [
        headers.join(','),
        ...rows.map((r) =>
          [
            `"${(r.bathaque_id || '').replace(/"/g, '""')}"`,
            `"${(r.customer_name || '').replace(/"/g, '""')}"`,
            `"${(r.phone || '').replace(/"/g, '""')}"`,
            `"${(r.vehicle_plates || '').replace(/"/g, '""')}"`,
            `"${r.card_name}"`,
            `"${r.display_stamps}/5"`,
            r.pending_free_washes,
            r.visits,
            r.free_washes_earned,
            r.free_washes_redeemed,
            r.has_apple_wallet ? 'Yes' : 'No',
            `"${formatDateShort(r.last_visit)}"`,
          ].join(',')
        ),
      ];
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `APEX_Bathaque_Customers_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rows.length} Bathaque customers!`);
    } catch (err) {
      toast.error('Failed to export CSV');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleExportReportCsv = () => {
    if (!reportData) {
      toast.error('Report data not loaded yet');
      return;
    }
    const lines = [
      ['APEX Protection Car Care - Bathaque Loyalty Report', `Last ${reportData.days} Days`].join(','),
      '',
      'KPI SUMMARY',
      `Today Revenue (AED),${reportData.kpis.today_revenue.toFixed(2)}`,
      `Rewards This Week,${reportData.kpis.rewards_this_week}`,
      `Stamps Today,${reportData.kpis.stamps_today}`,
      `Total Bathaque Clients,${reportData.kpis.total_clients}`,
      `Apple Wallet Connected,${reportData.kpis.apple_wallet_users}`,
      `Most Crowded Time,"${reportData.peak_hours.most_crowded}"`,
      `Returning Customer Rate,${reportData.retention.rate}%`,
      `Previous Period Rate,${reportData.retention.prev_rate}%`,
      `One-Time Inactive (>14d),${reportData.retention.one_time_inactive}`,
      '',
      'CUSTOMERS 1 STAMP AWAY FROM FREE WASH (4/5)',
      'Bathaque ID,Customer Name,Phone,Vehicle Plate,Days Since Last Visit',
      ...reportData.one_stamp_away.customers.map((c) =>
        `"${c.bathaque_id}","${(c.name || '').replace(/"/g, '""')}","${c.phone}","${c.vehicle_plate}",${c.days_ago ?? ''}`
      ),
      '',
      'OVERDUE REGULAR CUSTOMERS',
      'Bathaque ID,Customer Name,Phone,Vehicle Plate,Usually Every (Days),Last Visit (Days Ago)',
      ...reportData.overdue_regulars.customers.map((c) =>
        `"${c.bathaque_id}","${(c.name || '').replace(/"/g, '""')}","${c.phone}","${c.vehicle_plate}",${c.avg_interval_days},${c.days_since_last}`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `APEX_Bathaque_Report_${reportData.days}d_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Bathaque report exported!');
  };

  const getHeatCellClass = (count, maxCount) => {
    if (!count || maxCount === 0) return 'bg-slate-100 hover:bg-slate-200';
    const ratio = count / maxCount;
    if (ratio >= 0.78) return 'bg-red-700 hover:bg-red-800 shadow-sm shadow-red-700/30';
    if (ratio >= 0.55) return 'bg-red-500 hover:bg-red-600';
    if (ratio >= 0.30) return 'bg-red-400 hover:bg-red-500';
    return 'bg-red-200 hover:bg-red-300';
  };

  return (
    <div className="space-y-6 pb-10">
      {/* APEX Modern Luxury Hero Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 p-6 sm:p-7 text-white shadow-xl border border-slate-800">
        {/* Ambient Brand Glow */}
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-red-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-16 h-64 w-64 rounded-full bg-sky-500/15 blur-3xl" />

        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold tracking-wider uppercase">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                APEX Protection Car Care • Loyalty Intelligence
              </div>
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold"
                title="Auto-updates live every 10 seconds"
              >
                <span className={`w-2 h-2 rounded-full bg-emerald-400 ${isRefreshing ? 'animate-ping' : 'animate-pulse'}`} />
                <span>LIVE</span>
                {lastUpdated && (
                  <span className="text-emerald-200/80 font-mono text-[10px]">
                    • {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                )}
              </div>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Bathaque Dashboard
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Track registered Bathaque loyalty members, Apple Wallet passes, peak wash hours &amp; retention insights.
            </p>
          </div>

          {/* Animated Tab Switcher + Business Location Button */}
          <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
            <button
              type="button"
              onClick={openLocationModal}
              className="group inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-800/90 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/40 hover:border-amber-400 text-xs font-extrabold shadow-md hover:-translate-y-0.5 active:scale-95 transition-all duration-200"
              title="Configure Apple Wallet 100m nearby location notification"
            >
              <svg className="w-4 h-4 transition-transform group-hover:scale-110" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>Business Location</span>
            </button>

            <div className="inline-flex items-center p-1.5 rounded-2xl bg-slate-800/80 border border-slate-700/70 backdrop-blur-md shadow-inner">
            <button
              type="button"
              onClick={() => setActiveTab('customers')}
              className={`group flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-300 transform active:scale-95 ${
                activeTab === 'customers'
                  ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-lg shadow-red-600/35'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <svg className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>Bathaque Customers</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  activeTab === 'customers'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {custSummary.total_members}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`group flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-300 transform active:scale-95 ${
                activeTab === 'reports'
                  ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-lg shadow-sky-600/35'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <svg className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              <span>Reports</span>
            </button>
          </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: BATHAQUE CUSTOMERS                                          */}
      {/* ================================================================= */}
      {activeTab === 'customers' && (
        <div className="space-y-5">
          {/* Interactive Quick-Filter Summary Pills */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => { setStatusFilter('all'); setCardFilter('all'); setPage(1); }}
              className={`text-left p-4 rounded-2xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
                statusFilter === 'all' && cardFilter === 'all'
                  ? 'border-sky-500 ring-2 ring-sky-500/20 shadow-sm'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Bathaque Members</span>
                <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 mt-2">{custSummary.total_members}</p>
            </button>

            <button
              type="button"
              onClick={() => { setStatusFilter('reward_ready'); setCardFilter('all'); setPage(1); }}
              className={`text-left p-4 rounded-2xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
                statusFilter === 'reward_ready'
                  ? 'border-amber-500 ring-2 ring-amber-500/20 shadow-sm'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Reward Ready</span>
                <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-base">
                  🎁
                </span>
              </div>
              <p className="text-2xl font-black text-amber-600 mt-2">{custSummary.reward_ready_count}</p>
            </button>

            <button
              type="button"
              onClick={() => { setStatusFilter('one_away'); setCardFilter('all'); setPage(1); }}
              className={`text-left p-4 rounded-2xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
                statusFilter === 'one_away'
                  ? 'border-red-500 ring-2 ring-red-500/20 shadow-sm'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">1 Stamp Away (4/5)</span>
                <span className="w-8 h-8 rounded-xl bg-red-50 text-red-600 flex items-center justify-center text-base">
                  🔥
                </span>
              </div>
              <p className="text-2xl font-black text-red-600 mt-2">{custSummary.one_away_count}</p>
            </button>

            <button
              type="button"
              onClick={() => { setCardFilter('apple_wallet'); setStatusFilter('all'); setPage(1); }}
              className={`text-left p-4 rounded-2xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
                cardFilter === 'apple_wallet'
                  ? 'border-slate-900 ring-2 ring-slate-900/20 shadow-sm'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Apple Wallet Passes</span>
                <span className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center text-sm font-bold">
                  
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 mt-2">{custSummary.apple_wallet_count}</p>
            </button>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <svg className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search by Card #, name, phone, or plate..."
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-red-500 focus:ring-2 focus:ring-red-500/20 outline-none transition"
              />
            </div>

            <select
              value={cardFilter}
              onChange={(e) => { setCardFilter(e.target.value); setPage(1); }}
              className="px-3.5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none cursor-pointer transition"
            >
              <option value="all">All Cards</option>
              <option value="saloon">Saloon Vehicles</option>
              <option value="4x4">4x4 / SUV Vehicles</option>
              <option value="apple_wallet">Apple Wallet Connected</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-3.5 py-2.5 text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none cursor-pointer transition"
            >
              <option value="all">All Customers</option>
              <option value="reward_ready">Reward Ready (Free Wash)</option>
              <option value="one_away">1 Stamp Away (4/5)</option>
              <option value="active">Active (Last 30 Days)</option>
              <option value="inactive">Inactive (30+ Days)</option>
            </select>

            <button
              type="button"
              onClick={handleExportCustomersCsv}
              disabled={exportingCsv}
              className="group inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-red-600 text-white text-sm font-bold shadow-sm hover:shadow-md hover:-translate-y-0.5 active:scale-95 transition-all duration-200 disabled:opacity-60"
            >
              <svg className="w-4 h-4 transition-transform duration-200 group-hover:translate-y-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span>{exportingCsv ? 'Exporting...' : 'Export CSV'}</span>
            </button>
          </div>

          {/* Bathaque Customers Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 px-5">Card #</th>
                    <th className="py-3.5 px-5">Customer</th>
                    <th className="py-3.5 px-5">Card / Vehicles</th>
                    <th className="py-3.5 px-5">Progress</th>
                    <th className="py-3.5 px-5 text-center">Visits</th>
                    <th className="py-3.5 px-5 text-center">Rewards</th>
                    <th className="py-3.5 px-5 text-right">Last Visit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {custLoading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <tr key={idx} className="animate-pulse">
                        <td className="py-4 px-5"><div className="h-6 w-24 bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-8 w-44 bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-6 w-36 bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-6 w-28 bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-6 w-10 mx-auto bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-6 w-10 mx-auto bg-slate-200 rounded-lg" /></td>
                        <td className="py-4 px-5"><div className="h-6 w-24 ml-auto bg-slate-200 rounded-lg" /></td>
                      </tr>
                    ))
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center text-slate-400">
                        <p className="text-base font-bold text-slate-600">No Bathaque customers found</p>
                        <p className="text-xs mt-1">Try adjusting your search or filter criteria.</p>
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => {
                      const pct = Math.min(100, (c.display_stamps / 5) * 100);
                      return (
                        <tr
                          key={c.bathaque_id}
                          className="group hover:bg-slate-50/90 transition-colors duration-150"
                        >
                          {/* Card # */}
                          <td className="py-4 px-5 align-middle">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 group-hover:border-red-300 group-hover:bg-red-50/60 transition">
                                {c.bathaque_id}
                              </span>
                              {c.has_apple_wallet && (
                                <span
                                  title="Added to Apple Wallet"
                                  className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-bold shadow-sm"
                                >
                                  
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Customer + View */}
                          <td className="py-4 px-5 align-middle">
                            <div className="flex items-center gap-3">
                              <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${getAvatarGradient(c.bathaque_id)} text-white text-xs font-extrabold flex items-center justify-center shadow-sm shrink-0`}>
                                {getInitials(c.customer_name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-slate-900 truncate max-w-[170px]">
                                    {c.customer_name}
                                  </span>
                                  <Link
                                    to={`/customers/${c.primary_customer_id}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold text-sky-600 bg-sky-50 hover:bg-sky-600 hover:text-white transition-all duration-200 active:scale-95"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                    View
                                  </Link>
                                </div>
                                {c.phone && (
                                  <p className="text-xs text-slate-400 font-mono mt-0.5">{c.phone}</p>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Card / Vehicles */}
                          <td className="py-4 px-5 align-middle">
                            <p className="text-xs font-extrabold text-slate-800 tracking-wide uppercase">
                              APEX CAR CARE
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5 truncate max-w-[200px]" title={c.vehicle_plates}>
                              {c.vehicle_plates || '—'}
                              {c.vehicle_count > 1 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                  {c.vehicle_count} cars
                                </span>
                              )}
                            </p>
                          </td>

                          {/* Progress */}
                          <td className="py-4 px-5 align-middle">
                            <div className="w-36 space-y-1.5">
                              <div className="flex items-center justify-between text-xs font-extrabold">
                                <span className={c.pending_free_washes > 0 ? 'text-amber-600' : 'text-slate-800'}>
                                  {c.display_stamps}/5
                                </span>
                                {c.current_stamps === 4 && c.pending_free_washes === 0 && (
                                  <span className="text-[10px] font-bold text-red-600">1 away!</span>
                                )}
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    c.pending_free_washes > 0
                                      ? 'bg-gradient-to-r from-amber-400 to-amber-600'
                                      : 'bg-gradient-to-r from-red-500 to-rose-600'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              {c.pending_free_washes > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold animate-pulse">
                                  🎁 Reward Ready
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Visits */}
                          <td className="py-4 px-5 align-middle text-center">
                            <span className="font-extrabold text-sm text-slate-900">{c.visits}</span>
                          </td>

                          {/* Rewards */}
                          <td className="py-4 px-5 align-middle text-center">
                            {c.pending_free_washes > 0 ? (
                              <span
                                title={`Pending: ${c.pending_free_washes} | Earned: ${c.free_washes_earned} | Redeemed: ${c.free_washes_redeemed}`}
                                className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 text-white text-xs font-black shadow-sm shadow-amber-500/30"
                              >
                                {c.pending_free_washes}
                              </span>
                            ) : c.free_washes_earned > 0 ? (
                              <span
                                title={`Earned: ${c.free_washes_earned} | Redeemed: ${c.free_washes_redeemed}`}
                                className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-sky-100 text-sky-700 text-xs font-extrabold"
                              >
                                {c.free_washes_earned}
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-slate-400">0</span>
                            )}
                          </td>

                          {/* Last Visit */}
                          <td className="py-4 px-5 align-middle text-right">
                            <span className="text-xs font-semibold text-slate-600">
                              {formatDateShort(c.last_visit)}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-3.5 bg-slate-50/70 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">
                Showing <strong className="text-slate-900">{customers.length}</strong> of{' '}
                <strong className="text-slate-900">{totalCount}</strong> Bathaque members
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition active:scale-95"
                >
                  ← Prev
                </button>
                <span className="font-bold text-slate-800 px-2">
                  Page {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition active:scale-95"
                >
                  Next →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: BATHAQUE REPORTS                                            */}
      {/* ================================================================= */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          {/* Reports Top Controls Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportReportCsv}
                className="group inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-red-600 text-white text-xs font-bold shadow-sm hover:shadow-md hover:-translate-y-0.5 active:scale-95 transition-all duration-200"
              >
                <svg className="w-4 h-4 transition-transform group-hover:translate-y-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Export Report
              </button>

              <button
                type="button"
                onClick={fetchActivityLog}
                className="group inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 hover:border-sky-300 text-xs font-bold shadow-sm hover:-translate-y-0.5 active:scale-95 transition-all duration-200"
              >
                <svg className="w-4 h-4 transition-transform group-hover:rotate-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Activity Log
              </button>

              {/* Animated 30 / 60 / 90 Days Segmented Control */}
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
                {[30, 60, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setReportDays(d)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-all duration-200 active:scale-95 ${
                      reportDays === d
                        ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-sm shadow-red-600/30'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {d} Days
                  </button>
                ))}
              </div>
            </div>

            <div className="text-right">
              <p className="text-sm font-black text-slate-900">Bathaque Analytics Report</p>
              <p className="text-xs text-slate-500">APEX Protection Car Care • Overview of the last {reportDays} days</p>
            </div>
          </div>

          {reportLoading || !reportData ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 p-5 animate-pulse">
                  <div className="h-4 w-24 bg-slate-200 rounded mb-3" />
                  <div className="h-8 w-28 bg-slate-200 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {/* 4 KPI Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Today's Revenue */}
                <div className="group bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                      </svg>
                    </div>
                    <span className="text-xs font-bold text-slate-500">Today&apos;s Revenue</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-slate-900">
                      {reportData.kpis.today_revenue.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-xs font-bold text-slate-400">AED</span>
                  </div>
                </div>

                {/* Rewards This Week */}
                <div className="group bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-110 transition-transform text-lg">
                      🎁
                    </div>
                    <span className="text-xs font-bold text-slate-500">Rewards This Week</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-amber-600">{reportData.kpis.rewards_this_week}</span>
                    <span className="text-xs font-semibold text-slate-400">free washes</span>
                  </div>
                </div>

                {/* Stamps Today */}
                <div className="group bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                      </svg>
                    </div>
                    <span className="text-xs font-bold text-slate-500">Stamps Today</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-red-600">{reportData.kpis.stamps_today}</span>
                    <span className="text-xs font-semibold text-slate-400">washes</span>
                  </div>
                </div>

                {/* Total Clients */}
                <div className="group bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    </div>
                    <span className="text-xs font-bold text-slate-500">Total Clients</span>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between">
                    <span className="text-3xl font-black text-slate-900">{reportData.kpis.total_clients}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                       {reportData.kpis.apple_wallet_users} Wallet
                    </span>
                  </div>
                </div>
              </div>

              {/* Middle Row: Peak Hours Heatmap + Returning Customers */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Peak Hours Heatmap */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                        Peak Hours
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Washes by day and hour, last {reportData.days} days
                      </p>
                    </div>
                    <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold self-start sm:self-auto">
                      Most crowded: {reportData.peak_hours.most_crowded}
                    </span>
                  </div>

                  {/* Interactive 7x24 Heatmap */}
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[500px] space-y-1.5">
                      {reportData.peak_hours.days.map((dayName, dIdx) => (
                        <div key={dayName} className="flex items-center gap-2">
                          <span className="w-20 text-[11px] font-bold text-slate-500 shrink-0">{dayName}</span>
                          <div className="flex-1 grid grid-cols-24 gap-1" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                            {reportData.peak_hours.matrix[dIdx].map((cnt, hIdx) => (
                              <div
                                key={hIdx}
                                onMouseEnter={() => setHoveredCell({ day: dayName, hour: formatHourLabel(hIdx), count: cnt })}
                                onMouseLeave={() => setHoveredCell(null)}
                                className={`h-5 rounded-[4px] transition-all duration-150 cursor-pointer ${getHeatCellClass(
                                  cnt,
                                  reportData.peak_hours.max_count
                                )}`}
                                title={`${dayName} ${formatHourLabel(hIdx)}: ${cnt} wash(es)`}
                              />
                            ))}
                          </div>
                        </div>
                      ))}

                      {/* Hour axis labels */}
                      <div className="flex items-center gap-2 pt-1">
                        <span className="w-20 shrink-0" />
                        <div className="flex-1 flex justify-between text-[10px] font-bold text-slate-400">
                          <span>12 AM</span>
                          <span>3 AM</span>
                          <span>6 AM</span>
                          <span>9 AM</span>
                          <span>12 PM</span>
                          <span>3 PM</span>
                          <span>6 PM</span>
                          <span>9 PM</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">
                      {hoveredCell
                        ? `${hoveredCell.day} at ${hoveredCell.hour}: ${hoveredCell.count} wash(es)`
                        : 'Hover over any block to inspect exact wash count'}
                    </span>
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                      <span>Less</span>
                      <span className="w-3 h-3 rounded bg-slate-100" />
                      <span className="w-3 h-3 rounded bg-red-200" />
                      <span className="w-3 h-3 rounded bg-red-400" />
                      <span className="w-3 h-3 rounded bg-red-500" />
                      <span className="w-3 h-3 rounded bg-red-700" />
                      <span>More</span>
                    </div>
                  </div>
                </div>

                {/* Returning Customers Card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-sky-600" />
                        Customers Who Came Back
                      </h3>
                      <span className="text-xs font-bold text-slate-400">Last {reportData.days} days</span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4">
                      <div>
                        <p className="text-5xl font-black bg-gradient-to-r from-red-600 to-sky-600 bg-clip-text text-transparent">
                          {reportData.retention.rate}%
                        </p>
                        <p className="text-sm font-bold text-slate-700 mt-2">
                          {reportData.retention.returned_customers} out of {reportData.retention.total_visited} customers visited more than once
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Returning Bathaque members in the last {reportData.days} days
                        </p>
                      </div>

                      <div className="shrink-0">
                        <div
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border ${
                            reportData.retention.diff >= 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          <span>{reportData.retention.diff >= 0 ? '↗' : '↘'}</span>
                          <span>
                            {reportData.retention.diff >= 0 ? 'Up' : 'Down'} from {reportData.retention.prev_rate}% in previous {reportData.days} days
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Visual retention progress bar */}
                    <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden mt-2">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-red-600 via-rose-500 to-sky-500 transition-all duration-700"
                        style={{ width: `${Math.min(100, reportData.retention.rate)}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-base shrink-0">
                      ⏳
                    </span>
                    <p className="text-xs font-semibold text-slate-600">
                      <strong className="text-slate-900">{reportData.retention.one_time_inactive}</strong> customers visited only once and have not returned for more than two weeks.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bottom Row: 1 Stamp Away + Overdue Regulars */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* 1 Stamp Away from Free Wash (4/5) */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                        <span>🎁</span>
                        <span>{reportData.one_stamp_away.count} customers are 1 stamp away from a bonus</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        The easiest visit you can make: Remind them that their free wash reward is close.
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-red-50 text-red-700 text-xs font-black shrink-0">
                      4 / 5
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                    {reportData.one_stamp_away.customers.length === 0 ? (
                      <div className="py-10 text-center text-xs font-semibold text-slate-400">
                        No customers are currently at 4/5 stamps.
                      </div>
                    ) : (
                      reportData.one_stamp_away.customers.map((c) => (
                        <div key={c.bathaque_id} className="py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 rounded-xl px-2 transition">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${getAvatarGradient(c.bathaque_id)} text-white text-xs font-extrabold flex items-center justify-center shrink-0`}>
                              {getInitials(c.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">{c.name}</p>
                              <p className="text-xs text-slate-500 truncate">
                                <span className="font-bold text-red-600">4/5</span> • APEX Protection Car Care • Last visit{' '}
                                {c.days_ago === 0 ? 'today' : c.days_ago !== null ? `${c.days_ago} days ago` : 'N/A'}
                              </p>
                            </div>
                          </div>
                          <Link
                            to={`/customers/${c.customer_id}`}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-red-600 text-slate-700 hover:text-white text-xs font-bold transition-all active:scale-95 shrink-0"
                          >
                            View
                          </Link>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter('one_away');
                        setCardFilter('all');
                        setPage(1);
                        setActiveTab('customers');
                      }}
                      className="text-xs font-extrabold text-red-600 hover:text-red-700 hover:underline transition"
                    >
                      Show all ({reportData.one_stamp_away.count}) in Customers →
                    </button>
                  </div>
                </div>

                {/* Overdue Regular Customers */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                        <span>⏰</span>
                        <span>{reportData.overdue_regulars.count} of your regular customers are overdue</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        They visited regularly and then stopped. Remind them before they go to others.
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 text-xs font-black shrink-0">
                      Win Back
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1 flex-1">
                    {reportData.overdue_regulars.customers.length === 0 ? (
                      <div className="py-10 text-center text-xs font-semibold text-slate-400">
                        All regular Bathaque customers are visiting on schedule!
                      </div>
                    ) : (
                      reportData.overdue_regulars.customers.map((c) => (
                        <div key={c.bathaque_id} className="py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 rounded-xl px-2 transition">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${getAvatarGradient(c.bathaque_id)} text-white text-xs font-extrabold flex items-center justify-center shrink-0`}>
                              {getInitials(c.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">{c.name}</p>
                              <p className="text-xs text-slate-500 truncate">
                                Usually every <strong className="text-slate-700">{c.avg_interval_days} days</strong> • Last visit{' '}
                                <strong className="text-amber-700">{c.days_since_last} days ago</strong>
                              </p>
                            </div>
                          </div>
                          <Link
                            to={`/customers/${c.customer_id}`}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-sky-600 text-slate-700 hover:text-white text-xs font-bold transition-all active:scale-95 shrink-0"
                          >
                            View
                          </Link>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter('inactive');
                        setCardFilter('all');
                        setPage(1);
                        setActiveTab('customers');
                      }}
                      className="text-xs font-extrabold text-sky-600 hover:text-sky-700 hover:underline transition"
                    >
                      Show inactive in Customers →
                    </button>
                  </div>
                </div>
              </div>

              {/* ============================================================= */}
              {/* ADVANCED ANALYTICS ROW 1: Visits, Top Customers, Funnel       */}
              {/* ============================================================= */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* 1. Customer Visits Area Chart */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                      </span>
                      Customer Visits
                    </h3>
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                      {[30, 60, 90].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setReportDays(d)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold transition ${
                            reportDays === d
                              ? 'bg-red-600 text-white shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="h-56 w-full mt-auto">
                    {(reportData.customer_visits || []).some((pt) => pt.visits > 0) ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={reportData.customer_visits} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                          <defs>
                            <linearGradient id="apexVisitsGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#dc2626" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#dc2626" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 600 }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={22}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 600 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              border: 'none',
                              borderRadius: '12px',
                              color: '#fff',
                              fontSize: '12px',
                              fontWeight: 700,
                            }}
                            formatter={(value) => [`${value} visit(s)`, 'Visits']}
                          />
                          <Area
                            type="monotone"
                            dataKey="visits"
                            stroke="#dc2626"
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#apexVisitsGrad)"
                            activeDot={{ r: 5, fill: '#dc2626', stroke: '#fff', strokeWidth: 2 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs font-semibold">
                        <span>No Bathaque visits recorded in the last {reportDays} days</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Top Customers VIP Leaderboard */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-base">
                        🏆
                      </span>
                      Top Customers
                    </h3>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Leaderboard</span>
                  </div>

                  <div className="grid grid-cols-12 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 pb-2 border-b border-slate-100">
                    <span className="col-span-7">Customer</span>
                    <span className="col-span-2 text-center">Visits</span>
                    <span className="col-span-3 text-right">Rewards</span>
                  </div>

                  <div className="divide-y divide-slate-100 flex-1 overflow-y-auto max-h-56">
                    {(reportData.top_customers || []).length === 0 ? (
                      <div className="h-44 flex items-center justify-center text-xs font-semibold text-slate-400">
                        No top customers yet
                      </div>
                    ) : (
                      reportData.top_customers.map((tc) => {
                        const medalClass =
                          tc.rank === 1
                            ? 'bg-amber-400 text-slate-950 shadow-amber-400/40'
                            : tc.rank === 2
                            ? 'bg-slate-300 text-slate-800'
                            : tc.rank === 3
                            ? 'bg-orange-400 text-white'
                            : 'bg-slate-100 text-slate-500';
                        return (
                          <Link
                            key={tc.bathaque_id}
                            to={`/customers/${tc.customer_id}`}
                            className="grid grid-cols-12 items-center py-2.5 hover:bg-slate-50 rounded-lg px-1 transition group"
                          >
                            <div className="col-span-7 flex items-center gap-2.5 min-w-0">
                              <span className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 shadow-sm ${medalClass}`}>
                                {tc.rank}
                              </span>
                              <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarGradient(tc.bathaque_id)} text-white text-[11px] font-extrabold flex items-center justify-center shrink-0`}>
                                {getInitials(tc.name)}
                              </div>
                              <span className="text-xs font-bold text-slate-800 group-hover:text-red-600 truncate transition">
                                {tc.name}
                              </span>
                            </div>
                            <div className="col-span-2 text-center font-black text-sm text-slate-900">
                              {tc.visits}
                            </div>
                            <div className="col-span-3 flex justify-end">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-xs font-extrabold">
                                🎁 {tc.rewards}
                              </span>
                            </div>
                          </Link>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 3. Customer Conversion Funnel */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                        </svg>
                      </span>
                      Customer Funnel
                    </h3>
                    <span className="text-[11px] font-bold text-slate-400">Conversion</span>
                  </div>

                  <div className="space-y-4 my-auto">
                    {(() => {
                      const funnel = reportData.customer_funnel || [];
                      const maxVal = Math.max(1, ...funnel.map((f) => f.count));
                      const barStyles = [
                        'from-slate-800 to-slate-950',
                        'from-red-500 to-rose-600',
                        'from-sky-500 to-blue-600',
                        'from-amber-400 to-orange-500',
                      ];
                      return funnel.map((step, idx) => {
                        const pct = Math.round((step.count / maxVal) * 100);
                        return (
                          <div key={step.stage} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-700">{step.stage}</span>
                              <div className="flex items-center gap-2">
                                <span className="font-black text-slate-900">{step.count}</span>
                                <span className="text-[10px] font-bold text-slate-400 w-9 text-right">{pct}%</span>
                              </div>
                            </div>
                            <div className="w-full h-3.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full bg-gradient-to-r ${barStyles[idx % barStyles.length]} transition-all duration-700`}
                                style={{ width: `${Math.max(step.count > 0 ? 6 : 0, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              </div>

              {/* ============================================================= */}
              {/* ADVANCED ANALYTICS ROW 2: Top Products, Loyalty Rev, Rev Time */}
              {/* ============================================================= */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* 4. Top Products & Services */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                        </svg>
                      </span>
                      Top Products &amp; Services
                    </h3>
                    <span className="text-[11px] font-bold text-slate-400">Last {reportDays}d</span>
                  </div>

                  <div className="space-y-3.5 flex-1 flex flex-col justify-center">
                    {(reportData.top_products || []).length === 0 ? (
                      <div className="py-12 text-center text-xs font-semibold text-slate-400">
                        No products or services recorded in the last {reportDays} days
                      </div>
                    ) : (
                      (() => {
                        const maxQty = Math.max(1, ...reportData.top_products.map((p) => p.count));
                        return reportData.top_products.map((prod, idx) => {
                          const w = Math.max(8, Math.round((prod.count / maxQty) * 100));
                          return (
                            <div key={prod.name + idx} className="space-y-1">
                              <div className="flex items-center justify-between text-xs gap-2">
                                <span className="font-bold text-slate-800 truncate">{prod.name}</span>
                                <span className="font-extrabold text-slate-900 shrink-0">
                                  {prod.count}× <span className="text-slate-400 font-semibold">(AED {prod.revenue.toFixed(0)})</span>
                                </span>
                              </div>
                              <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-red-600 to-rose-400 transition-all duration-700"
                                  style={{ width: `${w}%` }}
                                />
                              </div>
                            </div>
                          );
                        });
                      })()
                    )}
                  </div>
                </div>

                {/* 5. Loyalty Revenue Breakdown */}
                <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 rounded-2xl border border-slate-800 p-6 text-white shadow-lg flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <h3 className="text-base font-black text-white flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </span>
                      Loyalty Revenue
                    </h3>
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-800 border border-slate-700">
                      {[30, 60, 90].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setReportDays(d)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold transition ${
                            reportDays === d
                              ? 'bg-emerald-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {/* Total Loyalty Revenue */}
                    <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Total Loyalty Revenue ({reportDays}d)
                      </p>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-3xl font-black text-white">
                          {(reportData.loyalty_revenue?.total_revenue || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </span>
                        <span className="text-xs font-bold text-emerald-400">AED</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/20">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Product Sales</p>
                        <p className="text-lg font-black text-white mt-1">
                          {(reportData.loyalty_revenue?.product_sales || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                          <span className="text-[10px] text-sky-300">AED</span>
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">Retail product items</p>
                      </div>

                      <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Service / Wash</p>
                        <p className="text-lg font-black text-white mt-1">
                          {(reportData.loyalty_revenue?.service_revenue || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                          <span className="text-[10px] text-emerald-300">AED</span>
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">Loyalty wash orders</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 6. Revenue Over Time Area Chart */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                        </svg>
                      </span>
                      Revenue Over Time
                    </h3>
                    <span className="text-[11px] font-bold text-slate-400">AED / Day</span>
                  </div>

                  <div className="h-56 w-full mt-auto">
                    {(reportData.revenue_over_time || []).some((pt) => pt.revenue > 0) ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={reportData.revenue_over_time} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                          <defs>
                            <linearGradient id="apexRevGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 600 }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={22}
                          />
                          <YAxis
                            tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 600 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              border: 'none',
                              borderRadius: '12px',
                              color: '#fff',
                              fontSize: '12px',
                              fontWeight: 700,
                            }}
                            formatter={(value) => [`AED ${Number(value).toFixed(2)}`, 'Revenue']}
                          />
                          <Area
                            type="monotone"
                            dataKey="revenue"
                            stroke="#0284c7"
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#apexRevGrad)"
                            activeDot={{ r: 5, fill: '#0284c7', stroke: '#fff', strokeWidth: 2 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs font-semibold bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
                        <span>No paid loyalty revenue in the last {reportDays} days</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* ACTIVITY LOG MODAL                                                 */}
      {/* ================================================================= */}
      {showActivityModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">Bathaque Activity Log</h3>
                <p className="text-xs text-slate-400">Latest 60 loyalty wash &amp; free reward transactions</p>
              </div>
              <button
                type="button"
                onClick={() => setShowActivityModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white flex items-center justify-center transition"
              >
                ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto divide-y divide-slate-100">
              {activityLoading ? (
                <div className="py-12 text-center text-sm font-semibold text-slate-400">Loading activity log...</div>
              ) : activities.length === 0 ? (
                <div className="py-12 text-center text-sm font-semibold text-slate-400">No Bathaque activity recorded yet.</div>
              ) : (
                activities.map((a) => (
                  <div key={a.order_id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                          {a.bathaque_id}
                        </span>
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {a.customer_name || 'APEX Member'}
                        </span>
                        {a.payment_status === 'free' ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                            🎁 Free Wash Redeemed
                          </span>
                        ) : Number(a.discount) > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                            Discounted (No Stamp)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-extrabold">
                            +1 Wash Stamp
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Order #{a.order_id} • {a.vehicle_plate || 'N/A'} • AED {parseFloat(a.total || 0).toFixed(2)} •{' '}
                        {new Date(a.created_at).toLocaleString()}
                      </p>
                    </div>
                    <Link
                      to={`/orders/${a.order_id}`}
                      onClick={() => setShowActivityModal(false)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-sky-600 text-slate-700 hover:text-white text-xs font-bold transition shrink-0"
                    >
                      Order
                    </Link>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BUSINESS LOCATION (APPLE WALLET GEOFENCE) MODAL                    */}
      {/* ================================================================= */}
      {showLocationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-white flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-400">📍</span>
                  <h3 className="text-base font-black">Business Location Alert (Apple Wallet)</h3>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Customers receive a Lock Screen alert when within range ({walletStats.registered_devices} active iPhone{walletStats.registered_devices === 1 ? '' : 's'}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white flex items-center justify-center transition"
              >
                ✕
              </button>
            </div>

            {locationLoading ? (
              <div className="p-10 text-center text-sm font-semibold text-slate-400">
                Loading location settings...
              </div>
            ) : (
              <form onSubmit={handleSaveLocation} className="p-6 space-y-4 overflow-y-auto">
                {/* Search Business Name or Address */}
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">
                    Search for business name or address
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={geoSearch}
                      onChange={(e) => setGeoSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleGeoSearch();
                        }
                      }}
                      placeholder="e.g. S113 Hay Tiraf Sharjah, Kalba..."
                      className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-red-500 focus:ring-2 focus:ring-red-500/20 outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleGeoSearch}
                      disabled={geoSearching}
                      className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-sky-600 text-white text-xs font-bold transition active:scale-95 disabled:opacity-50"
                    >
                      {geoSearching ? 'Searching...' : 'Search'}
                    </button>
                  </div>
                  {geoResults.length > 0 && (
                    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200 max-h-40 overflow-y-auto">
                      {geoResults.map((place) => (
                        <button
                          key={place.place_id}
                          type="button"
                          onClick={() => {
                            setLocForm((prev) => ({
                              ...prev,
                              location_address: place.display_name.slice(0, 220),
                              latitude: Number(place.lat).toFixed(6),
                              longitude: Number(place.lon).toFixed(6),
                            }));
                            setGeoResults([]);
                            toast.success('Location selected! Click Save & Push to update all Apple Wallet cards.');
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50 transition text-xs"
                        >
                          <p className="font-bold text-slate-800 line-clamp-1">{place.display_name}</p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {Number(place.lat).toFixed(6)}, {Number(place.lon).toFixed(6)}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active Toggle & Location Name */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                      Location Name
                    </label>
                    <input
                      type="text"
                      value={locForm.location_name}
                      onChange={(e) => setLocForm({ ...locForm, location_name: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                      <span className="text-xs font-bold text-slate-700">Location Alert Active</span>
                      <input
                        type="checkbox"
                        checked={locForm.location_enabled}
                        onChange={(e) => setLocForm({ ...locForm, location_enabled: e.target.checked })}
                        className="w-4 h-4 accent-red-600 rounded"
                      />
                    </label>
                  </div>
                </div>

                {/* Full Address */}
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Address
                  </label>
                  <input
                    type="text"
                    value={locForm.location_address}
                    onChange={(e) => setLocForm({ ...locForm, location_address: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none"
                  />
                </div>

                {/* Coordinates + Range */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                      Latitude
                    </label>
                    <input
                      type="text"
                      value={locForm.latitude}
                      onChange={(e) => setLocForm({ ...locForm, latitude: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                      Longitude
                    </label>
                    <input
                      type="text"
                      value={locForm.longitude}
                      onChange={(e) => setLocForm({ ...locForm, longitude: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                      Range (meters)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={1000}
                      value={locForm.max_distance}
                      onChange={(e) => setLocForm({ ...locForm, max_distance: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-sky-500 outline-none"
                    />
                  </div>
                </div>

                {/* Notification Message */}
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Nearby Lock Screen Offer Message
                  </label>
                  <textarea
                    rows={3}
                    maxLength={250}
                    value={locForm.relevant_text}
                    onChange={(e) => setLocForm({ ...locForm, relevant_text: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-red-500 outline-none resize-none"
                    placeholder="Message shown on iPhone Lock Screen when near your center..."
                  />
                </div>

                {/* Actions */}
                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowLocationModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={locationSaving}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white text-xs font-extrabold shadow-md shadow-red-600/30 hover:-translate-y-0.5 active:scale-95 transition-all disabled:opacity-60"
                  >
                    {locationSaving ? 'Saving & Pushing...' : '📍 Save & Push to All Wallet Cards'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default BathaqueDashboard;
