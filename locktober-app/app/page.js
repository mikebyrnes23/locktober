'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import styles from './page.module.css';

const BRIGHT = {
  '#3a5fb5': '#5b82e0',
  '#2f6f4f': '#4fae82',
  '#b5482f': '#e0714f',
  '#a3762a': '#d9a441',
  '#6b4fa0': '#9a7de0',
  '#0e8a8a': '#2fc0c0',
  '#c2487a': '#e86ba0',
};
const tone = (c) => BRIGHT[c] || c;
const GYM_COLOR = '#5b82e0';
const TASK_COLORS = ['#4fae82', '#e0714f', '#d9a441', '#9a7de0', '#2fc0c0', '#e86ba0'];
const GYM_TYPES = ['Push', 'Pull', 'Legs', 'Arms', 'Upper', 'Lower'];
const HISTORY_DAYS = 120;
const MAX_MONTHS_BACK = 12;
const WEEKS_BACK = 16;
const TYPE_ABBR = { Push: 'PSH', Pull: 'PLL', Legs: 'LEG', Arms: 'ARM', Upper: 'UPR', Lower: 'LWR' };
const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['grey', 'Grey']];
const ACCENTS = ['#5b82e0', '#4fae82', '#e0714f', '#d9a441', '#9a7de0', '#2fc0c0', '#e86ba0'];
const THEME_BG = { dark: '#0e1014', light: '#f6f7f9', grey: '#2a2d33' };
const TIERS = ['Bronze', 'Silver', 'Gold', 'Hall of Fame'];
const TIER_COLORS = ['#cd7f32', '#aeb4bf', '#e0b43a', '#9a7de0'];
const BADGE_DEFS = [
  { id: 'rat', name: 'Gym Rat', desc: 'Total gym sessions', unit: 'sessions', steps: [10, 50, 100, 200], how: 'Log gym sessions. Every session counts.' },
  { id: 'locked', name: 'Locked In', desc: 'Consecutive weeks hitting your gym goal', unit: 'weeks', steps: [2, 4, 8, 16], how: 'Hit your weekly gym goal (Sunday to Saturday) in a row. Missing a week resets the run.' },
  { id: 'over', name: 'Overachiever', desc: 'Weeks you beat your gym goal', unit: 'weeks', steps: [1, 5, 10, 25], how: 'Log more sessions than your weekly gym goal in a single week.' },
  { id: 'split', name: 'Full Split', desc: 'Weeks with Push, Pull and Legs logged', unit: 'weeks', steps: [1, 5, 10, 25], how: 'Log a Push, a Pull and a Legs session in the same week.' },
  { id: 'buddy', name: 'Gym Buddy', desc: 'Sessions trained with a friend', unit: 'sessions', steps: [10, 25, 50, 100], how: 'Log a session with a friend selected under "Went with".' },
  { id: 'legs', name: 'Leg Day', desc: 'Legs or Lower sessions', unit: 'sessions', steps: [5, 25, 50, 100], how: 'Log a Legs or Lower session.' },
];

function computeBadges(gym, target) {
  const weeks = {};
  gym.forEach((x) => {
    const d = new Date(x.date + 'T00:00:00');
    d.setDate(d.getDate() - d.getDay());
    const k = dateStr(d);
    (weeks[k] = weeks[k] || []).push(x);
  });
  const thisWeek = dateStr(weekStartOf(0));
  const keys = Object.keys(weeks).sort();
  let locked = 0;
  if (keys.length) {
    let run = 0;
    const cur = new Date(keys[0] + 'T00:00:00');
    const end = new Date(thisWeek + 'T00:00:00');
    while (cur <= end) {
      const k = dateStr(cur);
      const n = (weeks[k] || []).length;
      if (n >= target) {
        run++;
        locked = Math.max(locked, run);
      } else if (k !== thisWeek) run = 0;
      cur.setDate(cur.getDate() + 7);
    }
  }
  const values = {
    rat: gym.length,
    locked,
    over: keys.filter((k) => weeks[k].length > target).length,
    split: keys.filter((k) => {
      const t = new Set(weeks[k].flatMap((x) => x.types || []));
      return t.has('Push') && t.has('Pull') && t.has('Legs');
    }).length,
    buddy: gym.filter((x) => (x.with_ids || []).length > 0).length,
    legs: gym.filter((x) => (x.types || []).some((t) => t === 'Legs' || t === 'Lower')).length,
  };
  return BADGE_DEFS.map((b) => {
    const value = values[b.id];
    const tier = b.steps.filter((t) => value >= t).length;
    return { ...b, value, tier, next: tier < 4 ? b.steps[tier] : null };
  });
}

const TAB_LABELS = { daily: 'Daily', weekly: 'Weekly', gym: 'Gym', calendar: 'Calendar' };
const DEFAULT_ORDER = ['daily', 'weekly', 'gym', 'calendar'];
function monthStats(y, m, cutoff, gym, checkins, goals, target) {
  const dim = new Date(y, m + 1, 0).getDate();
  const last = Math.min(cutoff, dim);
  const ds = (d) => dateStr(new Date(y, m, d));
  const start = ds(1);
  const end = ds(last);
  const inR = (d) => d >= start && d <= end;
  const sats = [];
  for (let d = 1; d <= last; d++) if (new Date(y, m, d).getDay() === 6) sats.push(d);
  const weekDays = (sat) => Array.from({ length: 7 }, (_, i) => ds(sat - i));
  const g = gym.filter((x) => inR(x.date));
  const gymDates = new Set(gym.map((x) => x.date));
  const types = {};
  let untyped = 0;
  const buddies = {};
  g.forEach((x) => {
    if (!(x.types || []).length) untyped++;
    (x.types || []).forEach((t) => (types[t] = (types[t] || 0) + 1));
    (x.with_ids || []).forEach((id) => (buddies[id] = (buddies[id] || 0) + 1));
  });
  const tasks = goals.map((goal) => {
    const all = new Set(checkins.filter((c) => c.goal_id === goal.id).map((c) => c.date));
    if (goal.kind === 'weekly') {
      const hit = sats.filter((sat) => weekDays(sat).filter((d) => all.has(d)).length >= goal.target_days).length;
      return { id: goal.id, kind: 'weekly', weeksHit: hit, weeksTotal: sats.length };
    }
    let done = 0;
    let best = 0;
    let run = 0;
    for (let d = 1; d <= last; d++) {
      if (all.has(ds(d))) {
        done++;
        run++;
        best = Math.max(best, run);
      } else run = 0;
    }
    return { id: goal.id, kind: 'daily', done, days: last, best };
  });
  return {
    days: last,
    sessions: g.length,
    weeksHit: sats.filter((sat) => weekDays(sat).filter((d) => gymDates.has(d)).length >= target).length,
    weeksTotal: sats.length,
    types,
    untyped,
    buddies,
    tasks,
  };
}

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function dateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
const todayStr = () => dateStr(new Date());
// Sunday that starts the week containing d, shifted back by `back` weeks
function weekStartOf(back = 0) {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay() - back * 7);
  return d;
}
function weekDates(back = 0) {
  const s = weekStartOf(back);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(s);
    d.setDate(s.getDate() + i);
    return dateStr(d);
  });
}

async function fetchTable(table, userId, startStr, endStr) {
  let all = [];
  let from = 0;
  const size = 1000;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .gte('date', startStr)
      .lte('date', endStr)
      .order('date')
      .range(from, from + size - 1);
    if (error || !data) break;
    all = all.concat(data);
    if (data.length < size) break;
    from += size;
  }
  return all;
}

const GLYPHS = {
  rat: <path d="M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12" />,
  locked: (
    <g>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" />
    </g>
  ),
  over: <path d="M12 3l2.8 6 6.2.7-4.7 4.3 1.4 6.5L12 17.2 6.3 20.5l1.4-6.5L3 9.7 9.2 9z" />,
  split: <path d="M5 19v-6M10 19V8M15 19v-9M20 19V5" />,
  buddy: (
    <g>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c0-3.5 2.5-6 6-6s6 2.5 6 6M16 14c3 0 5 2 5 5" />
    </g>
  ),
  legs: <path d="M6 11l6-6 6 6M6 19l6-6 6 6" />,
};

function BadgeIcon({ id, tier, size = 96 }) {
  const locked = tier === 0;
  const col = locked ? '#1b1e24' : TIER_COLORS[tier - 1];
  return (
    <svg width={size} height={size * 1.1} viewBox="0 0 100 110" aria-hidden="true">
      <path
        d="M50 4L92 18V54C92 80 72 98 50 108C28 98 8 80 8 54V18Z"
        fill={col}
        stroke={locked ? '#2f343d' : 'rgba(255,255,255,0.45)'}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M50 4L92 18V54C92 80 72 98 50 108C28 98 8 80 8 54V18Z"
        transform="translate(50 56) scale(0.76) translate(-50 -56)"
        fill={locked ? '#0a0b0e' : 'rgba(0,0,0,0.28)'}
      />
      <svg x="30" y="32" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={locked ? '#2f343d' : '#fff'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {GLYPHS[id]}
      </svg>
    </svg>
  );
}

function Chevron({ dir }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" aria-hidden="true">
      <path d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
    </svg>
  );
}
function Check({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="square" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7" />
    </svg>
  );
}

export default function Home() {
  const [tab, setTab] = useState('daily');
  const [users, setUsers] = useState([]);
  const [goals, setGoals] = useState([]);
  const [archived, setArchived] = useState([]);
  const [checkins, setCheckins] = useState([]);
  const [gym, setGym] = useState([]);
  const [loading, setLoading] = useState(true);
  const [meName, setMeName] = useState(null);
  const [calOffset, setCalOffset] = useState(0);
  const [dayOffset, setDayOffset] = useState(0);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [calView, setCalView] = useState('tasks');
  const [toast, setToast] = useState(null);
  const [selBadge, setSelBadge] = useState(null);
  const [friendPicker, setFriendPicker] = useState(false);
  const [withOpen, setWithOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState(2);

  const me = users.find((u) => u.name === meName);
  const settings = me?.settings || {};
  const theme = THEME_BG[settings.theme] ? settings.theme : 'dark';
  const accentPref = settings.accent || null;
  const tabOrder =
    Array.isArray(settings.tab_order) && settings.tab_order.length === 4 && DEFAULT_ORDER.every((k) => settings.tab_order.includes(k))
      ? settings.tab_order
      : DEFAULT_ORDER;

  // settings belong to the user and live in the database
  async function saveSettings(patch) {
    if (!me) return;
    const merged = { ...(me.settings || {}), ...patch };
    Object.keys(merged).forEach((k) => merged[k] === null && delete merged[k]);
    setUsers((p) => p.map((u) => (u.id === me.id ? { ...u, settings: merged } : u)));
    await supabase.from('users').update({ settings: merged }).eq('id', me.id);
  }

  async function loadAll(who, resetTab = false) {
    setLoading(true);
    const { data: u } = await supabase.from('users').select('*');
    const list = (u || []).map((x) => ({ ...x, color: tone(x.color) }));
    setUsers(list);
    const myUser = list.find((x) => x.name === who);
    if (myUser) {
      if (resetTab) {
        const o = myUser.settings?.tab_order;
        setTab(Array.isArray(o) && o.length === 4 && DEFAULT_ORDER.every((k) => o.includes(k)) ? o[0] : 'daily');
      }
      const { data: g } = await supabase
        .from('goals')
        .select('*')
        .eq('user_id', myUser.id)
        .eq('archived', false)
        .order('sort_order')
        .order('created_at');
      setGoals(g || []);
      const { data: ar } = await supabase
        .from('goals')
        .select('*')
        .eq('user_id', myUser.id)
        .eq('archived', true)
        .order('created_at');
      setArchived(ar || []);
      const start = dateStr(daysAgo(HISTORY_DAYS));
      const [c, gs] = await Promise.all([
        fetchTable('checkins', myUser.id, start, todayStr()),
        fetchTable('gym_sessions', myUser.id, '2000-01-01', todayStr()),
      ]);
      setCheckins(c);
      setGym(gs);
    }
    setLoading(false);
  }

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_BG[theme]);
  }, [theme]);

  const accent = accentPref || me?.color || '#5b82e0';
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accent);
  }, [accent]);

  const badges = computeBadges(gym, me?.gym_target || 4);
  const badgeKey = badges.map((b) => b.tier).join(',');
  useEffect(() => {
    if (loading || !me) return;
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem('wa_badges_' + me.id) || 'null');
    } catch (e) {}
    const now = Object.fromEntries(badges.map((b) => [b.id, b.tier]));
    if (stored) {
      const up = badges.find((b) => b.tier > (stored[b.id] || 0));
      if (up) {
        setToast(`${up.name}: ${TIERS[up.tier - 1]} unlocked`);
        setTimeout(() => setToast(null), 4500);
      }
    }
    try {
      localStorage.setItem('wa_badges_' + me.id, JSON.stringify(now));
    } catch (e) {}
  }, [badgeKey, loading, me?.id]);

  function moveTab(key, dir) {
    const i = tabOrder.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= tabOrder.length) return;
    const next = [...tabOrder];
    [next[i], next[j]] = [next[j], next[i]];
    saveSettings({ tab_order: next });
  }
  const chooseTheme = (t) => saveSettings({ theme: t });
  const chooseAccent = (c) => saveSettings({ accent: c });

  useEffect(() => {
    let saved = null;
    try {
      saved = localStorage.getItem('locktober_me');
    } catch (e) {}
    setMeName(saved);
    loadAll(saved, true);
    const onVis = () => {
      if (document.visibilityState === 'visible' && saved) loadAll(saved);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  function pickUser(name) {
    try {
      localStorage.setItem('locktober_me', name);
    } catch (e) {}
    setMeName(name);
    setCalOffset(0);
    setDayOffset(0);
    setEditing(false);
    setAdding(false);
    loadAll(name, true);
  }
  function switchUser() {
    try {
      localStorage.removeItem('locktober_me');
    } catch (e) {}
    setMeName(null);
  }

  const daily = goals.filter((g) => g.kind === 'daily');
  const weekly = goals.filter((g) => g.kind === 'weekly');
  const doneSet = (goalId) => new Set(checkins.filter((c) => c.goal_id === goalId).map((c) => c.date));
  const gymSet = new Set(gym.map((s) => s.date));

  function dailyStreak(goalId) {
    const days = doneSet(goalId);
    const d = new Date();
    if (!days.has(dateStr(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days.has(dateStr(d)) && n < HISTORY_DAYS) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }
  // consecutive Sun–Sat weeks meeting target; current week counts only once met
  function weekStreak(days, target) {
    let n = 0;
    for (let b = 0; b < WEEKS_BACK; b++) {
      const hits = weekDates(b).filter((x) => days.has(x)).length;
      if (hits >= target) n++;
      else if (b > 0) break;
    }
    return n;
  }

  async function toggleCheckin(goalId, date) {
    if (!me) return;
    const existing = checkins.find((c) => c.goal_id === goalId && c.date === date);
    if (existing) {
      setCheckins((p) => p.filter((c) => c !== existing));
      if (existing.id) await supabase.from('checkins').delete().eq('id', existing.id);
      else await supabase.from('checkins').delete().match({ user_id: me.id, goal_id: goalId, date });
    } else {
      const temp = { user_id: me.id, goal_id: goalId, date, done: true };
      setCheckins((p) => [...p, temp]);
      const { data } = await supabase.from('checkins').insert(temp).select();
      if (data) setCheckins((p) => p.map((c) => (c === temp ? data[0] : c)));
    }
  }

  // mirror a "went with" tag onto the friend's own gym log
  const sameSet = (a = [], b = []) => a.length === b.length && a.every((x) => b.includes(x));
  async function linkFriend(date, uid, myTypes) {
    const { data: ex } = await supabase.from('gym_sessions').select('*').eq('user_id', uid).eq('date', date).maybeSingle();
    if (ex) {
      const patch = {};
      if (!(ex.with_ids || []).includes(me.id)) patch.with_ids = [...(ex.with_ids || []), me.id];
      if ((ex.types || []).length === 0 && myTypes.length) patch.types = myTypes;
      if (Object.keys(patch).length) await supabase.from('gym_sessions').update(patch).eq('id', ex.id);
    } else {
      await supabase.from('gym_sessions').insert({ user_id: uid, date, types: myTypes, with_ids: [me.id], auto_from: me.id });
    }
  }
  async function unlinkFriend(date, uid, myTypes) {
    const { data: ex } = await supabase.from('gym_sessions').select('*').eq('user_id', uid).eq('date', date).maybeSingle();
    if (!ex) return;
    if (ex.auto_from === me.id && sameSet(ex.types, myTypes)) {
      await supabase.from('gym_sessions').delete().eq('id', ex.id);
    } else {
      await supabase.from('gym_sessions').update({ with_ids: (ex.with_ids || []).filter((i) => i !== me.id) }).eq('id', ex.id);
    }
  }

  async function toggleGym(date) {
    const existing = gym.find((s) => s.date === date);
    if (existing) {
      setGym((p) => p.filter((s) => s !== existing));
      await supabase.from('gym_sessions').delete().match({ user_id: me.id, date });
      for (const uid of existing.with_ids || []) await unlinkFriend(date, uid, existing.types || []);
    } else {
      const temp = { user_id: me.id, date, types: [], with_ids: [] };
      setGym((p) => [...p, temp]);
      const { data } = await supabase.from('gym_sessions').insert(temp).select();
      if (data) setGym((p) => p.map((s) => (s === temp ? data[0] : s)));
    }
  }
  async function toggleGymType(date, type) {
    const s = gym.find((x) => x.date === date);
    if (!s) return;
    const types = s.types.includes(type) && s.types.length === 1 ? [] : [type];
    setGym((p) => p.map((x) => (x.date === date ? { ...x, types } : x)));
    await supabase.from('gym_sessions').update({ types }).match({ user_id: me.id, date });
    // keep friends' auto-logged copies in step, unless they changed theirs
    for (const uid of s.with_ids || []) {
      const { data: ex } = await supabase.from('gym_sessions').select('*').eq('user_id', uid).eq('date', date).maybeSingle();
      if (ex && ex.auto_from === me.id && sameSet(ex.types, s.types)) {
        await supabase.from('gym_sessions').update({ types }).eq('id', ex.id);
      }
    }
  }
  async function toggleGymWith(date, uid) {
    const s = gym.find((x) => x.date === date);
    if (!s) return;
    const cur = s.with_ids || [];
    const with_ids = cur.includes(uid) ? cur.filter((i) => i !== uid) : [...cur, uid];
    setGym((p) => p.map((x) => (x.date === date ? { ...x, with_ids } : x)));
    await supabase.from('gym_sessions').update({ with_ids }).match({ user_id: me.id, date });
    if (cur.includes(uid)) await unlinkFriend(date, uid, s.types || []);
    else await linkFriend(date, uid, s.types || []);
  }
  async function setGymTarget(n) {
    if (n < 1 || n > 7) return;
    setUsers((p) => p.map((u) => (u.id === me.id ? { ...u, gym_target: n } : u)));
    await supabase.from('users').update({ gym_target: n }).eq('id', me.id);
  }

  async function addTask(kind) {
    const name = newName.trim();
    if (!name) return;
    const sort = goals.reduce((m, g) => Math.max(m, g.sort_order ?? 0), 0) + 1;
    const { data } = await supabase
      .from('goals')
      .insert({
        name,
        kind,
        user_id: me.id,
        target_days: kind === 'weekly' ? newTarget : 7,
        sort_order: sort,
        is_group_default: false,
      })
      .select();
    if (data) setGoals((p) => [...p, data[0]]);
    setNewName('');
    setNewTarget(2);
    setAdding(false);
  }
  async function archiveTask(id) {
    const g = goals.find((x) => x.id === id);
    if (!g || !window.confirm(`Remove "${g.name}"? Your history is kept and you can restore it under Archived.`)) return;
    setGoals((p) => p.filter((x) => x.id !== id));
    setArchived((p) => [...p, g]);
    await supabase.from('goals').update({ archived: true }).eq('id', id);
  }
  async function setTaskTarget(id, n) {
    if (n < 1 || n > 7) return;
    setGoals((p) => p.map((g) => (g.id === id ? { ...g, target_days: n } : g)));
    await supabase.from('goals').update({ target_days: n }).eq('id', id);
  }
  async function restoreTask(id) {
    const g = archived.find((x) => x.id === id);
    if (!g) return;
    setArchived((p) => p.filter((x) => x.id !== id));
    setGoals((p) => [...p, g]);
    await supabase.from('goals').update({ archived: false }).eq('id', id);
  }

  async function goMonth(delta) {
    const next = calOffset + delta;
    if (next > 0 || next < -MAX_MONTHS_BACK) return;
    setCalOffset(next);
    const base = new Date();
    const first = new Date(base.getFullYear(), base.getMonth() + next - 1, 1);
    const last = new Date(base.getFullYear(), base.getMonth() + next + 1, 0);
    if (dateStr(first) < dateStr(daysAgo(HISTORY_DAYS))) {
      const [c, gs] = await Promise.all([
        fetchTable('checkins', me.id, dateStr(first), dateStr(last)),
        fetchTable('gym_sessions', me.id, dateStr(first), dateStr(last)),
      ]);
      setCheckins((p) => [...p, ...c.filter((f) => !p.some((x) => x.id === f.id))]);
      setGym((p) => [...p, ...gs.filter((f) => !p.some((x) => x.id === f.id))]);
    }
  }

  if (loading && !me) {
    return (
      <main className={styles.wrap}>
        <div className={styles.header}><div className={styles.wordmark}>WinterArc</div></div>
        <div className={styles.subline} style={{ marginTop: 24 }}>Loading…</div>
      </main>
    );
  }

  if (!me) {
    return (
      <main className={styles.wrap}>
        <div className={styles.header}><div className={styles.wordmark}>WinterArc</div></div>
        <div className={styles.pageTitle}>Who are you?</div>
        {users.map((u) => (
          <button key={u.id} className={styles.pickBtn} onClick={() => pickUser(u.name)}>
            <span className={styles.pickChip} style={{ background: u.color }} />
            {u.name}
          </button>
        ))}
      </main>
    );
  }

  const editDate = dateStr(daysAgo(dayOffset));
  const today = todayStr();
  const gymTarget = me.gym_target || 4;
  const gymWeek = weekDates(0);
  const gymHits = gymWeek.filter((d) => gymSet.has(d)).length;
  const gymPct = Math.min(100, Math.round((gymHits / gymTarget) * 100));
  const gymStreak = weekStreak(gymSet, gymTarget);
  const todaysGym = gym.find((s) => s.date === editDate);
  const recentGym = [...gym].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);

  const now = new Date();
  const viewDate = new Date(now.getFullYear(), now.getMonth() + calOffset, 1);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startDow = viewDate.getDay();
  const monthLabel = viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const taskColor = (g) => TASK_COLORS[goals.findIndex((x) => x.id === g.id) % TASK_COLORS.length];

  const recapUI = (() => {
    if (calView !== 'recap') return null;
    const cutoff = calOffset === 0 ? now.getDate() : 99;
    const cur = monthStats(year, month, cutoff, gym, checkins, goals, gymTarget);
    const prev = monthStats(year, month - 1, cutoff, gym, checkins, goals, gymTarget);
    const prevName = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' });
    const vs = calOffset === 0 ? `vs ${prevName} 1–${cur.days}` : `vs ${prevName}`;
    const delta = (a, b) => {
      const d = a - b;
      if (d === 0) return <span className={styles.deltaFlat}>no change</span>;
      return (
        <span style={{ color: d > 0 ? '#4fae82' : '#e0714f' }} className={styles.delta}>
          {d > 0 ? '▲' : '▼'} {Math.abs(d)} {vs}
        </span>
      );
    };
    const typeRows = GYM_TYPES.filter((t) => cur.types[t]).map((t) => [t, cur.types[t]]);
    const topBuddy = Object.entries(cur.buddies).sort((a, b) => b[1] - a[1])[0];
    const buddyName = topBuddy && users.find((u) => u.id === topBuddy[0])?.name;
    const sd = cur.sessions - prev.sessions;
    const headline =
      cur.sessions === 0
        ? 'No gym sessions logged yet this month.'
        : `${cur.sessions} gym session${cur.sessions === 1 ? '' : 's'}${prev.sessions || sd ? (sd === 0 ? ', same as ' + prevName : sd > 0 ? `, up ${sd} from ${prevName}` : `, down ${-sd} from ${prevName}`) : ''}.`;
    return (
      <div>
        {calOffset === 0 && <div className={styles.note} style={{ marginTop: 0 }}>Month in progress: first {cur.days} days, compared with the same days of {prevName}</div>}
        <div className={styles.friendCard}>
          <div className={styles.goalName} style={{ fontSize: 20 }}>{headline}</div>
        </div>
        <div className={styles.friendCard}>
          <div className={styles.taskTop}><span className={styles.goalName}>Gym</span></div>
          <div className={styles.recapRow}><span>Sessions</span><span><b>{cur.sessions}</b> {delta(cur.sessions, prev.sessions)}</span></div>
          <div className={styles.recapRow}><span>Weeks on goal ({gymTarget}x)</span><span><b>{cur.weeksHit}/{cur.weeksTotal}</b> {delta(cur.weeksHit, prev.weeksHit)}</span></div>
          {typeRows.length > 0 && (
            <div className={styles.recapRow}>
              <span>Types</span>
              <span className={styles.subScore}>{typeRows.map(([t, n]) => `${t} ${n}`).join(' · ')}{cur.untyped ? ` · untyped ${cur.untyped}` : ''}</span>
            </div>
          )}
          {!typeRows.length && cur.untyped > 0 && <div className={styles.recapRow}><span>Types</span><span className={styles.subScore}>none logged</span></div>}
          {buddyName && <div className={styles.recapRow}><span>Most trained with</span><span><b>{buddyName}</b> <span className={styles.subScore}>({topBuddy[1]})</span></span></div>}
        </div>
        {goals.some((g) => g.kind === 'daily') && (
          <div className={styles.friendCard}>
            <div className={styles.taskTop}><span className={styles.goalName}>Daily tasks</span></div>
            {goals.filter((g) => g.kind === 'daily').map((g) => {
              const c = cur.tasks.find((t) => t.id === g.id);
              const p = prev.tasks.find((t) => t.id === g.id);
              return (
                <div key={g.id} className={styles.recapBlock}>
                  <div className={styles.recapRow}><span>{g.name}</span><span><b>{c.done}/{c.days}</b> days · {Math.round((c.done / Math.max(1, c.days)) * 100)}%</span></div>
                  <div className={styles.recapSub}>{delta(c.done, p.done)} · best streak {c.best}</div>
                </div>
              );
            })}
          </div>
        )}
        {goals.some((g) => g.kind === 'weekly') && (
          <div className={styles.friendCard}>
            <div className={styles.taskTop}><span className={styles.goalName}>Weekly tasks</span></div>
            {goals.filter((g) => g.kind === 'weekly').map((g) => {
              const c = cur.tasks.find((t) => t.id === g.id);
              const p = prev.tasks.find((t) => t.id === g.id);
              return (
                <div key={g.id} className={styles.recapBlock}>
                  <div className={styles.recapRow}><span>{g.name} ({g.target_days}x)</span><span><b>{c.weeksHit}/{c.weeksTotal}</b> weeks</span></div>
                  <div className={styles.recapSub}>{delta(c.weeksHit, p.weeksHit)}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  })();

  const tabs = tabOrder.map((k) => [k, TAB_LABELS[k]]);

  const dayPicker = (
    <div className={styles.dayPick}>
      {[['Yesterday', 1], ['Today', 0]].map(([label, offset]) => (
        <button
          key={offset}
          className={`${styles.dayBtn} ${dayOffset === offset ? styles.dayBtnActive : ''}`}
          onClick={() => setDayOffset(offset)}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const dateLine = daysAgo(dayOffset).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  const addRow = (kind) => (
    <div className={styles.addRow}>
      <input
        className={styles.textInput}
        value={newName}
        placeholder={kind === 'weekly' ? 'New weekly task' : 'New daily task'}
        onChange={(e) => setNewName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && addTask(kind)}
        maxLength={60}
      />
      {kind === 'weekly' && (
        <div className={styles.stepper}>
          <button className={styles.stepBtn} onClick={() => setNewTarget(Math.max(1, newTarget - 1))}>−</button>
          <span className={styles.stepperVal}>{newTarget}x</span>
          <button className={styles.stepBtn} onClick={() => setNewTarget(Math.min(7, newTarget + 1))}>+</button>
        </div>
      )}
      <button className={styles.smallBtn} onClick={() => addTask(kind)}>Add</button>
    </div>
  );

  const editToggle = (kind) => {
    const arch = archived.filter((g) => g.kind === kind);
    return (
      <div>
        <div className={styles.actionRow}>
          <button className={styles.actionBtn} onClick={() => setAdding(!adding)}>
            {adding ? 'Cancel' : 'Add task'}
          </button>
          {(kind === 'daily' ? daily : weekly).length > 0 && (
            <button className={styles.actionBtn} onClick={() => setEditing(!editing)}>
              {editing ? 'Done' : 'Edit tasks'}
            </button>
          )}
        </div>
        {editing && arch.length > 0 && (
          <div>
            <div className={styles.note}>Archived</div>
            {arch.map((g) => (
              <div key={g.id} className={styles.recentRow}>
                <span>{g.name}</span>
                <button className={styles.linkBtn} style={{ marginTop: 0 }} onClick={() => restoreTask(g.id)}>Restore</button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <main className={styles.wrap}>
      <div className={styles.header}>
        <div className={styles.wordmark}>WinterArc</div>
        <div className={styles.headerRight}>
          <button
            className={`${styles.gearBtn} ${tab === 'badges' ? styles.gearOn : ''}`}
            onClick={() => setTab('badges')}
            aria-label="Badges"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" />
              <path d="M9 12l2.2 2.2L15.5 10" strokeLinecap="square" />
            </svg>
          </button>
          <button
            className={`${styles.gearBtn} ${tab === 'settings' ? styles.gearOn : ''}`}
            onClick={() => setTab('settings')}
            aria-label="Settings"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
              <rect x="14" y="4" width="4" height="6" />
              <rect x="6" y="14" width="4" height="6" />
            </svg>
          </button>
          <button
          className={styles.avatar}
          style={{ background: accent }}
          onClick={switchUser}
          aria-label={`Signed in as ${me.name}. Tap to switch user.`}
        >
          {me.name.charAt(0)}
        </button>
        </div>
      </div>

      {tab === 'daily' && (
        <div>
          <div className={styles.pageTitle}>Daily</div>
          <div className={styles.subline} style={{ marginBottom: 14 }}>{dateLine}</div>
          {dayPicker}
          {daily.length === 0 && <div className={styles.note}>No daily tasks yet. Add one below.</div>}
          {daily.map((g) => {
            const done = doneSet(g.id).has(editDate);
            const s = dailyStreak(g.id);
            return (
              <div key={g.id} className={styles.goalRow}>
                <button className={styles.goalBtn} onClick={() => toggleCheckin(g.id, editDate)}>
                  <span className={styles.checkBox} style={done ? { background: accent, borderColor: accent } : undefined}>
                    {done && <Check />}
                  </span>
                  <span className={styles.goalMain}>
                    <span className={styles.goalName}>{g.name}</span>
                    <span className={styles.streak}>{s >= HISTORY_DAYS ? `${HISTORY_DAYS}+` : s} day streak</span>
                  </span>
                </button>
                {editing && (
                  <button className={styles.removeBtn} onClick={() => archiveTask(g.id)} aria-label={`Remove ${g.name}`}>✕</button>
                )}
              </div>
            );
          })}
          {adding && addRow('daily')}
          {editToggle('daily')}
        </div>
      )}

      {tab === 'weekly' && (
        <div>
          <div className={styles.pageTitle}>This week</div>
          <div className={styles.subline}>Resets Sunday</div>
          {weekly.length === 0 && <div className={styles.note}>No weekly tasks yet. Add one below.</div>}
          {weekly.map((g) => {
            const days = doneSet(g.id);
            const hits = gymWeek.filter((d) => days.has(d)).length;
            const pct = Math.min(100, Math.round((hits / g.target_days) * 100));
            const st = weekStreak(days, g.target_days);
            return (
              <div key={g.id} className={styles.friendCard}>
                <div className={styles.taskTop}>
                  <span className={styles.goalName}>{g.name}</span>
                  <span className={styles.subScore}>{hits}/{g.target_days} · {pct}%</span>
                  {editing && (
                    <button className={styles.removeBtn} onClick={() => archiveTask(g.id)} aria-label={`Remove ${g.name}`}>✕</button>
                  )}
                </div>
                <div className={styles.barTrack}><div className={styles.barFill} style={{ width: `${pct}%`, background: accent }} /></div>
                <div className={styles.weekStrip}>
                  {gymWeek.map((d, i) => (
                    <button
                      key={d}
                      disabled={d > today}
                      className={styles.dayCell}
                      onClick={() => toggleCheckin(g.id, d)}
                      style={days.has(d) ? { background: accent, borderColor: accent, color: '#fff' } : undefined}
                    >
                      {DOW[i]}
                    </button>
                  ))}
                  <span className={styles.streakRight}>{st} wk streak</span>
                </div>
                {editing && (
                  <div className={styles.stepperRow} style={{ marginTop: 14 }}>
                    <span>Weekly goal</span>
                    <div className={styles.stepper}>
                      <button className={styles.stepBtn} onClick={() => setTaskTarget(g.id, g.target_days - 1)}>−</button>
                      <span className={styles.stepperVal}>{g.target_days}x</span>
                      <button className={styles.stepBtn} onClick={() => setTaskTarget(g.id, g.target_days + 1)}>+</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {adding && addRow('weekly')}
          {editToggle('weekly')}
        </div>
      )}

      {tab === 'gym' && (
        <div>
          <div className={styles.pageTitle}>Gym</div>
          <div className={styles.subline} style={{ marginBottom: 14 }}>{dateLine}</div>
          {dayPicker}
          <div className={styles.gymBox}>
            <button className={styles.gymMain} onClick={() => toggleGym(editDate)}>
              <span className={styles.checkBox} style={todaysGym ? { background: accent, borderColor: accent } : undefined}>
                {todaysGym && <Check />}
              </span>
              <span className={styles.goalMain}>
                <span className={styles.goalName}>Went to the gym</span>
                {todaysGym && (todaysGym.with_ids || []).length > 0 && (
                  <span className={styles.streak}>
                    with {(todaysGym.with_ids || []).map((id) => users.find((u) => u.id === id)?.name).filter(Boolean).join(', ')}
                  </span>
                )}
              </span>
            </button>
            {todaysGym && users.length > 1 && (
              <button className={styles.peopleBtn} onClick={() => { setWithOpen(true); setFriendPicker(false); }} aria-label="Went with">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.5 2.5-6 6-6s6 2.5 6 6M16 14c3 0 5 2 5 5" />
                </svg>
                {(todaysGym.with_ids || []).length > 0 && <span className={styles.peopleCount}>{(todaysGym.with_ids || []).length}</span>}
              </button>
            )}
          </div>
          {todaysGym && (
            <div className={styles.typeBox}>
              {GYM_TYPES.map((t) => (
                <button
                  key={t}
                  className={`${styles.typeBtn} ${todaysGym.types.includes(t) ? styles.typeBtnOn : ''}`}
                  onClick={() => toggleGymType(editDate, t)}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          {withOpen && todaysGym && users.length > 1 && (() => {
            const others = users.filter((u) => u.id !== me.id);
            const lifted = new Set(gym.flatMap((x) => x.with_ids || []));
            const mine = todaysGym.with_ids || [];
            const quick = others.filter((u) => lifted.has(u.id) || mine.includes(u.id));
            const rest = others.filter((u) => !quick.some((q) => q.id === u.id));
            return (
              <div className={`${styles.sheetBack} ${styles.sheetBottom}`} onClick={() => setWithOpen(false)}>
                <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
                  <div className={styles.pageTitle} style={{ margin: '0 0 4px', fontSize: 24 }}>Went with</div>
                  <div className={styles.subline} style={{ marginBottom: 14 }}>They get this session on their log too</div>
                  <div className={styles.withRow}>
                    {quick.map((u) => (
                      <button
                        key={u.id}
                        className={`${styles.typeBtn} ${mine.includes(u.id) ? styles.typeBtnOn : ''}`}
                        onClick={() => toggleGymWith(editDate, u.id)}
                      >
                        {u.name}
                      </button>
                    ))}
                    {rest.length > 0 && (
                      <button className={styles.typeBtn} onClick={() => setFriendPicker(!friendPicker)} aria-label="Add a friend">
                        {friendPicker ? '✕' : '+'}
                      </button>
                    )}
                  </div>
                  {friendPicker && rest.length > 0 && (
                    <div className={styles.withRow} style={{ marginTop: 8 }}>
                      {rest.map((u) => (
                        <button
                          key={u.id}
                          className={styles.typeBtn}
                          onClick={() => {
                            toggleGymWith(editDate, u.id);
                            setFriendPicker(false);
                          }}
                        >
                          {u.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <button className={styles.actionBtn} style={{ width: '100%', marginTop: 16 }} onClick={() => setWithOpen(false)}>Done</button>
                </div>
              </div>
            );
          })()}
          <div className={styles.friendCard} style={{ marginTop: 18 }}>
            <div className={styles.taskTop}>
              <span className={styles.goalName}>This week</span>
              <span className={styles.subScore}>{gymHits}/{gymTarget} · {gymPct}%</span>
            </div>
            <div className={styles.barTrack}><div className={styles.barFill} style={{ width: `${gymPct}%`, background: accent }} /></div>
            <div className={styles.weekStrip}>
              {gymWeek.map((d, i) => (
                <span
                  key={d}
                  className={styles.dayCell}
                  style={gymSet.has(d) ? { background: accent, borderColor: accent, color: '#fff' } : undefined}
                >
                  {DOW[i]}
                </span>
              ))}
              <span className={styles.streakRight}>{gymStreak} wk streak</span>
            </div>
            <div className={styles.stepperRow} style={{ marginTop: 14 }}>
              <span>Weekly goal</span>
              <div className={styles.stepper}>
                <button className={styles.stepBtn} onClick={() => setGymTarget(gymTarget - 1)}>−</button>
                <span className={styles.stepperVal}>{gymTarget}x</span>
                <button className={styles.stepBtn} onClick={() => setGymTarget(gymTarget + 1)}>+</button>
              </div>
            </div>
          </div>
          <div className={styles.note} style={{ marginTop: 20 }}>Recent sessions</div>
          {recentGym.map((s) => (
            <div key={s.date} className={styles.recentRow}>
              <span>{new Date(s.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              <span className={styles.subScore}>
                {[
                  s.types && s.types.length ? s.types.join(' · ') : '',
                  (s.with_ids || []).length ? 'with ' + (s.with_ids || []).map((id) => users.find((u) => u.id === id)?.name).filter(Boolean).join(', ') : '',
                ].filter(Boolean).join(' · ') || '—'}
              </span>
            </div>
          ))}
        </div>
      )}

      {tab === 'calendar' && (
        <div>
          <div className={styles.calHead}>
            <button className={styles.calNav} onClick={() => goMonth(-1)} disabled={calOffset <= -MAX_MONTHS_BACK} aria-label="Previous month" style={{ color: 'var(--ink)' }}>
              <Chevron dir="left" />
            </button>
            <div className={styles.calMonth}>{monthLabel}</div>
            <button className={styles.calNav} onClick={() => goMonth(1)} disabled={calOffset >= 0} aria-label="Next month" style={{ color: 'var(--ink)' }}>
              <Chevron dir="right" />
            </button>
          </div>
          <div className={styles.viewToggleRow}>
            {[['tasks', 'Tasks'], ['gym', 'Gym'], ['recap', 'Recap']].map(([k, l]) => (
              <button key={k} className={`${styles.viewToggle} ${calView === k ? styles.viewToggleOn : ''}`} onClick={() => setCalView(k)}>
                {l}
              </button>
            ))}
          </div>
          {calView === 'tasks' && (
            <div className={styles.calLegend}>
              <span><i style={{ background: GYM_COLOR }} />Gym</span>
              {goals.map((g) => (
                <span key={g.id}><i style={{ background: taskColor(g) }} />{g.name}</span>
              ))}
            </div>
          )}
          {calView === 'recap' ? recapUI : (
          <div className={styles.calGrid}>
            {DOW.map((d, i) => (
              <div key={i} className={styles.calDow}>{d}</div>
            ))}
            {Array.from({ length: startDow }, (_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const ds = dateStr(new Date(year, month, i + 1));
              const isToday = ds === today;
              return (
                <div
                  key={ds}
                  className={`${styles.calCell} ${isToday ? styles.calToday : ''}`}
                  style={{ overflow: 'hidden', ...(isToday ? { borderColor: accent } : {}) }}
                >
                  <div className={styles.calDate}>{i + 1}</div>
                  {calView === 'gym' ? (
                    <div className={styles.gymLabels}>
                      {gymSet.has(ds) ? (
                        (() => {
                          const t = gym.find((x) => x.date === ds)?.types || [];
                          return t.length ? (
                            t.map((x) => <span key={x} style={{ color: GYM_COLOR }}>{TYPE_ABBR[x] || x}</span>)
                          ) : (
                            <span style={{ color: GYM_COLOR }}>GYM</span>
                          );
                        })()
                      ) : ds <= today ? (
                        <span className={styles.restLabel}>rest</span>
                      ) : null}
                    </div>
                  ) : (
                    <div className={styles.calMarks}>
                      {gymSet.has(ds) && <i style={{ background: GYM_COLOR }} />}
                      {goals.map((g) =>
                        checkins.some((c) => c.goal_id === g.id && c.date === ds) ? (
                          <i key={g.id} style={{ background: taskColor(g) }} />
                        ) : null
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {tab === 'badges' && (
        <div>
          <div className={styles.pageTitle}>Badges</div>
          <div className={styles.subline}>Tap a badge to see how to earn it</div>
          <div className={styles.badgeGrid}>
            {badges.map((b) => (
              <button key={b.id} className={styles.badgeTile} onClick={() => setSelBadge(b.id)}>
                <BadgeIcon id={b.id} tier={b.tier} size={92} />
                <span className={styles.badgeName} style={b.tier === 0 ? { color: 'var(--sub)' } : undefined}>{b.name}</span>
                <span className={styles.subScore} style={b.tier ? { color: TIER_COLORS[b.tier - 1], fontWeight: 700, fontSize: 12 } : { fontSize: 12 }}>
                  {b.tier ? TIERS[b.tier - 1] : 'Locked'}
                </span>
                <span className={styles.subScore} style={{ fontSize: 12 }}>
                  {b.next ? `${b.value}/${b.next}` : `${b.value}`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {selBadge && (() => {
        const b = badges.find((x) => x.id === selBadge);
        if (!b) return null;
        return (
          <div className={styles.sheetBack} onClick={() => setSelBadge(null)}>
            <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
              <div style={{ textAlign: 'center' }}>
                <BadgeIcon id={b.id} tier={b.tier} size={110} />
                <div className={styles.pageTitle} style={{ margin: '6px 0 2px', fontSize: 26 }}>{b.name}</div>
                <div className={styles.subScore}>
                  {b.tier ? TIERS[b.tier - 1] : 'Locked'} · {b.next ? `${b.value}/${b.next} to ${TIERS[b.tier]}` : `${b.value} · maxed out`}
                </div>
              </div>
              <div className={styles.note} style={{ color: 'var(--ink)' }}>{b.how}</div>
              <div style={{ marginTop: 14 }}>
                {TIERS.map((t, i) => (
                  <div key={t} className={styles.recentRow}>
                    <span style={{ color: i < b.tier ? TIER_COLORS[i] : 'var(--sub)', fontWeight: i < b.tier ? 700 : 500 }}>
                      {i < b.tier ? '✓ ' : ''}{t}
                    </span>
                    <span className={styles.subScore}>{b.steps[i]} {b.unit}</span>
                  </div>
                ))}
              </div>
              <button className={styles.actionBtn} style={{ width: '100%', marginTop: 16 }} onClick={() => setSelBadge(null)}>Close</button>
            </div>
          </div>
        );
      })()}

      {tab === 'settings' && (
        <div>
          <div className={styles.pageTitle}>Settings</div>
          <div className={styles.note} style={{ marginTop: 0 }}>Theme</div>
          <div className={styles.dayPick} style={{ marginTop: 8 }}>
            {THEMES.map(([key, label]) => (
              <button
                key={key}
                className={`${styles.dayBtn} ${theme === key ? styles.dayBtnActive : ''}`}
                onClick={() => chooseTheme(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.note} style={{ marginTop: 22 }}>Primary color</div>
          <div className={styles.swatchRow}>
            {ACCENTS.map((c) => (
              <button
                key={c}
                className={styles.swatch}
                style={{ background: c, borderColor: accent === c ? 'var(--ink)' : 'transparent' }}
                onClick={() => chooseAccent(c)}
                aria-label={`Use color ${c}`}
              >
                {accent === c && <Check size={20} />}
              </button>
            ))}
          </div>
          {accentPref && (
            <button className={styles.linkBtn} onClick={() => chooseAccent(null)}>Reset to my default color</button>
          )}
          <div className={styles.note} style={{ marginTop: 22 }}>Page order</div>
          <div style={{ marginTop: 8 }}>
            {tabOrder.map((k, i) => (
              <div key={k} className={styles.orderRow}>
                <span style={{ fontWeight: 600 }}>{TAB_LABELS[k]}</span>
                <div className={styles.stepper}>
                  <button className={styles.stepBtn} disabled={i === 0} onClick={() => moveTab(k, -1)} aria-label={`Move ${TAB_LABELS[k]} up`}>↑</button>
                  <button className={styles.stepBtn} disabled={i === tabOrder.length - 1} onClick={() => moveTab(k, 1)} aria-label={`Move ${TAB_LABELS[k]} down`}>↓</button>
                </div>
              </div>
            ))}
          </div>
          <div className={styles.note} style={{ marginTop: 22 }}>Settings are saved to your profile.</div>
          <div className={styles.actionRow} style={{ marginTop: 22 }}>
            <button className={styles.actionBtn} onClick={switchUser}>Switch user</button>
          </div>
        </div>
      )}

      {toast && <div className={styles.toast}>{toast}</div>}

      <nav className={styles.tabbar}>
        <div className={styles.tabbarInner}>
          {tabs.map(([key, label]) => (
            <button key={key} className={`${styles.tab} ${tab === key ? styles.tabActive : ''}`} onClick={() => { setTab(key); setAdding(false); setEditing(false); setSelBadge(null); setFriendPicker(false); setWithOpen(false); }}>
              {label}
            </button>
          ))}
        </div>
      </nav>
    </main>
  );
}
