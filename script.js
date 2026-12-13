/**
 * TT Todo App
 * Handles name onboarding, task CRUD, reminders, and weekly performance.
 */

(() => {
  'use strict';

  // ----------------------------
  // State & storage
  // ----------------------------
  const STORAGE_KEYS = {
    name: 'tt_todo_name',
    tasks: 'tt_todo_tasks'
  };

  let tasks = loadTasks();
  let activePage = 'home';
  let reminderTimerId = null;
  const notifiedReminderIds = new Set(); // prevents duplicate notifications within a session

  // ----------------------------
  // DOM helpers
  // ----------------------------
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const nameModal = $('nameModal');
  const nameForm = $('nameForm');
  const nameInput = $('nameInput');
  const greetingText = $('greetingText');
  const currentDateText = $('currentDateText');
  const avatarBadge = $('avatarBadge');

  // ----------------------------
  // Utilities
  // ----------------------------
  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.tasks);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(t => t && typeof t === 'object' && typeof t.id === 'string');
    } catch (e) {
      console.warn('Failed to load tasks:', e);
      return [];
    }
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
    } catch (e) {
      // Storage may be blocked (e.g. Android WebView without DOM storage).
      // Keep the in-memory list usable for this session.
    }
  }

  function getName() {
    try {
      const stored = (localStorage.getItem(STORAGE_KEYS.name) || '').trim();
      if (stored) return stored;
    } catch (e) {
      // fall through to the in-memory name
    }
    return String(window.__ttTodoName || '').trim();
  }

  function setName(name) {
    const value = String(name || '').trim();
    window.__ttTodoName = value;
    try {
      localStorage.setItem(STORAGE_KEYS.name, value);
    } catch (e) {
      // Storage may be blocked in some environments; keep the app usable.
    }
  }

  function clearAllData() {
    window.__ttTodoName = '';
    try {
      localStorage.removeItem(STORAGE_KEYS.name);
      localStorage.removeItem(STORAGE_KEYS.tasks);
    } catch (e) {
      // ignore blocked storage
    }
    tasks = [];
  }

  function uid() {
    return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getTodayDateString() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseLocalDateTime(dateStr, timeStr) {
    // dateStr: YYYY-MM-DD, timeStr: HH:MM
    if (!dateStr || !timeStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
    const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  function formatDate(dateStr) {
    if (!dateStr) return 'No date';
    const d = new Date(dateStr + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatTime(timeStr) {
    if (!timeStr) return '';
    const [hh, mm] = timeStr.split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return timeStr;
    const d = new Date();
    d.setHours(hh, mm, 0, 0);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function formatDateTime(dateStr, timeStr) {
    const d = formatDate(dateStr);
    const t = formatTime(timeStr);
    return t ? `${d} · ${t}` : d;
  }

  function formatCompletedAt(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function isOverdue(task) {
    if (task.completed) return false;
    const due = parseLocalDateTime(task.dueDate, task.dueTime);
    if (!due) return false;
    return due.getTime() < Date.now();
  }

  function isToday(dateStr) {
    return dateStr === getTodayDateString();
  }

  function getDueBadge(task) {
    if (task.completed) return '<span class="badge badge-done">Completed</span>';
    if (isOverdue(task)) return '<span class="badge badge-overdue">Overdue</span>';
    if (isToday(task.dueDate)) return '<span class="badge badge-today">Due today</span>';

    // due soon (within 24h)
    const due = parseLocalDateTime(task.dueDate, task.dueTime);
    if (due) {
      const diff = due.getTime() - Date.now();
      if (diff > 0 && diff <= 24 * 60 * 60 * 1000) {
        return '<span class="badge badge-soon">Due soon</span>';
      }
    }
    return '';
  }

  function showToast(message, type = 'info') {
    const container = $('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  // ----------------------------
  // Date / week helpers
  // ----------------------------
  function startOfWeek(date) {
    // Monday as start of week
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay(); // 0 Sun ... 6 Sat
    const diff = (day === 0 ? -6 : 1) - day; // move to Monday
    d.setDate(d.getDate() + diff);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function endOfWeek(date) {
    const start = startOfWeek(date);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return end;
  }

  function isDateInWeek(dateStr, weekAnchorDate) {
    if (!dateStr) return false;
    const d = new Date(dateStr + 'T12:00:00'); // midday to avoid DST edge issues
    if (Number.isNaN(d.getTime())) return false;
    const start = startOfWeek(weekAnchorDate);
    const end = endOfWeek(weekAnchorDate);
    return d >= start && d <= end;
  }

  function formatWeekRange(anchorDate) {
    const start = startOfWeek(anchorDate);
    const end = endOfWeek(anchorDate);
    const sameMonth = start.getMonth() === end.getMonth();
    const sameYear = start.getFullYear() === end.getFullYear();

    const startStr = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const endStr = end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

    if (sameMonth && sameYear) {
      return `${start.toLocaleDateString(undefined, { month: 'short' })} ${start.getDate()} - ${end.getDate()}, ${end.getFullYear()}`;
    }
    if (sameYear) {
      return `${startStr} - ${endStr}`;
    }
    return `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} - ${endStr}`;
  }

  function getWeekStats(anchorDate) {
    const weekTasks = tasks.filter(t => isDateInWeek(t.dueDate, anchorDate));
    const total = weekTasks.length;
    const completed = weekTasks.filter(t => t.completed).length;
    const pending = total - completed;
    const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
    return { total, completed, pending, percent };
  }

  function getPerformanceLevel(percent, total) {
    if (total === 0) {
      return { level: 'none', label: 'No data yet', color: 'neutral', description: 'Add tasks with due dates this week to track your performance.' };
    }
    if (percent > 80) {
      return { level: 'green', label: 'Excellent', color: 'green', description: 'Great job! You completed more than 80% of your tasks this week.' };
    }
    if (percent >= 50) {
      return { level: 'yellow', label: 'Good progress', color: 'yellow', description: 'You are on track. You completed 50–80% of your tasks this week.' };
    }
    return { level: 'red', label: 'Needs attention', color: 'red', description: 'You completed less than 50% of your tasks this week. Let’s aim higher next week.' };
  }

  // ----------------------------
  // Navigation
  // ----------------------------
  function showPage(pageName) {
    activePage = pageName;

    $$('.page').forEach(page => {
      page.classList.toggle('active', page.id === `page-${pageName}`);
    });

    $$('.nav-item[data-page]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === pageName);
    });

    // close mobile sidebar
    const sidebar = document.querySelector('.sidebar');
    sidebar.classList.remove('open');

    render();
  }

  function setupNavigation() {
    $$('.nav-item[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        const page = btn.dataset.page;
        if (page) showPage(page);
      });
    });

    $('goToTaskBtn').addEventListener('click', () => showPage('tasks'));

    const mobileMenuBtn = $('mobileMenuBtn');
    mobileMenuBtn.addEventListener('click', () => {
      document.querySelector('.sidebar').classList.toggle('open');
    });

    // Close sidebar when clicking outside on mobile
    document.addEventListener('click', (e) => {
      const sidebar = document.querySelector('.sidebar');
      const menuBtn = $('mobileMenuBtn');
      const isMobile = window.innerWidth <= 900;
      if (!isMobile) return;
      if (!sidebar.classList.contains('open')) return;
      if (sidebar.contains(e.target) || menuBtn.contains(e.target)) return;
      sidebar.classList.remove('open');
    });
  }

  // ----------------------------
  // Name / onboarding
  // ----------------------------
  function updateGreeting() {
    const name = getName();
    if (name) {
      greetingText.textContent = `Hi, ${name}!`;
      avatarBadge.textContent = name.charAt(0).toUpperCase();
    } else {
      greetingText.textContent = 'Hi, there!';
      avatarBadge.textContent = 'T';
    }
  }

  function showNameModalIfNeeded() {
    if (!getName()) {
      if (typeof window.__ttShowNameModal === 'function') {
        window.__ttShowNameModal();
      } else {
        nameModal.classList.add('show');
      }
    } else {
      hideNameModal();
    }
  }

  function hideNameModal() {
    if (typeof window.__ttHideNameModal === 'function') {
      window.__ttHideNameModal();
      return;
    }
    nameModal.classList.remove('show');
    nameModal.style.display = 'none';
  }

  function setupNameForm() {
    // The inline boot script in index.html owns the name form, so it keeps
    // working even if this file fails to load. It calls back into here so the
    // dashboard, greeting and welcome toast all refresh together.
    window.__ttOnNameSet = function (name) {
      setName(name);
      updateGreeting();
      showToast(`Welcome, ${name}!`, 'success');
      showPage('home');
      render();
    };
  }

  // ----------------------------
  // Tasks
  // ----------------------------
  function addTask({ title, dueDate, dueTime, reminderMinutes, notes }) {
    const now = new Date().toISOString();
    const task = {
      id: uid(),
      title: title.trim(),
      dueDate,
      dueTime,
      reminderMinutes: reminderMinutes === 'none' ? null : Number(reminderMinutes),
      notes: (notes || '').trim(),
      completed: false,
      createdAt: now,
      completedAt: null,
      notified: false
    };
    tasks.push(task);
    saveTasks();
    return task;
  }

  function deleteTask(taskId) {
    const idx = tasks.findIndex(t => t.id === taskId);
    if (idx === -1) return;
    tasks.splice(idx, 1);
    saveTasks();
    render();
  }

  function toggleTaskCompletion(taskId, completed) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    task.completed = !!completed;
    task.completedAt = task.completed ? new Date().toISOString() : null;
    // If user reopens a task, allow reminder again only if it's in the future
    if (!task.completed) {
      task.notified = false;
    }
    saveTasks();
    render();
  }

  function getPendingTasks() {
    return tasks.filter(t => !t.completed);
  }

  function getCompletedTasks() {
    return tasks.filter(t => t.completed);
  }

  function sortPendingForHome(list) {
    // Oldest due date first, then earlier time, then earlier created
    return list.slice().sort((a, b) => {
      const da = parseLocalDateTime(a.dueDate, a.dueTime);
      const db = parseLocalDateTime(b.dueDate, b.dueTime);
      const ta = da ? da.getTime() : Number.MAX_SAFE_INTEGER;
      const tb = db ? db.getTime() : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  }

  function sortByLatest(list, dateField) {
    // Latest first. Fallback to createdAt when missing.
    return list.slice().sort((a, b) => {
      const da = a[dateField] || a.createdAt || '';
      const db = b[dateField] || b.createdAt || '';
      if (da === db) return (b.createdAt || '').localeCompare(a.createdAt || '');
      return db.localeCompare(da); // ISO strings sort lexicographically
    });
  }

  function setupTaskForm() {
    const form = $('taskForm');
    const titleInput = $('taskTitle');
    const dateInput = $('taskDate');
    const timeInput = $('taskTime');
    const reminderInput = $('taskReminder');
    const notesInput = $('taskNotes');

    // Default date to today for convenience
    dateInput.value = getTodayDateString();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const title = titleInput.value.trim();
      const dueDate = dateInput.value;
      const dueTime = timeInput.value;
      const reminderMinutes = reminderInput.value;
      const notes = notesInput.value;

      if (!title) {
        titleInput.focus();
        showToast('Please enter a task name.', 'error');
        return;
      }
      if (!dueDate) {
        dateInput.focus();
        showToast('Please select a completion date.', 'error');
        return;
      }
      if (!dueTime) {
        timeInput.focus();
        showToast('Please select a time.', 'error');
        return;
      }

      const task = addTask({ title, dueDate, dueTime, reminderMinutes, notes });

      // If a reminder was set, request permission (user gesture context)
      if (task.reminderMinutes !== null) {
        await ensureNotificationPermission(true);
      }

      form.reset();
      dateInput.value = getTodayDateString();
      showToast('Task added successfully.', 'success');
      render();
      scheduleReminderCheckSoon();
    });
  }

  // ----------------------------
  // Rendering
  // ----------------------------
  function renderStats() {
    const total = tasks.length;
    const pending = getPendingTasks().length;
    const completed = getCompletedTasks().length;

    $('statTotal').textContent = String(total);
    $('statPending').textContent = String(pending);
    $('statCompleted').textContent = String(completed);
  }

  function buildTaskCard(task, options = {}) {
    const { showCompleteToggle = true, showDelete = true, showRestore = false } = options;
    const due = formatDateTime(task.dueDate, task.dueTime);
    const badge = getDueBadge(task);
    const completedMeta = task.completed && task.completedAt
      ? `<span title="Completed at">✅ Completed: ${escapeHtml(formatCompletedAt(task.completedAt))}</span>`
      : '';

    const notesHtml = task.notes
      ? `<div class="task-notes">${escapeHtml(task.notes)}</div>`
      : '';

    const safeTitle = escapeHtml(task.title);
    const checkboxHtml = showCompleteToggle
      ? `<div class="task-check">
           <input type="checkbox" class="task-toggle" data-id="${task.id}" ${task.completed ? 'checked' : ''} aria-label="Mark task as completed">
         </div>`
      : '';

    const restoreBtn = showRestore
      ? `<button class="btn-icon restore" data-action="restore" data-id="${task.id}" title="Mark as pending" aria-label="Mark as pending">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
         </button>`
      : '';

    const deleteBtn = showDelete
      ? `<button class="btn-icon" data-action="delete" data-id="${task.id}" title="Delete task" aria-label="Delete task">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
         </button>`
      : '';

    return `
      <div class="task-card" data-task-id="${task.id}">
        ${checkboxHtml}
        <div class="task-body">
          <div class="task-title ${task.completed ? 'done' : ''}">
            ${safeTitle}
            ${badge}
          </div>
          <div class="task-meta">
            <span title="Due date">📅 ${escapeHtml(due)}</span>
            ${task.reminderMinutes !== null && task.reminderMinutes !== undefined
              ? `<span title="Reminder">🔔 ${escapeHtml(reminderLabel(task.reminderMinutes))}</span>`
              : `<span title="Reminder">🔕 No reminder</span>`}
            ${completedMeta}
          </div>
          ${notesHtml}
        </div>
        <div class="task-actions">
          ${restoreBtn}
          ${deleteBtn}
        </div>
      </div>
    `;
  }

  function reminderLabel(minutes) {
    if (minutes === 0) return 'At time of task';
    if (minutes === 5) return '5 min before';
    if (minutes === 15) return '15 min before';
    if (minutes === 30) return '30 min before';
    if (minutes === 60) return '1 hour before';
    if (minutes === 1440) return '1 day before';
    return `${minutes} min before`;
  }

  function renderEmptyState(container, icon, title, message) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${icon}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
      </div>
    `;
  }

  function renderHome() {
    const container = $('homePendingList');
    const pending = sortPendingForHome(getPendingTasks());

    if (pending.length === 0) {
      renderEmptyState(container, '🌸', 'No pending tasks', 'You are all caught up. Add a new task to get started.');
      return;
    }

    container.innerHTML = pending.map(task => buildTaskCard(task, {
      showCompleteToggle: true,
      showDelete: false,
      showRestore: false
    })).join('');
  }

  function renderPendingPage() {
    const container = $('pendingList');
    // Latest first (by creation time) as requested
    const pending = sortByLatest(getPendingTasks(), 'createdAt');
    $('pendingCountPill').textContent = String(pending.length);

    if (pending.length === 0) {
      renderEmptyState(container, '🎉', 'Nothing pending', 'All your tasks are completed. Enjoy the moment!');
      return;
    }

    container.innerHTML = pending.map(task => buildTaskCard(task, {
      showCompleteToggle: true,
      showDelete: true,
      showRestore: false
    })).join('');
  }

  function renderCompletedPage() {
    const container = $('completedList');
    // Latest first (by completion time) as requested
    const completed = sortByLatest(getCompletedTasks(), 'completedAt');
    $('completedCountPill').textContent = String(completed.length);

    if (completed.length === 0) {
      renderEmptyState(container, '📝', 'No completed tasks yet', 'Tasks you finish will show up here.');
      return;
    }

    container.innerHTML = completed.map(task => buildTaskCard(task, {
      showCompleteToggle: false,
      showDelete: true,
      showRestore: true
    })).join('');
  }

  function renderPerformance() {
    const now = new Date();
    const stats = getWeekStats(now);
    const level = getPerformanceLevel(stats.percent, stats.total);

    $('perfWeekRange').textContent = formatWeekRange(now);
    $('perfDescription').textContent = level.description;
    $('perfTotal').textContent = String(stats.total);
    $('perfCompleted').textContent = String(stats.completed);
    $('perfPending').textContent = String(stats.pending);
    $('perfPercent').textContent = `${stats.percent}%`;
    $('trafficLabel').textContent = level.label;

    // Ring
    const ring = $('perfRing');
    const circumference = 2 * Math.PI * 52; // r=52
    const offset = circumference * (1 - stats.percent / 100);
    ring.style.strokeDasharray = circumference.toFixed(1);
    ring.style.strokeDashoffset = String(offset);
    ring.style.stroke = level.level === 'green' ? '#22c55e'
      : level.level === 'yellow' ? '#eab308'
      : level.level === 'red' ? '#ef4444'
      : '#c084fc';

    // Traffic light
    $('lightRed').classList.toggle('on', level.level === 'red');
    $('lightYellow').classList.toggle('on', level.level === 'yellow');
    $('lightGreen').classList.toggle('on', level.level === 'green');

    renderWeeklyBreakdown();
  }

  function renderWeeklyBreakdown() {
    const container = $('weeklyBreakdown');
    const now = new Date();
    const rows = [];

    // Show current week and previous 3 weeks
    for (let i = 0; i < 4; i++) {
      const anchor = new Date(now);
      anchor.setDate(now.getDate() - (i * 7));
      const stats = getWeekStats(anchor);
      const level = getPerformanceLevel(stats.percent, stats.total);
      const range = formatWeekRange(anchor);
      const isCurrent = i === 0;
      const percent = stats.percent;
      const barClass = level.color === 'neutral' ? 'neutral' : level.color;

      rows.push(`
        <div class="week-row ${isCurrent ? 'current' : ''}">
          <div class="week-range">
            <span>${escapeHtml(range)}</span>
            ${isCurrent ? '<span class="week-tag">This week</span>' : ''}
          </div>
          <div class="week-bar-wrap" aria-hidden="true">
            <div class="week-bar ${barClass}" style="width: ${percent}%"></div>
          </div>
          <div class="week-percent">${percent}%</div>
          <div class="week-count">${stats.completed}/${stats.total} done</div>
        </div>
      `);
    }

    // If no tasks at all, still show the breakdown (helpful context)
    const hasAny = tasks.some(t => t.dueDate);
    if (!hasAny) {
      container.innerHTML = `
        <div class="empty-state" style="padding: 20px 10px 10px;">
          <div class="empty-icon">📊</div>
          <h3>No weekly data yet</h3>
          <p>Your weekly performance will appear here once you add tasks with due dates.</p>
        </div>
        ${rows.join('')}
      `;
      return;
    }

    container.innerHTML = rows.join('');
  }

  function render() {
    updateGreeting();
    renderStats();
    renderHome();
    renderPendingPage();
    renderCompletedPage();
    renderPerformance();
    updateNotificationUI();
  }

  // ----------------------------
  // Event delegation for task actions
  // ----------------------------
  function setupTaskActions() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (!id) return;

      if (action === 'delete') {
        const task = tasks.find(t => t.id === id);
        const title = task ? task.title : 'this task';
        const ok = window.confirm(`Delete "${title}"? This cannot be undone.`);
        if (ok) {
          deleteTask(id);
          showToast('Task deleted.', 'success');
        }
        return;
      }

      if (action === 'restore') {
        toggleTaskCompletion(id, false);
        showToast('Task moved back to pending.', 'info');
        return;
      }
    });

    document.addEventListener('change', (e) => {
      const checkbox = e.target.closest('.task-toggle');
      if (!checkbox) return;
      const id = checkbox.getAttribute('data-id');
      if (!id) return;
      toggleTaskCompletion(id, checkbox.checked);
      showToast(checkbox.checked ? 'Task marked as completed.' : 'Task marked as pending.', 'success');
    });
  }

  // ----------------------------
  // Notifications / reminders
  // ----------------------------
  function notificationsSupported() {
    return 'Notification' in window;
  }

  function getNotificationStatus() {
    if (!notificationsSupported()) return 'unsupported';
    return Notification.permission; // 'default' | 'granted' | 'denied'
  }

  function updateNotificationUI() {
    const statusEl = $('notificationStatus');
    const btn = $('enableNotificationsBtn');
    const status = getNotificationStatus();

    if (status === 'unsupported') {
      statusEl.textContent = 'Notifications are not supported in this browser. Reminders will not pop up.';
      btn.textContent = 'Not supported';
      btn.disabled = true;
      return;
    }

    btn.disabled = false;

    if (status === 'granted') {
      statusEl.textContent = 'Notifications are enabled. You will receive reminders for tasks with a reminder set.';
      btn.textContent = 'Enabled';
      btn.disabled = true;
    } else if (status === 'denied') {
      statusEl.textContent = 'Notifications are blocked. Please allow them in your browser settings to receive reminders.';
      btn.textContent = 'Blocked';
      btn.disabled = true;
    } else {
      statusEl.textContent = 'Enable notifications to receive reminders for your tasks.';
      btn.textContent = 'Enable';
      btn.disabled = false;
    }
  }

  async function ensureNotificationPermission(fromUserGesture = false) {
    if (!notificationsSupported()) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';

    // Only request on a user gesture when possible
    if (!fromUserGesture) return Notification.permission;

    try {
      const result = await Notification.requestPermission();
      updateNotificationUI();
      if (result === 'granted') {
        showToast('Notifications enabled.', 'success');
      } else if (result === 'denied') {
        showToast('Notifications were blocked.', 'error');
      }
      return result;
    } catch (e) {
      console.warn('Notification permission error:', e);
      return Notification.permission;
    }
  }

  function setupNotificationButton() {
    const btn = $('enableNotificationsBtn');
    btn.addEventListener('click', async () => {
      await ensureNotificationPermission(true);
    });
  }

  function sendTaskReminder(task) {
    const title = 'TT Todo Reminder';
    const body = `${task.title}\nDue: ${formatDateTime(task.dueDate, task.dueTime)}`;

    // In-app toast always
    showToast(`Reminder: ${task.title}`, 'info');

    if (!notificationsSupported()) return;
    if (Notification.permission !== 'granted') return;

    try {
      // Use a tag to reduce duplicate system notifications
      const n = new Notification(title, {
        body,
        tag: `tt-task-${task.id}`,
        renotify: false
      });
      // Auto-close after a bit (some browsers ignore this, that's fine)
      setTimeout(() => {
        try { n.close(); } catch (_) { /* noop */ }
      }, 8000);
    } catch (e) {
      // Fallback: toast already shown
      console.warn('Notification failed:', e);
    }
  }

  function checkReminders() {
    const now = Date.now();

    tasks.forEach(task => {
      if (task.completed) return;
      if (task.reminderMinutes === null || task.reminderMinutes === undefined) return;
      if (task.notified) return;
      if (notifiedReminderIds.has(task.id)) return;

      const due = parseLocalDateTime(task.dueDate, task.dueTime);
      if (!due) return;

      const reminderTime = new Date(due.getTime() - task.reminderMinutes * 60 * 1000).getTime();

      // Fire when we reach/passed reminder time, but avoid firing very old reminders (e.g. > 12 hours late)
      const maxLateWindow = 12 * 60 * 60 * 1000;
      if (now >= reminderTime && (now - reminderTime) <= maxLateWindow) {
        sendTaskReminder(task);
        task.notified = true;
        notifiedReminderIds.add(task.id);
        saveTasks();
      }
    });
  }

  function startReminderScheduler() {
    // Run once soon, then every 30 seconds
    checkReminders();
    reminderTimerId = window.setInterval(checkReminders, 30000);
  }

  function scheduleReminderCheckSoon() {
    // Quick check after adding/updating a task
    setTimeout(checkReminders, 500);
  }

  // ----------------------------
  // Sign out
  // ----------------------------
  function setupSignOut() {
    $('signOutBtn').addEventListener('click', () => {
      const ok = window.confirm('Sign out and clear your name and tasks from this device?');
      if (!ok) return;

      clearAllData();
      notifiedReminderIds.clear();

      // Reset UI
      $('taskForm').reset();
      $('taskDate').value = getTodayDateString();
      updateGreeting();
      render();
      showPage('home');
      showNameModalIfNeeded();
      showToast('You have been signed out.', 'info');
    });
  }

  // ----------------------------
  // Misc
  // ----------------------------
  function renderCurrentDate() {
    const now = new Date();
    currentDateText.textContent = now.toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  // ----------------------------
  // Init
  // ----------------------------
  function init() {
    renderCurrentDate();
    setupNavigation();
    setupNameForm();
    setupTaskForm();
    setupTaskActions();
    setupNotificationButton();
    setupSignOut();

    updateGreeting();
    showNameModalIfNeeded();
    render();
    startReminderScheduler();

    // Refresh the "today" label / overdue badges periodically
    setInterval(() => {
      // Only re-render if the app is visible; cheap either way
      render();
    }, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
