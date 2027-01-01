import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Plus,
  Monitor,
  Clock,
  Moon,
  Repeat,
  X,
  Trash2,
  Check,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpRight,
  GanttChartSquare,
  Maximize2,
  Minimize2,
  AlertTriangle,
  CheckCircle2,
  Search,
  GripVertical,
  RotateCcw,
} from 'lucide-react';

// Current reference time: Friday, January 1, 2027 at 12:36 PM AEDT
const TODAY_DATE = new Date(2027, 0, 1);
const NOW_MINUTES = 12 * 60 + 36;
const NOW_LABEL = '12:36';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const LAYOUTS = {
  fourth_wing: {
    id: 'fourth_wing',
    name: 'Fourth Wing',
    category: 'Poster Showcase',
    accent: '#2563eb',
    borderLeft: 'border-l-blue-600',
  },
  menu_boards: {
    id: 'menu_boards',
    name: 'Digital Menu Boards',
    category: 'F&B Signage',
    accent: '#059669',
    borderLeft: 'border-l-emerald-600',
  },
  corporate_videos: {
    id: 'corporate_videos',
    name: 'Corporate Videos',
    category: 'Broadcast Loop',
    accent: '#4f46e5',
    borderLeft: 'border-l-indigo-600',
  },
  four_zones: {
    id: 'four_zones',
    name: 'Four Zones',
    category: 'Multi-Widget',
    accent: '#d97706',
    borderLeft: 'border-l-amber-500',
  },
  movie_hall: {
    id: 'movie_hall',
    name: 'Movie Hall Posters',
    category: 'Cinema Lobby',
    accent: '#e11d48',
    borderLeft: 'border-l-rose-500',
  },
};

const INITIAL_FRAMES = [
  { id: 'oculus-01', name: 'oculus-01', location: 'Main Foyer', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 3' },
  { id: 'oculus-02', name: 'oculus-02', location: 'West Wing', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 3' },
  { id: 'oculus-03', name: 'oculus-03', location: 'Cinema Entry', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 1119' },
  { id: 'lobby-wall', name: 'Lobby Wall', location: 'Atrium 4K', status: 'online', resolution: '3840×2160', timezone: 'AEDT · UTC+11', rev: 'rev 42' },
  { id: 'cafe-display', name: 'Cafe Display', location: 'Ground Cafe', status: 'offline', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 8' },
  { id: 'entrance-kiosk', name: 'Entrance Kiosk', location: 'North Gate', status: 'offline', resolution: '1080×1920', timezone: 'AEDT · UTC+11', rev: 'rev 12' },
  { id: 'lounge-east', name: 'Lounge East', location: 'VIP Mezzanine', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 19' },
  { id: 'bar-menu-01', name: 'Bar Menu 01', location: 'Concourse Bar', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 24' },
  { id: 'box-office', name: 'Box Office', location: 'Ticket Hall', status: 'online', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 7' },
  { id: 'parking-exit', name: 'Parking Exit', location: 'Basement B1', status: 'offline', resolution: '1920×1080', timezone: 'AEDT · UTC+11', rev: 'rev 4' },
];

const INITIAL_SLOTS = [
  { id: 's1', frameId: 'oculus-01', layoutId: 'fourth_wing', days: [0, 1, 2, 3, 4, 5, 6], start: '06:00', end: '18:00', note: 'Primary daytime showcase' },
  { id: 's2', frameId: 'oculus-01', layoutId: 'movie_hall', days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '22:00', note: 'Evening cinema poster reel' },
  { id: 's3', frameId: 'oculus-02', layoutId: 'corporate_videos', days: [1, 2, 3, 4, 5], start: '07:00', end: '13:00', note: 'Weekday corporate updates' },
  { id: 's4', frameId: 'oculus-02', layoutId: 'four_zones', days: [0, 1, 2, 3, 4, 5, 6], start: '13:00', end: '21:00', note: 'Weather, news & posters' },
  { id: 's5', frameId: 'oculus-03', layoutId: 'movie_hall', days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '16:00', note: 'Now showing matinee' },
  { id: 's6', frameId: 'oculus-03', layoutId: 'fourth_wing', days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '23:00', note: 'Prime-time feature poster' },
  { id: 's7', frameId: 'lobby-wall', layoutId: 'four_zones', days: [0, 1, 2, 3, 4, 5, 6], start: '06:30', end: '12:00', note: 'Morning welcome board' },
  { id: 's8', frameId: 'lobby-wall', layoutId: 'corporate_videos', days: [0, 1, 2, 3, 4, 5, 6], start: '12:00', end: '19:30', note: 'All-hands highlights loop' },
  { id: 's9', frameId: 'cafe-display', layoutId: 'menu_boards', days: [0, 1, 2, 3, 4, 5, 6], start: '07:00', end: '17:00', note: 'Breakfast & lunch specials' },
  { id: 's10', frameId: 'entrance-kiosk', layoutId: 'fourth_wing', days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00', note: 'Wayfinding + feature art' },
  { id: 's11', frameId: 'lounge-east', layoutId: 'movie_hall', days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '22:00', note: 'Lounge ambient reel' },
  { id: 's12', frameId: 'bar-menu-01', layoutId: 'menu_boards', days: [0, 1, 2, 3, 4, 5, 6], start: '11:00', end: '23:00', note: 'Drinks & snacks menu' },
];

function timeToMinutes(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function formatHour(h) {
  return `${String(h).padStart(2, '0')}:00`;
}

function getStartOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDaySummary(days) {
  if (days.length === 7) return 'Every day';
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Weekdays';
  if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
  return days
    .slice()
    .sort((a, b) => a - b)
    .map((d) => DAY_LABELS[d])
    .join(', ');
}

function LayoutThumbnail({ layoutId, className = 'w-12 h-8' }) {
  switch (layoutId) {
    case 'fourth_wing':
      return (
        <div className={`${className} rounded overflow-hidden shrink-0 border border-slate-200/80 bg-gradient-to-b from-slate-200 via-sky-200 to-slate-700 relative`}>
          <svg viewBox="0 0 64 40" className="w-full h-full object-cover" preserveAspectRatio="none">
            <defs>
              <linearGradient id="fw-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="55%" stopColor="#e2e8f0" />
                <stop offset="100%" stopColor="#94a3b8" />
              </linearGradient>
            </defs>
            <rect width="64" height="40" fill="url(#fw-sky)" />
            <path d="M0 28 L14 14 L28 24 L42 10 L58 26 L64 20 L64 40 L0 40 Z" fill="#475569" opacity="0.65" />
            <path d="M0 32 L18 22 L34 30 L52 18 L64 28 L64 40 L0 40 Z" fill="#1e293b" opacity="0.85" />
            <rect x="6" y="6" width="22" height="3" rx="1.5" fill="#0f172a" opacity="0.35" />
          </svg>
        </div>
      );
    case 'menu_boards':
      return (
        <div className={`${className} rounded overflow-hidden shrink-0 border border-emerald-200 bg-emerald-950 p-1 flex flex-col gap-0.5`}>
          <div className="flex items-center justify-between">
            <div className="h-1.5 w-5 rounded-sm bg-emerald-400" />
            <div className="h-1.5 w-2 rounded-sm bg-amber-300" />
          </div>
          <div className="grid grid-cols-3 gap-0.5 flex-1">
            <div className="rounded-[2px] bg-emerald-800/90 border border-emerald-700/60" />
            <div className="rounded-[2px] bg-emerald-700/80 border border-emerald-600/60" />
            <div className="rounded-[2px] bg-amber-500/70 border border-amber-400/60" />
          </div>
        </div>
      );
    case 'corporate_videos':
      return (
        <div className={`${className} rounded overflow-hidden shrink-0 border border-indigo-200 bg-gradient-to-br from-indigo-900 via-slate-900 to-indigo-700 relative flex items-center justify-center`}>
          <div className="w-4 h-4 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center border border-white/40">
            <div className="w-0 h-0 border-t-[3px] border-t-transparent border-l-[5px] border-l-white border-b-[3px] border-b-transparent ml-0.5" />
          </div>
          <div className="absolute bottom-1 left-1 right-1 h-0.5 bg-white/25 rounded-full overflow-hidden">
            <div className="w-2/3 h-full bg-indigo-400" />
          </div>
        </div>
      );
    case 'four_zones':
      return (
        <div className={`${className} rounded overflow-hidden shrink-0 border border-amber-200 bg-slate-100 p-0.5 grid grid-cols-2 grid-rows-2 gap-0.5`}>
          <div className="rounded-[2px] bg-amber-400/80" />
          <div className="rounded-[2px] bg-sky-400/80" />
          <div className="rounded-[2px] bg-slate-800/90" />
          <div className="rounded-[2px] bg-emerald-400/80" />
        </div>
      );
    case 'movie_hall':
    default:
      return (
        <div className={`${className} rounded overflow-hidden shrink-0 border border-rose-200 bg-slate-900 p-0.5 flex gap-0.5`}>
          <div className="flex-1 rounded-[2px] bg-gradient-to-b from-rose-500 to-slate-900" />
          <div className="flex-1 rounded-[2px] bg-gradient-to-b from-amber-400 to-slate-900" />
          <div className="flex-1 rounded-[2px] bg-gradient-to-b from-blue-500 to-slate-900" />
        </div>
      );
  }
}

// Reusable Shadcn-style Alert Dialog
function AlertDialog({
  open,
  variant = 'primary',
  icon,
  title,
  description,
  cancelLabel = 'Cancel',
  confirmLabel = 'Confirm',
  onCancel,
  onConfirm,
}) {
  if (!open) return null;

  const confirmClasses =
    variant === 'destructive'
      ? 'bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-500/20'
      : 'bg-blue-600 hover:bg-blue-700 text-white focus:ring-blue-500/20';

  const iconBgClasses =
    variant === 'destructive'
      ? 'bg-rose-50 text-rose-600 border-rose-200'
      : variant === 'warning'
      ? 'bg-amber-50 text-amber-600 border-amber-200'
      : 'bg-blue-50 text-blue-600 border-blue-200';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[2px] animate-in fade-in duration-150">
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
      >
        <div className="flex items-start gap-3.5">
          <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${iconBgClasses}`}>
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h3>
            <div className="text-xs text-slate-600 mt-1.5 leading-relaxed">{description}</div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-200"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 px-4 rounded-md text-xs font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 ${confirmClasses}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  // Drawer open & adjustable width state
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerWidth, setDrawerWidth] = useState(1280);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  // Schedule state
  const [viewMode, setViewMode] = useState('week'); // 'week' | 'day'
  const [currentDate, setCurrentDate] = useState(TODAY_DATE);
  const [selectedFrameId, setSelectedFrameId] = useState('oculus-01');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarFilter, setSidebarFilter] = useState('all');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [ganttFilter, setGanttFilter] = useState('all');
  const [showNightOverlay, setShowNightOverlay] = useState(true);

  const [nightMode, setNightMode] = useState({
    enabled: true,
    starts: '22:00',
    ends: '06:30',
    brightness: 35,
    warmth: 40,
  });

  const [slots, setSlots] = useState(INITIAL_SLOTS);
  const [isDirty, setIsDirty] = useState(false);

  // Slot editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState(null);
  const [formState, setFormState] = useState({
    frameId: 'oculus-01',
    layoutId: 'fourth_wing',
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '06:00',
    end: '18:00',
    note: '',
  });
  const [editorDirty, setEditorDirty] = useState(false);

  // Shadcn Alert Dialog state: { type: 'delete' | 'save-slot' | 'save-schedule' | 'discard-drawer' | 'discard-editor', payload?: any }
  const [alertState, setAlertState] = useState(null);

  // Toast notification state
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  const ganttScrollRef = useRef(null);
  const weekScrollRef = useRef(null);

  // Initialize sensible drawer width for current viewport
  useEffect(() => {
    const initialW = Math.min(1340, Math.max(760, Math.round(window.innerWidth * 0.92)));
    setDrawerWidth(initialW);
  }, []);

  // Drag-to-resize handler for left edge of drawer
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e) => {
      const nextWidth = window.innerWidth - e.clientX;
      const clamped = Math.max(760, Math.min(window.innerWidth, nextWidth));
      setDrawerWidth(clamped);
      if (isMaximized) setIsMaximized(false);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, isMaximized]);

  // Auto-scroll timelines to current hour
  useEffect(() => {
    if (!drawerOpen) return;
    if (viewMode === 'week' && weekScrollRef.current) {
      weekScrollRef.current.scrollTop = 5.5 * 52;
    }
    if (viewMode === 'day' && ganttScrollRef.current) {
      const containerWidth = ganttScrollRef.current.clientWidth || 900;
      const hourWidth = 96;
      ganttScrollRef.current.scrollLeft = Math.max(0, 12 * hourWidth - containerWidth / 2 + 120);
    }
  }, [viewMode, drawerOpen]);

  const activeFrame = useMemo(
    () => INITIAL_FRAMES.find((f) => f.id === selectedFrameId) || INITIAL_FRAMES[0],
    [selectedFrameId]
  );

  const weekStart = useMemo(() => getStartOfWeek(currentDate), [currentDate]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const dateRangeLabel = useMemo(() => {
    if (viewMode === 'week') {
      const start = weekDays[0];
      const end = weekDays[6];
      const startStr = start.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: start.getFullYear() !== end.getFullYear() ? 'numeric' : undefined,
      });
      const endStr = end.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return `${startStr} – ${endStr}`;
    }
    return currentDate.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, [viewMode, weekDays, currentDate]);

  const activeNowSlot = useMemo(() => {
    const todayDow = TODAY_DATE.getDay();
    return slots.find(
      (s) =>
        s.frameId === selectedFrameId &&
        s.days.includes(todayDow) &&
        timeToMinutes(s.start) <= NOW_MINUTES &&
        NOW_MINUTES < timeToMinutes(s.end)
    );
  }, [slots, selectedFrameId]);

  const filteredSidebarFrames = useMemo(() => {
    return INITIAL_FRAMES.filter((f) => {
      const matchesStatus = sidebarFilter === 'all' || f.status === sidebarFilter;
      const q = sidebarSearch.trim().toLowerCase();
      const matchesSearch =
        !q || f.name.toLowerCase().includes(q) || f.location.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [sidebarFilter, sidebarSearch]);

  const filteredGanttFrames = useMemo(() => {
    if (ganttFilter === 'all') return INITIAL_FRAMES;
    return INITIAL_FRAMES.filter((f) => f.status === ganttFilter);
  }, [ganttFilter]);

  const onlineCount = INITIAL_FRAMES.filter((f) => f.status === 'online').length;
  const offlineCount = INITIAL_FRAMES.length - onlineCount;

  const handlePrev = () => setCurrentDate((prev) => addDays(prev, viewMode === 'week' ? -7 : -1));
  const handleNext = () => setCurrentDate((prev) => addDays(prev, viewMode === 'week' ? 7 : 1));
  const handleToday = () => setCurrentDate(TODAY_DATE);

  const openCreateModal = (frameIdOverride, dayIndexOverride, startHourOverride) => {
    const startH = typeof startHourOverride === 'number' ? startHourOverride : 9;
    const endH = Math.min(23, startH + 3);
    setEditingSlot(null);
    setFormState({
      frameId: frameIdOverride || selectedFrameId,
      layoutId: 'fourth_wing',
      days: typeof dayIndexOverride === 'number' ? [dayIndexOverride] : [0, 1, 2, 3, 4, 5, 6],
      start: `${String(startH).padStart(2, '0')}:00`,
      end: `${String(endH).padStart(2, '0')}:00`,
      note: '',
    });
    setEditorDirty(false);
    setEditorOpen(true);
  };

  const openEditModal = (slot) => {
    setEditingSlot(slot);
    setFormState({
      frameId: slot.frameId,
      layoutId: slot.layoutId,
      days: [...slot.days],
      start: slot.start,
      end: slot.end,
      note: slot.note || '',
    });
    setEditorDirty(false);
    setEditorOpen(true);
  };

  const updateFormField = (patch) => {
    setFormState((prev) => ({ ...prev, ...patch }));
    setEditorDirty(true);
  };

  const toggleFormDay = (dayIdx) => {
    setFormState((prev) => {
      const exists = prev.days.includes(dayIdx);
      const next = exists ? prev.days.filter((d) => d !== dayIdx) : [...prev.days, dayIdx];
      return { ...prev, days: next.length > 0 ? next : prev.days };
    });
    setEditorDirty(true);
  };

  // Close drawer with discard guard
  const requestCloseDrawer = () => {
    if (isDirty) {
      setAlertState({ type: 'discard-drawer' });
    } else {
      setDrawerOpen(false);
    }
  };

  // Close slot editor with discard guard
  const requestCloseEditor = () => {
    if (editorDirty) {
      setAlertState({ type: 'discard-editor' });
    } else {
      setEditorOpen(false);
    }
  };

  // Trigger Alert Dialog before saving slot changes
  const handleSubmitSlotForm = (e) => {
    e.preventDefault();
    if (timeToMinutes(formState.end) <= timeToMinutes(formState.start)) {
      showToast('End time must be after start time.', 'error');
      return;
    }
    setAlertState({
      type: 'save-slot',
      payload: {
        isEdit: Boolean(editingSlot),
        layoutName: LAYOUTS[formState.layoutId]?.name || 'Layout',
        frameName: INITIAL_FRAMES.find((f) => f.id === formState.frameId)?.name || formState.frameId,
        timeWindow: `${formState.start}–${formState.end}`,
      },
    });
  };

  // Execute confirmed Alert Dialog actions
  const handleConfirmAlert = () => {
    if (!alertState) return;

    switch (alertState.type) {
      case 'save-slot': {
        if (editingSlot) {
          setSlots((prev) => prev.map((s) => (s.id === editingSlot.id ? { ...s, ...formState } : s)));
          showToast(`Updated "${alertState.payload.layoutName}" on ${alertState.payload.frameName}.`);
        } else {
          setSlots((prev) => [...prev, { id: `slot-${Date.now()}`, ...formState }]);
          showToast(`Added "${alertState.payload.layoutName}" to ${alertState.payload.frameName}.`);
        }
        setIsDirty(true);
        setEditorDirty(false);
        setEditorOpen(false);
        break;
      }
      case 'delete': {
        const target = alertState.payload;
        setSlots((prev) => prev.filter((s) => s.id !== target.id));
        setIsDirty(true);
        setEditorDirty(false);
        setEditorOpen(false);
        showToast(`Deleted "${target.layoutName}" (${target.start}–${target.end}).`);
        break;
      }
      case 'save-schedule': {
        setIsDirty(false);
        showToast('Schedule saved. Frames will sync within 30 seconds.');
        break;
      }
      case 'discard-drawer': {
        setIsDirty(false);
        setEditorOpen(false);
        setDrawerOpen(false);
        break;
      }
      case 'discard-editor': {
        setEditorDirty(false);
        setEditorOpen(false);
        break;
      }
      default:
        break;
    }

    setAlertState(null);
  };

  const handleJumpToFrameWeek = (frameId) => {
    setSelectedFrameId(frameId);
    setViewMode('week');
  };

  const WEEK_HOUR_HEIGHT = 52;
  const nightStartMin = timeToMinutes(nightMode.starts);
  const nightEndMin = timeToMinutes(nightMode.ends);
  const GANTT_HOUR_WIDTH = 96;
  const GANTT_TOTAL_WIDTH = 24 * GANTT_HOUR_WIDTH;

  const computedDrawerWidth = isMaximized ? '100vw' : `${drawerWidth}px`;

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-100 relative font-sans text-slate-900 select-none sm:select-auto">
      {/* Subtle host-page backdrop so the adjustable drawer feels native */}
      <div className="absolute inset-0 p-8 flex flex-col justify-between bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]">
        <div className="max-w-md space-y-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-slate-200 text-slate-600 shadow-sm">
            <Monitor className="w-3.5 h-3.5 text-slate-400" />
            Host Console
          </span>
          <h1 className="text-xl font-semibold text-slate-800 tracking-tight">
            Frame Administration
          </h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            The Schedule Manager opens in an adjustable-width slide-over drawer. Click below if you close it.
          </p>
          <button
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-sm transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            Open Schedule Drawer
          </button>
        </div>
      </div>

      {/* Dimmed backdrop when drawer is open */}
      {drawerOpen && (
        <div
          onClick={requestCloseDrawer}
          className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] transition-opacity"
        />
      )}

      {/* 1. ADJUSTABLE-WIDTH SLIDE-OVER DRAWER (NO TOP APP BAR) */}
      {drawerOpen && (
        <div
          style={{ width: computedDrawerWidth }}
          className="fixed top-0 right-0 bottom-0 z-40 bg-white shadow-2xl border-l border-slate-200 flex flex-col max-w-full"
        >
          {/* Draggable Resize Handle on Left Edge */}
          {!isMaximized && (
            <div
              onMouseDown={() => setIsResizing(true)}
              title="Drag to resize drawer"
              className={`absolute top-0 bottom-0 -left-1.5 w-3 cursor-col-resize z-50 group flex items-center justify-center transition-colors`}
            >
              <div
                className={`w-[3px] h-full transition-colors ${
                  isResizing ? 'bg-blue-600' : 'bg-transparent group-hover:bg-blue-500/80'
                }`}
              />
              <div
                className={`absolute w-4 h-8 rounded-full border bg-white shadow-sm flex items-center justify-center transition-all ${
                  isResizing
                    ? 'border-blue-500 text-blue-600 scale-105'
                    : 'border-slate-200 text-slate-400 opacity-0 group-hover:opacity-100'
                }`}
              >
                <GripVertical className="w-3 h-3" />
              </div>
            </div>
          )}

          {/* DRAWER HEADER (clean, no mural top app bar) */}
          <header className="shrink-0 bg-white border-b border-slate-200 px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            {/* Left: Drawer Title, frame count, timezone badge, unsaved pill */}
            <div className="flex items-center gap-2.5 min-w-0">
              {viewMode === 'week' && (
                <button
                  onClick={() => setSidebarOpen((v) => !v)}
                  className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors shrink-0"
                  title={sidebarOpen ? 'Collapse frames sidebar' : 'Expand frames sidebar'}
                >
                  {sidebarOpen ? (
                    <PanelLeftClose className="w-4 h-4" />
                  ) : (
                    <PanelLeftOpen className="w-4 h-4" />
                  )}
                </button>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-semibold tracking-tight text-slate-900">
                    Schedule
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                    <Monitor className="w-3 h-3 text-slate-400" />
                    {INITIAL_FRAMES.length} frames
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full tabular-nums">
                    <Clock className="w-3 h-3 text-slate-400" />
                    {activeFrame.timezone}
                  </span>
                  {isDirty && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      Unsaved changes
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {viewMode === 'week'
                    ? `7-day timeline for ${activeFrame.name} · ${activeFrame.location}`
                    : 'Console Gantt view across all enrolled frames and walls'}
                </p>
              </div>
            </div>

            {/* Right: Date Strip, View Switcher, Actions, Maximize, Close */}
            <div className="flex items-center flex-wrap gap-2 shrink-0">
              {/* Date Strip */}
              <div className="inline-flex items-center rounded-md border border-slate-200 bg-white h-8 divide-x divide-slate-200">
                <button
                  onClick={handlePrev}
                  className="px-2 h-full hover:bg-slate-50 text-slate-600 transition-colors"
                  aria-label="Previous"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleToday}
                  className="px-2.5 h-full text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Today
                </button>
                <button
                  onClick={handleNext}
                  className="px-2 h-full hover:bg-slate-50 text-slate-600 transition-colors"
                  aria-label="Next"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <span className="text-xs font-semibold text-slate-800 px-1 min-w-[132px] text-center sm:text-left tabular-nums">
                {dateRangeLabel}
              </span>

              {/* View Switcher */}
              <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 border border-slate-200 h-8">
                <button
                  onClick={() => setViewMode('week')}
                  className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-[5px] text-xs font-medium transition-all ${
                    viewMode === 'week'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Week
                </button>
                <button
                  onClick={() => setViewMode('day')}
                  className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-[5px] text-xs font-medium transition-all ${
                    viewMode === 'day'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GanttChartSquare className="w-3.5 h-3.5" />
                  Day
                </button>
              </div>

              {/* Save schedule button when dirty */}
              {isDirty && (
                <button
                  onClick={() => setAlertState({ type: 'save-schedule' })}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shadow-sm transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save schedule
                </button>
              )}

              {/* Primary + Add slot button */}
              <button
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-sm transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add slot
              </button>

              {/* Maximize / Restore & Close */}
              <div className="flex items-center gap-1 pl-1 border-l border-slate-200 ml-0.5">
                <button
                  onClick={() => setIsMaximized((v) => !v)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                  title={isMaximized ? 'Restore drawer width' : 'Maximize drawer'}
                >
                  {isMaximized ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  onClick={requestCloseDrawer}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                  title="Close drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {/* DRAWER BODY (strict flex / h-full overflow-hidden) */}
          <div className="flex-1 flex min-h-0 overflow-hidden bg-slate-50">
            {viewMode === 'week' ? (
              <div className="flex-1 flex h-full min-h-0 overflow-hidden">
                {/* 2. FIXED / INDEPENDENT-SCROLL ENROLLED FRAMES SIDEBAR */}
                {sidebarOpen && (
                  <aside className="w-64 lg:w-72 shrink-0 h-full bg-white border-r border-slate-200 flex flex-col overflow-hidden">
                    {/* Pinned Sidebar Header + Search + Filters */}
                    <div className="shrink-0 p-3 pb-2.5 border-b border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Enrolled Frames ({INITIAL_FRAMES.length})
                        </h3>
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={sidebarSearch}
                          onChange={(e) => setSidebarSearch(e.target.value)}
                          placeholder="Filter frames..."
                          className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-200 bg-slate-50/70 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        {[
                          { id: 'all', label: `All ${INITIAL_FRAMES.length}` },
                          { id: 'online', label: `Online ${onlineCount}` },
                          { id: 'offline', label: `Offline ${offlineCount}` },
                        ].map((pill) => (
                          <button
                            key={pill.id}
                            onClick={() => setSidebarFilter(pill.id)}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
                              sidebarFilter === pill.id
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {pill.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Independently Scrollable Frame List */}
                    <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-0">
                      {filteredSidebarFrames.length === 0 ? (
                        <div className="text-center py-6 text-xs text-slate-400">
                          No matching frames
                        </div>
                      ) : (
                        filteredSidebarFrames.map((frame) => {
                          const isSelected = frame.id === selectedFrameId;
                          return (
                            <button
                              key={frame.id}
                              onClick={() => setSelectedFrameId(frame.id)}
                              className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                                isSelected
                                  ? 'border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/20'
                                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900 truncate">
                                  {frame.name}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                                    frame.status === 'online'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      frame.status === 'online' ? 'bg-emerald-500' : 'bg-slate-400'
                                    }`}
                                  />
                                  {frame.status === 'online' ? 'Online' : 'Offline'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between mt-1 text-[10px] text-slate-500">
                                <span className="truncate">{frame.location}</span>
                                <span className="font-mono tabular-nums shrink-0">{frame.resolution}</span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>

                    {/* Pinned Sidebar Footer: On frame right now + Compact Night Mode */}
                    <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-3 space-y-3">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                          On the frame right now
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-2">
                          {activeNowSlot ? (
                            <div className="flex items-center gap-2">
                              <LayoutThumbnail layoutId={activeNowSlot.layoutId} className="w-12 h-8" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                  <span className="text-[11px] font-semibold text-slate-900 truncate">
                                    {LAYOUTS[activeNowSlot.layoutId]?.name}
                                  </span>
                                </div>
                                <p className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                                  {activeNowSlot.start}–{activeNowSlot.end}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 py-0.5">
                              Default fallback at {NOW_LABEL}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/80">
                        <div className="flex items-center gap-1.5">
                          <Moon className="w-3.5 h-3.5 text-indigo-600" />
                          <span className="text-[11px] font-medium text-slate-700">
                            Night Mode
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400">
                            {nightMode.starts}–{nightMode.ends}
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            setNightMode((prev) => ({ ...prev, enabled: !prev.enabled }));
                            setIsDirty(true);
                          }}
                          className={`w-8 h-4.5 rounded-full transition-colors p-0.5 flex items-center ${
                            nightMode.enabled ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
                          }`}
                          aria-label="Toggle night mode"
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm block" />
                        </button>
                      </div>
                    </div>
                  </aside>
                )}

                {/* WEEK CALENDAR PANE (pinned headers, independently scrollable 24h grid) */}
                <main className="flex-1 flex flex-col min-w-0 h-full bg-white overflow-hidden">
                  {/* Pinned 7-day headers */}
                  <div className="shrink-0 grid grid-cols-[56px_repeat(7,minmax(108px,1fr))] border-b border-slate-200 bg-slate-50/80 z-20">
                    <div className="border-r border-slate-200 flex items-end justify-center pb-2 text-[10px] font-mono text-slate-400">
                      AEDT
                    </div>
                    {weekDays.map((dayDate, idx) => {
                      const isToday = isSameDay(dayDate, TODAY_DATE);
                      return (
                        <div
                          key={idx}
                          className={`py-2 px-2 text-center border-r border-slate-200 last:border-r-0 ${
                            isToday ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          <div
                            className={`text-[11px] font-semibold uppercase tracking-wide ${
                              isToday ? 'text-blue-600' : 'text-slate-500'
                            }`}
                          >
                            {DAY_LABELS[idx]}
                          </div>
                          <div className="flex items-center justify-center mt-0.5">
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold tabular-nums ${
                                isToday ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-800'
                              }`}
                            >
                              {dayDate.getDate()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Independently scrollable 24-hour grid */}
                  <div ref={weekScrollRef} className="flex-1 overflow-auto relative min-h-0">
                    <div
                      className="grid grid-cols-[56px_repeat(7,minmax(108px,1fr))] relative"
                      style={{ height: `${24 * WEEK_HOUR_HEIGHT}px` }}
                    >
                      {/* Time axis */}
                      <div className="border-r border-slate-200 bg-slate-50/40 relative select-none">
                        {Array.from({ length: 24 }, (_, h) => (
                          <div
                            key={h}
                            className="absolute left-0 right-0 pr-2 text-right text-[10px] font-mono tabular-nums text-slate-400 -translate-y-1.5"
                            style={{ top: `${h * WEEK_HOUR_HEIGHT}px` }}
                          >
                            {h === 0 ? '' : formatHour(h)}
                          </div>
                        ))}
                      </div>

                      {/* Day columns */}
                      {weekDays.map((dayDate, dayIdx) => {
                        const isToday = isSameDay(dayDate, TODAY_DATE);
                        const daySlots = slots.filter(
                          (s) => s.frameId === selectedFrameId && s.days.includes(dayIdx)
                        );

                        return (
                          <div
                            key={dayIdx}
                            className={`relative border-r border-slate-200 last:border-r-0 ${
                              isToday ? 'bg-blue-50/15' : 'bg-white'
                            }`}
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <div
                                key={h}
                                onClick={() => openCreateModal(selectedFrameId, dayIdx, h)}
                                className="group border-b border-slate-100 hover:bg-blue-50/40 cursor-pointer transition-colors relative"
                                style={{ height: `${WEEK_HOUR_HEIGHT}px` }}
                              >
                                <span className="hidden group-hover:flex items-center justify-center absolute inset-0 text-[10px] font-medium text-blue-600/80">
                                  + {formatHour(h)}
                                </span>
                              </div>
                            ))}

                            {/* Night mode bands */}
                            {nightMode.enabled && (
                              <>
                                <div
                                  className="absolute left-0 right-0 pointer-events-none bg-indigo-950/[0.045] border-b border-dashed border-indigo-300/60 flex items-end p-1"
                                  style={{ top: 0, height: `${(nightEndMin / 60) * WEEK_HOUR_HEIGHT}px` }}
                                >
                                  {dayIdx === 0 && (
                                    <span className="inline-flex items-center gap-1 text-[9px] font-medium text-indigo-600/80 bg-white/85 px-1 rounded">
                                      <Moon className="w-2.5 h-2.5" /> Night
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="absolute left-0 right-0 pointer-events-none bg-indigo-950/[0.045] border-t border-dashed border-indigo-300/60 p-1"
                                  style={{
                                    top: `${(nightStartMin / 60) * WEEK_HOUR_HEIGHT}px`,
                                    height: `${((1440 - nightStartMin) / 60) * WEEK_HOUR_HEIGHT}px`,
                                  }}
                                />
                              </>
                            )}

                            {/* Layout Blocks */}
                            {daySlots.map((slot) => {
                              const layout = LAYOUTS[slot.layoutId] || LAYOUTS.fourth_wing;
                              const startMin = timeToMinutes(slot.start);
                              const endMin = timeToMinutes(slot.end);
                              const topPx = (startMin / 60) * WEEK_HOUR_HEIGHT;
                              const heightPx = Math.max(36, ((endMin - startMin) / 60) * WEEK_HOUR_HEIGHT);
                              const isLiveNow = isToday && startMin <= NOW_MINUTES && NOW_MINUTES < endMin;

                              return (
                                <div
                                  key={slot.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditModal(slot);
                                  }}
                                  style={{ top: `${topPx + 2}px`, height: `${heightPx - 4}px` }}
                                  className={`group absolute left-1 right-1 rounded-lg border border-slate-200 border-l-[3px] ${layout.borderLeft} bg-white shadow-sm hover:shadow-md hover:border-slate-300 transition-all cursor-pointer p-1.5 flex flex-col gap-1 overflow-hidden z-10`}
                                >
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="text-[11px] font-semibold text-slate-900 leading-tight truncate">
                                      {layout.name}
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        title="Delete slot"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setAlertState({
                                            type: 'delete',
                                            payload: {
                                              id: slot.id,
                                              layoutName: layout.name,
                                              start: slot.start,
                                              end: slot.end,
                                              frameName: activeFrame.name,
                                            },
                                          });
                                        }}
                                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-all"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                      {isLiveNow ? (
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-100" />
                                      ) : (
                                        <Repeat className="w-3 h-3 text-slate-400" />
                                      )}
                                    </div>
                                  </div>

                                  <div className="text-[10px] font-mono tabular-nums text-slate-500 leading-none">
                                    {slot.start}–{slot.end}
                                  </div>

                                  {heightPx >= 76 && (
                                    <LayoutThumbnail layoutId={slot.layoutId} className="w-full h-11 mt-0.5" />
                                  )}

                                  {heightPx >= 118 && slot.note && (
                                    <p className="text-[10px] text-slate-500 truncate mt-auto">
                                      {slot.note}
                                    </p>
                                  )}
                                </div>
                              );
                            })}

                            {/* Now Line */}
                            {isToday && (
                              <div
                                className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
                                style={{ top: `${(NOW_MINUTES / 60) * WEEK_HOUR_HEIGHT}px` }}
                              >
                                <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1.5 shadow-sm ring-2 ring-white" />
                                <div className="flex-1 h-[2px] bg-rose-500" />
                                <span className="text-[9px] font-mono tabular-nums font-semibold bg-rose-500 text-white px-1 rounded mr-0.5 shadow-sm">
                                  {NOW_LABEL}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </main>
              </div>
            ) : (
              /* DAY VIEW (CONSOLE GANTT) */
              <main className="flex-1 flex flex-col min-w-0 h-full bg-white overflow-hidden">
                <div className="shrink-0 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5">
                    {[
                      { id: 'all', label: `All ${INITIAL_FRAMES.length}` },
                      { id: 'online', label: `Online ${onlineCount}` },
                      { id: 'offline', label: `Offline ${offlineCount}` },
                    ].map((pill) => (
                      <button
                        key={pill.id}
                        onClick={() => setGanttFilter(pill.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                          ganttFilter === pill.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                    <button
                      onClick={() => setShowNightOverlay((v) => !v)}
                      className={`ml-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        showNightOverlay
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      Night Mode
                    </button>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      LIVE at {NOW_LABEL}
                    </span>
                  </div>
                </div>

                <div ref={ganttScrollRef} className="flex-1 overflow-auto relative min-h-0">
                  <div className="relative" style={{ minWidth: `${220 + GANTT_TOTAL_WIDTH}px` }}>
                    {/* Sticky Hour Header */}
                    <div className="flex sticky top-0 z-30 bg-slate-900 text-slate-200 border-b border-slate-800 h-10">
                      <div className="w-[220px] shrink-0 sticky left-0 z-40 bg-slate-900 border-r border-slate-700 px-3 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                          Frames / Walls
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">AEDT</span>
                      </div>
                      <div className="flex relative" style={{ width: `${GANTT_TOTAL_WIDTH}px` }}>
                        {Array.from({ length: 24 }, (_, h) => (
                          <div
                            key={h}
                            style={{ width: `${GANTT_HOUR_WIDTH}px` }}
                            className="shrink-0 border-r border-slate-800 px-2 flex items-center text-[11px] font-mono tabular-nums text-slate-300"
                          >
                            {formatHour(h)}
                          </div>
                        ))}
                        <div
                          className="absolute bottom-0 translate-y-1/2 -translate-x-1/2 z-50"
                          style={{ left: `${(NOW_MINUTES / 60) * GANTT_HOUR_WIDTH}px` }}
                        >
                          <div className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-slate-900 shadow" />
                        </div>
                      </div>
                    </div>

                    {/* Rows */}
                    <div className="relative">
                      {/* Vertical Now Line */}
                      <div
                        className="absolute top-0 bottom-0 z-20 pointer-events-none"
                        style={{ left: `${220 + (NOW_MINUTES / 60) * GANTT_HOUR_WIDTH}px` }}
                      >
                        <div className="h-full w-[2px] bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.5)]" />
                      </div>

                      {filteredGanttFrames.map((frame) => {
                        const currentDow = currentDate.getDay();
                        const frameSlots = slots.filter(
                          (s) => s.frameId === frame.id && s.days.includes(currentDow)
                        );

                        return (
                          <div
                            key={frame.id}
                            className="flex border-b border-slate-200 hover:bg-slate-50/70 transition-colors min-h-[76px]"
                          >
                            <div className="w-[220px] shrink-0 sticky left-0 z-20 bg-white border-r border-slate-200 p-3 flex items-center justify-between gap-2 group">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      frame.status === 'online' ? 'bg-emerald-500' : 'bg-slate-400'
                                    }`}
                                  />
                                  <span className="text-xs font-semibold text-slate-900 truncate">
                                    {frame.name}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                                  {frame.location} · <span className="font-mono tabular-nums">{frame.resolution}</span>
                                </div>
                              </div>
                              <button
                                onClick={() => handleJumpToFrameWeek(frame.id)}
                                title={`Open ${frame.name} Week view`}
                                className="p-1.5 rounded-md border border-transparent group-hover:border-slate-200 group-hover:bg-slate-50 text-slate-400 hover:text-blue-600 transition-colors shrink-0"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="relative flex" style={{ width: `${GANTT_TOTAL_WIDTH}px` }}>
                              {Array.from({ length: 24 }, (_, h) => (
                                <div
                                  key={h}
                                  onClick={() => openCreateModal(frame.id, currentDow, h)}
                                  style={{ width: `${GANTT_HOUR_WIDTH}px` }}
                                  className="group shrink-0 border-r border-slate-100 hover:bg-blue-50/40 cursor-pointer transition-colors flex items-center justify-center"
                                >
                                  <Plus className="w-3.5 h-3.5 text-blue-500 opacity-0 group-hover:opacity-70" />
                                </div>
                              ))}

                              {showNightOverlay && nightMode.enabled && (
                                <>
                                  <div
                                    className="absolute top-0 bottom-0 left-0 bg-indigo-950/[0.04] pointer-events-none border-r border-dashed border-indigo-300/70"
                                    style={{ width: `${(nightEndMin / 60) * GANTT_HOUR_WIDTH}px` }}
                                  />
                                  <div
                                    className="absolute top-0 bottom-0 right-0 bg-indigo-950/[0.04] pointer-events-none border-l border-dashed border-indigo-300/70"
                                    style={{ left: `${(nightStartMin / 60) * GANTT_HOUR_WIDTH}px` }}
                                  />
                                </>
                              )}

                              {frameSlots.map((slot) => {
                                const layout = LAYOUTS[slot.layoutId] || LAYOUTS.fourth_wing;
                                const startMin = timeToMinutes(slot.start);
                                const endMin = timeToMinutes(slot.end);
                                const leftPx = (startMin / 60) * GANTT_HOUR_WIDTH;
                                const widthPx = Math.max(84, ((endMin - startMin) / 60) * GANTT_HOUR_WIDTH);
                                const isToday = isSameDay(currentDate, TODAY_DATE);
                                const isLive = isToday && startMin <= NOW_MINUTES && NOW_MINUTES < endMin;

                                return (
                                  <div
                                    key={slot.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditModal(slot);
                                    }}
                                    style={{ left: `${leftPx + 2}px`, width: `${widthPx - 4}px` }}
                                    className={`absolute top-2 bottom-2 rounded-lg border border-slate-200 border-l-[3px] ${layout.borderLeft} bg-white shadow-sm hover:shadow-md hover:border-slate-300 transition-all cursor-pointer px-2.5 py-2 flex items-center gap-2.5 overflow-hidden z-10`}
                                  >
                                    <LayoutThumbnail layoutId={slot.layoutId} className="w-14 h-9 hidden sm:block" />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[10px] font-mono tabular-nums text-slate-500">
                                          {slot.start}–{slot.end}
                                        </span>
                                        <span
                                          className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-semibold uppercase tracking-wide border ${
                                            isLive
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-slate-100 text-slate-600 border-slate-200'
                                          }`}
                                        >
                                          {isLive ? 'LIVE' : 'SCHEDULED'}
                                        </span>
                                      </div>
                                      <div className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                                        {layout.name}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </main>
            )}
          </div>
        </div>
      )}

      {/* SLOT CREATE / EDIT SLIDE-OVER */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editingSlot ? 'Edit schedule slot' : 'Add schedule slot'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure layout playback window and recurrence rules.
                </p>
              </div>
              <button
                onClick={requestCloseEditor}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSlotForm} className="flex-1 overflow-y-auto p-5 space-y-5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Frame
                </label>
                <select
                  value={formState.frameId}
                  onChange={(e) => updateFormField({ frameId: e.target.value })}
                  className="w-full h-9 px-3 rounded-md border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  {INITIAL_FRAMES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} — {f.location} ({f.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Layout
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {Object.values(LAYOUTS).map((layout) => {
                    const active = formState.layoutId === layout.id;
                    return (
                      <button
                        type="button"
                        key={layout.id}
                        onClick={() => updateFormField({ layoutId: layout.id })}
                        className={`flex items-center gap-3 p-2.5 rounded-lg border text-left transition-all ${
                          active
                            ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600/20'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <LayoutThumbnail layoutId={layout.id} className="w-14 h-9" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-900">{layout.name}</div>
                          <div className="text-[11px] text-slate-500">{layout.category}</div>
                        </div>
                        {active && (
                          <div className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Days of week
                </label>
                <div className="grid grid-cols-7 gap-1.5">
                  {DAY_SHORT.map((letter, idx) => {
                    const selected = formState.days.includes(idx);
                    return (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => toggleFormDay(idx)}
                        className={`h-9 rounded-md text-xs font-semibold transition-colors border ${
                          selected
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Repeats: <span className="font-medium text-slate-700">{formatDaySummary(formState.days)}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Start time
                  </label>
                  <input
                    type="time"
                    required
                    value={formState.start}
                    onChange={(e) => updateFormField({ start: e.target.value })}
                    className="w-full h-9 px-3 rounded-md border border-slate-200 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    End time
                  </label>
                  <input
                    type="time"
                    required
                    value={formState.end}
                    onChange={(e) => updateFormField({ end: e.target.value })}
                    className="w-full h-9 px-3 rounded-md border border-slate-200 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Schedule note
                </label>
                <input
                  type="text"
                  placeholder="e.g., Primary daytime showcase"
                  value={formState.note}
                  onChange={(e) => updateFormField({ note: e.target.value })}
                  className="w-full h-9 px-3 rounded-md border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </form>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
              {editingSlot ? (
                <button
                  type="button"
                  onClick={() =>
                    setAlertState({
                      type: 'delete',
                      payload: {
                        id: editingSlot.id,
                        layoutName: LAYOUTS[editingSlot.layoutId]?.name || 'Layout',
                        start: editingSlot.start,
                        end: editingSlot.end,
                        frameName:
                          INITIAL_FRAMES.find((f) => f.id === editingSlot.frameId)?.name ||
                          editingSlot.frameId,
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 text-xs font-medium transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={requestCloseEditor}
                  className="px-3.5 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitSlotForm}
                  className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-sm transition-colors"
                >
                  {editingSlot ? 'Save changes' : 'Create slot'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. SHADCN ALERT DIALOGS */}
      <AlertDialog
        open={alertState?.type === 'delete'}
        variant="destructive"
        icon={<Trash2 className="w-4 h-4" />}
        title="Delete schedule slot?"
        description={
          alertState?.payload ? (
            <>
              This will remove <strong className="text-slate-900">{alertState.payload.layoutName}</strong>{' '}
              (<span className="font-mono tabular-nums">{alertState.payload.start}–{alertState.payload.end}</span>) from{' '}
              <strong className="text-slate-900">{alertState.payload.frameName}</strong>. Outside scheduled slots, the frame falls back to its default layout.
            </>
          ) : null
        }
        confirmLabel="Delete slot"
        onCancel={() => setAlertState(null)}
        onConfirm={handleConfirmAlert}
      />

      <AlertDialog
        open={alertState?.type === 'save-slot'}
        variant="primary"
        icon={<CheckCircle2 className="w-4 h-4" />}
        title={alertState?.payload?.isEdit ? 'Save slot updates?' : 'Add new schedule slot?'}
        description={
          alertState?.payload ? (
            <>
              <strong className="text-slate-900">{alertState.payload.layoutName}</strong> will run on{' '}
              <strong className="text-slate-900">{alertState.payload.frameName}</strong> from{' '}
              <span className="font-mono tabular-nums">{alertState.payload.timeWindow}</span>. Frames pick up saved edits within 30 seconds.
            </>
          ) : null
        }
        confirmLabel={alertState?.payload?.isEdit ? 'Save updates' : 'Confirm & add'}
        onCancel={() => setAlertState(null)}
        onConfirm={handleConfirmAlert}
      />

      <AlertDialog
        open={alertState?.type === 'save-schedule'}
        variant="primary"
        icon={<Check className="w-4 h-4" />}
        title="Publish schedule changes?"
        description="All pending edits across your enrolled frames will be saved. Frames pick up saved edits within 30 seconds."
        confirmLabel="Save schedule"
        onCancel={() => setAlertState(null)}
        onConfirm={handleConfirmAlert}
      />

      <AlertDialog
        open={alertState?.type === 'discard-drawer' || alertState?.type === 'discard-editor'}
        variant="warning"
        icon={<AlertTriangle className="w-4 h-4" />}
        title="Discard unsaved changes?"
        description="You have unsaved schedule modifications. If you leave now, those changes will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        onCancel={() => setAlertState(null)}
        onConfirm={handleConfirmAlert}
      />

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[110] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-lg bg-white border-slate-200 text-xs font-medium text-slate-800">
          {toast.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}