// Helper for background API calls with retry
async function callApi(method, ...args) {
  let lastError = null;
  for (let i = 0; i < 3; i++) {
    try {
      return await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type: 'API_CALL', method, args }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (response && response.success) {
            resolve(response.data);
          } else {
            reject(new Error(response ? (response.error || 'Unknown API error') : 'No response from background service'));
          }
        });
      });
    } catch (err) {
      lastError = err;
      if (err.message.includes('message port closed')) {
        await new Promise(r => setTimeout(r, 500)); // Wait before retry
        continue;
      }
      throw err; // For other errors, don't retry
    }
  }
  throw new Error(`Background sync failed after 3 attempts: ${lastError.message}`);
}

document.addEventListener('DOMContentLoaded', () => {
  // Load saved settings
  chrome.storage.sync.get(['nim', 'pic', 'autoAbsensi', 'autoAbsensiTime', 'notifikasi'], (result) => {
    document.getElementById('nim').value = result.nim || '';
    document.getElementById('pic').value = result.pic || '';
    document.getElementById('autoTime').value = result.autoAbsensiTime || '8';
    document.getElementById('autoEnabled').checked = result.autoAbsensi || false;
    document.getElementById('notifEnabled').checked = result.notifikasi !== false;
  });
  
  // Save account
  document.getElementById('saveAccount').addEventListener('click', async () => {
    const nim = document.getElementById('nim').value;
    const pic = document.getElementById('pic').value;
    const status = document.getElementById('saveStatus');

    if (!nim || !pic) {
      status.textContent = '❌ NIM dan PIC harus diisi!';
      status.style.display = 'block';
      status.style.background = '#fee2e2';
      status.style.color = '#b91c1c';
      return;
    }

    status.textContent = '⏳ Memverifikasi akun...';
    status.style.display = 'block';
    status.style.background = '#e3f2fd';
    status.style.color = '#1976d2';

    try {
      await callApi('login', nim, pic);
      await chrome.storage.sync.set({ nim, pic });
      
      status.textContent = '✅ Akun berhasil diverifikasi dan disimpan!';
      status.style.background = '#e8f5e9';
      status.style.color = '#2e7d32';
      setTimeout(() => status.style.display = 'none', 3000);
    } catch (error) {
      status.textContent = `❌ Gagal: ${error.message}`;
      status.style.background = '#fee2e2';
      status.style.color = '#b91c1c';
    }
  });
  
  // Auto absensi settings
  document.getElementById('autoTime').addEventListener('change', (e) => {
    chrome.storage.sync.set({ autoAbsensiTime: e.target.value });
  });
  
  document.getElementById('autoEnabled').addEventListener('change', (e) => {
    chrome.storage.sync.set({ autoAbsensi: e.target.checked });
    if (e.target.checked) {
      // Setup alarm
      const hour = parseInt(document.getElementById('autoTime').value);
      const now = new Date();
      const alarmTime = new Date();
      alarmTime.setHours(hour, 0, 0);
      if (alarmTime <= now) alarmTime.setDate(alarmTime.getDate() + 1);
      
      chrome.alarms.create('autoAbsensi', {
        when: alarmTime.getTime(),
        periodInMinutes: 24 * 60
      });
    } else {
      chrome.alarms.clear('autoAbsensi');
    }
  });
  
  document.getElementById('notifEnabled').addEventListener('change', (e) => {
    chrome.storage.sync.set({ notifikasi: e.target.checked });
  });
});