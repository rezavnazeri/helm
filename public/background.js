const TASK_STORAGE_KEY = 'taskSpace';
const FIRED_STORAGE_KEY = 'helmTaskReminderFired';
const ALARM_PREFIX = 'helm-task-reminder:';
const NOTIFICATION_PREFIX = 'helm-task-notification:';
const MIN_ALARM_DELAY = 30_000;
const MAX_ALARM_HORIZON = 29 * 24 * 60 * 60 * 1000;

const readTaskState = async () => {
  const stored = await chrome.storage.local.get([TASK_STORAGE_KEY, FIRED_STORAGE_KEY]);
  const cells = Array.isArray(stored[TASK_STORAGE_KEY]?.cells)
    ? stored[TASK_STORAGE_KEY].cells
    : [];
  const tasks = cells.flatMap((list) => {
    if (!list || typeof list !== 'object' || !Array.isArray(list.tasks)) return [];
    return list.tasks
      .filter((task) => task && typeof task === 'object')
      .map((task) => ({ ...task, listName: list.name || 'Tasks' }));
  });

  return {
    tasks,
    fired: stored[FIRED_STORAGE_KEY] && typeof stored[FIRED_STORAGE_KEY] === 'object'
      ? stored[FIRED_STORAGE_KEY]
      : {},
  };
};

const hasNotificationPermission = async () => {
  if (chrome.notifications?.create) return true;
  try {
    return await chrome.permissions.contains({ permissions: ['notifications'] });
  } catch (error) {
    console.error('[Helm reminders] Could not check notification permission:', error);
    return false;
  }
};

const createTaskAlarm = async (taskId, reminderAt) => {
  const alarmName = `${ALARM_PREFIX}${taskId}`;
  const now = Date.now();
  const when = reminderAt > now + MAX_ALARM_HORIZON
    ? now + MAX_ALARM_HORIZON
    : Math.max(reminderAt, now + MIN_ALARM_DELAY);
  await chrome.alarms.create(alarmName, { when });
};

const syncTaskAlarms = async () => {
  const { tasks, fired } = await readTaskState();
  const allowed = await hasNotificationPermission();
  const taskById = new Map(tasks.filter((task) => typeof task.id === 'string').map((task) => [task.id, task]));
  const nextFired = { ...fired };

  for (const [taskId, firedAt] of Object.entries(nextFired)) {
    const task = taskById.get(taskId);
    if (!task || task.reminderAt !== firedAt) delete nextFired[taskId];
  }
  if (JSON.stringify(nextFired) !== JSON.stringify(fired)) {
    await chrome.storage.local.set({ [FIRED_STORAGE_KEY]: nextFired });
  }

  const wanted = new Map();
  if (allowed) {
    for (const task of tasks) {
      if (typeof task.id !== 'string' || task.completed || !Number.isFinite(task.reminderAt)) continue;
      if (nextFired[task.id] === task.reminderAt) continue;
      wanted.set(task.id, task.reminderAt);
    }
  }

  const alarms = await chrome.alarms.getAll();
  const existing = new Map(alarms.map((alarm) => [alarm.name, alarm]));

  for (const alarm of alarms) {
    if (!alarm.name.startsWith(ALARM_PREFIX)) continue;
    const taskId = alarm.name.slice(ALARM_PREFIX.length);
    const reminderAt = wanted.get(taskId);
    if (reminderAt === undefined) {
      await chrome.alarms.clear(alarm.name);
      existing.delete(alarm.name);
      continue;
    }

    const scheduledTime = alarm.scheduledTime || 0;
    const now = Date.now();
    const longRange = reminderAt > now + MAX_ALARM_HORIZON;
    const dueSoon = reminderAt <= now + MIN_ALARM_DELAY;
    const stillValid = longRange
      ? scheduledTime > now && scheduledTime <= now + MAX_ALARM_HORIZON + MIN_ALARM_DELAY
      : dueSoon
        ? scheduledTime >= now - MIN_ALARM_DELAY && scheduledTime <= now + MIN_ALARM_DELAY * 2
        : Math.abs(scheduledTime - reminderAt) <= 1000;
    if (!stillValid) {
      await chrome.alarms.clear(alarm.name);
      existing.delete(alarm.name);
    }
  }

  for (const [taskId, reminderAt] of wanted) {
    const alarmName = `${ALARM_PREFIX}${taskId}`;
    if (!existing.has(alarmName)) await createTaskAlarm(taskId, reminderAt);
  }
};

const showTaskNotification = async (task) => {
  attachNotificationClickListener();
  if (!chrome.notifications?.create) {
    throw new Error('chrome.notifications is not available');
  }
  const notificationId = `${NOTIFICATION_PREFIX}${task.id}`;
  const options = {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title: task.title || 'Task reminder',
    message: task.description || task.listName || 'A task is due.',
    priority: 1,
  };

  await new Promise((resolve, reject) => {
    chrome.notifications.create(notificationId, options, (createdId) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(createdId);
    });
  });
};

const clearTaskReminder = async (taskId, reminderAt) => {
  const stored = await chrome.storage.local.get([TASK_STORAGE_KEY, FIRED_STORAGE_KEY]);
  const state = stored[TASK_STORAGE_KEY];
  if (!state || !Array.isArray(state.cells)) return;

  let changed = false;
  const cells = state.cells.map((list) => {
    if (!list || !Array.isArray(list.tasks)) return list;
    let listChanged = false;
    const tasks = list.tasks.map((task) => {
      if (!task || task.id !== taskId || task.reminderAt !== reminderAt) return task;
      changed = true;
      listChanged = true;
      return { ...task, reminderAt: null };
    });
    return listChanged ? { ...list, tasks } : list;
  });

  const fired = {
    ...(stored[FIRED_STORAGE_KEY] && typeof stored[FIRED_STORAGE_KEY] === 'object'
      ? stored[FIRED_STORAGE_KEY]
      : {}),
  };
  if (fired[taskId] === reminderAt) delete fired[taskId];

  const update = { [FIRED_STORAGE_KEY]: fired };
  if (changed) update[TASK_STORAGE_KEY] = { ...state, cells };
  await chrome.storage.local.set(update);
  if (changed) await chrome.alarms.clear(`${ALARM_PREFIX}${taskId}`);
};

const handleTaskAlarm = async (alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;
  const taskId = alarm.name.slice(ALARM_PREFIX.length);
  const { tasks, fired } = await readTaskState();
  const task = tasks.find((item) => item.id === taskId);

  if (!task || task.completed || !Number.isFinite(task.reminderAt)) {
    await chrome.alarms.clear(alarm.name);
    return;
  }

  if (task.reminderAt > Date.now() + 1000) {
    await createTaskAlarm(taskId, task.reminderAt);
    return;
  }

  if (fired[taskId] === task.reminderAt) return;
  if (!(await hasNotificationPermission())) return;

  try {
    await showTaskNotification(task);
    await clearTaskReminder(taskId, task.reminderAt);
  } catch (error) {
    console.error('[Helm reminders] Notification could not be displayed:', error);
    await createTaskAlarm(taskId, Date.now() + MIN_ALARM_DELAY);
  }
};

chrome.alarms.onAlarm.addListener((alarm) => {
  void handleTaskAlarm(alarm).catch((error) => {
    console.error('[Helm reminders] Alarm handler failed:', error);
  });
});

let notificationClickListenerAttached = false;
const attachNotificationClickListener = () => {
  if (notificationClickListenerAttached || !chrome.notifications?.onClicked) return;
  notificationClickListenerAttached = true;
  chrome.notifications.onClicked.addListener((notificationId) => {
    if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return;
    void chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    void chrome.notifications.clear(notificationId);
  });
};
attachNotificationClickListener();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (changes[TASK_STORAGE_KEY] || changes[FIRED_STORAGE_KEY])) {
    void syncTaskAlarms().catch((error) => console.error('[Helm reminders] Sync failed:', error));
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'HELM_SYNC_TASK_REMINDERS') return false;
  syncTaskAlarms().then(
    () => sendResponse({ ok: true }),
    (error) => {
      console.error('[Helm reminders] Requested sync failed:', error);
      sendResponse({ ok: false });
    },
  );
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  void syncTaskAlarms().catch((error) => console.error('[Helm reminders] Install sync failed:', error));
});
chrome.runtime.onStartup.addListener(() => {
  void syncTaskAlarms().catch((error) => console.error('[Helm reminders] Startup sync failed:', error));
});
chrome.permissions.onAdded.addListener(() => {
  attachNotificationClickListener();
  void syncTaskAlarms().catch((error) => console.error('[Helm reminders] Permission sync failed:', error));
});
chrome.permissions.onRemoved.addListener(() => {
  void syncTaskAlarms().catch((error) => console.error('[Helm reminders] Permission sync failed:', error));
});
