importScripts('storage.js', 'api.js');

// Handle alarms for auto absensi
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'autoAbsensi') {
    executeAutoAbsensi();
  }
});

async function executeAutoAbsensi() {
  const result = await Storage.getSync(['autoAbsensi', 'nim', 'pic']);
  if (!result.autoAbsensi || !result.nim || !result.pic) return;

  try {
    const semesters = await UMMApi.getSemesters(result.nim);
    if (!semesters || !semesters[0]) return;

    // Get current semester (the last one in the object)
    const semesterData = semesters[0];
    const semesterKeys = Object.keys(semesterData);
    if (semesterKeys.length === 0) return;
    
    const currentSemesterId = semesterKeys[semesterKeys.length - 1];
    const schedules = await UMMApi.getSchedules(result.nim, currentSemesterId);

    if (!schedules || !schedules[0]) return;

    const scheduleData = schedules[0];
    const scheduleKeys = Object.keys(scheduleData);
    if (scheduleKeys.length === 0) return;

    const now = new Date();
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const todayName = days[now.getDay()];

    const rawSchedules = scheduleData[scheduleKeys[0]] || [];
    const todaySchedules = rawSchedules.filter(s => s.hari_kuliah === todayName);

    let successCount = 0;
    for (const schedule of todaySchedules) {
      // Logic for checking if current time is within class hours
      // and performing checkIn via UMMApi.checkIn
      // For now, let's just attempt to check in for any today's class
      // In a real scenario, we'd check the presence status first
      const presence = await UMMApi.getAttendance(result.nim, currentSemesterId, schedule.kode);
      
      let activeAttendance = null;
      if (presence?.[0]?.jadwal?.[0]) {
        Object.values(presence[0].jadwal[0]).forEach(jArr => {
          if (jArr[0] && jArr[0].status === "0" && jArr[0].kode) {
            activeAttendance = jArr[0];
          }
        });
      }

      if (activeAttendance) {
        const checkResult = await UMMApi.checkIn(result.nim, currentSemesterId, schedule.kode, activeAttendance.kode);
        if (checkResult.status === 1) successCount++;
      }
    }

    if (successCount > 0) {
      showNotification(
        '🤖 Auto Absensi',
        `Berhasil melakukan absensi otomatis untuk ${successCount} mata kuliah.`
      );
    }
  } catch (error) {
    console.error('Auto absensi failed:', error);
  }
}

// Handle notifications and messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handleAsync = async () => {
    try {
      if (message.type === 'PING') {
        sendResponse({ success: true, data: 'PONG' });
        return;
      }

      if (message.type === 'lowAttendance') {
        showNotification(
          '⚠️ Peringatan Kehadiran',
          `Kehadiran untuk mata kuliah ${message.matkul} hanya ${message.percent}%. Segera tingkatkan kehadiran, Yang Mulia!`
        );
        sendResponse({ success: true });
        return;
      } 
      
      if (message.type === 'absensiResult') {
        showNotification(
          '🤖 Auto Absensi',
          `Berhasil melakukan absensi otomatis untuk ${message.success} dari ${message.total} mata kuliah.`
        );
        sendResponse({ success: true });
        return;
      } 
      
      if (message.type === 'API_CALL') {
        const result = await handleApiCall(message.method, message.args);
        sendResponse(result);
        return;
      }
      
      // Default response for unknown types
      sendResponse({ success: false, error: 'Unknown message type' });
    } catch (error) {
      console.error('onMessage error:', error);
      sendResponse({ success: false, error: error.message || 'Async listener error' });
    }
  };

  handleAsync();
  return true; // Keep channel open
});

async function handleApiCall(method, args = []) {
  try {
    if (typeof UMMApi === 'undefined' || typeof UMMApi[method] !== 'function') {
      throw new Error(`Method ${method} not found in UMMApi. API layer might not be loaded.`);
    }
    const result = await UMMApi[method](...args);
    return { success: true, data: result };
  } catch (error) {
    console.error(`API Call ${method} failed:`, error);
    return { success: false, error: error.message || 'Unknown API error' };
  }
}

function showNotification(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title,
    message: message,
    priority: 2
  });
}

// Initial setup
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    autoAbsensi: false,
    autoAbsensiTime: '8',
    notifikasi: true
  });
});