// State management
let currentData = {
  profile: null,
  biodata: null,
  schedule: [],
  attendance: [],
  khs: null,
  finance: null,
  transcript: null
};

// DOM Elements
const statusBadge = document.getElementById('statusBadge');
const nimDisplay = document.getElementById('nimDisplay');
const namaDisplay = document.getElementById('namaDisplay');
const semesterDisplay = document.getElementById('semesterDisplay');
const profileSection = document.getElementById('profileSection');
const lastUpdateSpan = document.getElementById('lastUpdate');
const loadingOverlay = document.getElementById('loadingOverlay');

function setLoading(isLoading) {
  if (loadingOverlay) {
    loadingOverlay.style.display = isLoading ? 'flex' : 'none';
  }
}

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
            reject(new Error(response ? (response.error || 'Unknown API error') : 'No response from background'));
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

// Load data from storage on popup open
document.addEventListener('DOMContentLoaded', async () => {
  await loadStoredData();
  setupEventListeners();
  await loadSemesterOptions();
  updateUI();
  
  // Initial check if we have profile, if not try to load it
  if (!currentData.profile) {
    const creds = await Storage.getCredentials();
    if (creds.nim && creds.pic) {
      try {
        statusBadge.textContent = '⏳ Menghubungkan...';
        await callApi('login', creds.nim, creds.pic);
        await loadStoredData();
        updateUI();
      } catch (e) {
        statusBadge.textContent = '❌ Login Gagal';
      }
    } else {
      statusBadge.textContent = '🔑 Belum Login';
    }
  }
});

// Setup event listeners
function setupEventListeners() {
  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Sub-tab switching
  document.querySelectorAll('.sub-tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => switchSubTab(e.currentTarget, btn.dataset.subtab));
  });
  
  // Refresh buttons
  document.getElementById('refreshJadwal')?.addEventListener('click', () => refreshJadwal());
  document.getElementById('refreshAttendance')?.addEventListener('click', () => refreshAttendance());
  document.getElementById('refreshKHS')?.addEventListener('click', () => refreshKHS());
  document.getElementById('refreshFinance')?.addEventListener('click', () => refreshFinance());
  document.getElementById('forceUpdate')?.addEventListener('click', () => refreshAllData());
  document.getElementById('openOptions')?.addEventListener('click', () => chrome.runtime.openOptionsPage());
  
  // Dropdowns auto-refresh
  document.getElementById('semesterJadwal')?.addEventListener('change', () => {
    refreshJadwal();
    refreshAttendance();
  });
  document.getElementById('semesterKHS')?.addEventListener('change', () => {
    refreshKHS();
  });
  
  // Settings toggles
  const autoToggle = document.getElementById('autoAbsensiToggle');
  const notifToggle = document.getElementById('notifToggle');
  const timeSelect = document.getElementById('autoAbsensiTime');

  autoToggle?.addEventListener('change', async (e) => {
    await chrome.storage.sync.set({ autoAbsensi: e.target.checked });
  });

  notifToggle?.addEventListener('change', async (e) => {
    await chrome.storage.sync.set({ notifikasi: e.target.checked });
  });

  timeSelect?.addEventListener('change', async (e) => {
    await chrome.storage.sync.set({ autoAbsensiTime: e.target.value });
  });

  chrome.storage.sync.get(['autoAbsensi', 'autoAbsensiTime', 'notifikasi'], (result) => {
    if (autoToggle) autoToggle.checked = result.autoAbsensi || false;
    if (notifToggle) notifToggle.checked = result.notifikasi !== false;
    if (timeSelect) timeSelect.value = result.autoAbsensiTime || '8';
  });
}

// Switch between main tabs
function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.toggle('active', content.id === `${tabId}Tab`);
  });
}

// Switch between sub-tabs
function switchSubTab(btnEl, subTabId) {
  const parentTab = btnEl.closest('.tab-content');
  if (!parentTab) return;

  parentTab.querySelectorAll('.sub-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.subtab === subTabId);
  });
  parentTab.querySelectorAll('.sub-tab-content').forEach(content => {
    content.classList.toggle('active', content.id === `${subTabId}Section`);
  });
  
  if (subTabId === 'transkrip' && !currentData.transcript) {
    refreshTranscript();
  }
}

// Load stored data
async function loadStoredData() {
  const keys = ['profile', 'biodata', 'schedule', 'attendance', 'khs', 'finance', 'transcript', 'lastUpdate'];
  const result = await new Promise(resolve => chrome.storage.local.get(keys, resolve));
  
  currentData = { ...currentData, ...result };
  if (result.lastUpdate) {
    const date = new Date(result.lastUpdate);
    lastUpdateSpan.textContent = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}

async function loadSemesterOptions() {
  const creds = await Storage.getCredentials();
  if (!creds.nim) return;

  try {
    const semesters = await callApi('getSemesters', creds.nim);
    if (!semesters || !semesters.length) return;

    const semesterData = semesters[0];
    if (!semesterData) return;
    
    const options = Object.keys(semesterData).map(key => {
      const sem = semesterData[key][0];
      return `<option value="${key}">${sem.tahun_ajar} ${sem.semester}</option>`;
    }).reverse();

    const selects = ['semesterJadwal', 'semesterKHS'];
    selects.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '<option value="">Pilih Semester</option>' + options.join('');
    });
    
    // Set default to latest
    const latestId = Object.keys(semesterData).pop();
    selects.forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = latestId;
    });
  } catch (e) {
    console.error('Failed to load semesters:', e);
  }
}

// UI Updating Functions
function updateUI() {
  updateProfileUI();
  updateScheduleUI();
  updateAttendanceUI();
  updateKHSUI();
  updateFinanceUI();
  updateTranscriptUI();
}

function updateProfileUI() {
  if (currentData.profile) {
    profileSection.style.display = 'block';
    
    let photoUrl = '';
    let faculty = currentData.profile.fakultas ?? '-';
    let studyProgram = currentData.profile.prodi ?? '-';

    if (currentData.biodata && currentData.biodata[0] && currentData.biodata[0]['']) {
       const userBiodata = currentData.biodata[0][''][0];
       if (userBiodata) {
         photoUrl = userBiodata.foto || photoUrl;
         faculty = userBiodata.fakultas || faculty;
         studyProgram = userBiodata.prodi || studyProgram;
       }
    }
    
    const profileImg = document.getElementById('profileImage');
    if (profileImg) {
      if (photoUrl) {
         profileImg.src = photoUrl;
         profileImg.style.display = 'block';
      } else {
         profileImg.style.display = 'none';
      }
    }

    nimDisplay.textContent = currentData.profile.nim ?? '-';
    namaDisplay.textContent = currentData.profile.nama ?? 'Mahasiswa UMM';
    semesterDisplay.textContent = studyProgram;
    statusBadge.textContent = '✅ Connected';
    statusBadge.classList.add('online');
  } else {
    profileSection.style.display = 'none';
    statusBadge.textContent = '🔴 Offline';
    statusBadge.classList.remove('online');
  }
}

function updateScheduleUI() {
  const todayContainer = document.getElementById('todaySchedule');
  const allContainer = document.getElementById('allSchedule');
  
  if (!currentData.schedule || currentData.schedule.length === 0) {
    todayContainer.innerHTML = '<div class="empty-state">Belum ada data</div>';
    allContainer.innerHTML = '<div class="empty-state">Belum ada data</div>';
    return;
  }
  
  // UMMApi returns schedule in an array containing one object with numbered keys
  const rawScheduleMap = currentData.schedule?.[0] ?? {};
  let rawSchedule = Object.values(rawScheduleMap).map(arr => arr[0]).filter(item => item !== undefined);

  // Sort logically by Hari and Jam
  const daysOrder = { 'Senin': 1, 'Selasa': 2, 'Rabu': 3, 'Kamis': 4, 'Jumat': 5, 'Sabtu': 6, 'Minggu': 7 };
  rawSchedule.sort((a, b) => {
    const dayA = daysOrder[a.hari_kuliah] || 8;
    const dayB = daysOrder[b.hari_kuliah] || 8;
    if (dayA !== dayB) return dayA - dayB;
    return (a.jam_kuliah || '').localeCompare(b.jam_kuliah || '');
  });

  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const todayName = days[new Date().getDay()];
  const todaySchedules = rawSchedule.filter(s => s.hari_kuliah === todayName);

  // Render item inside grouped container (do not append day string inside schedule time)
  const renderItem = (s) => `
    <div class="card schedule-item">
      <div class="schedule-time">⏰ ${s.jam_kuliah ?? '-'}</div>
      <div class="schedule-name">${s.nama_mk ?? 'Matakuliah'}</div>
      <div class="schedule-info">
        <span>🏛️ ${s.nama_ruang ?? '-'}</span>
        <span>👨‍🏫 ${s.nama_dosen ?? '-'}</span>
        <span>🆔 Kelas ${s.kelas ?? '-'}</span>
        <span>📚 ${s.sks ?? '-'} SKS</span>
      </div>
    </div>
  `;

  todayContainer.innerHTML = todaySchedules.length ? 
    todaySchedules.map(renderItem).join('') : 
    '<div class="empty-state">🏖️ Tidak ada jadwal hari ini</div>';
  
  if (rawSchedule.length === 0) {
    allContainer.innerHTML = '<div class="empty-state">Belum ada data semester ini</div>';
  } else {
    // Group schedule by Day
    const groupedSchedule = {};
    rawSchedule.forEach(s => {
      const day = s.hari_kuliah || 'Lainnya';
      if (!groupedSchedule[day]) groupedSchedule[day] = [];
      groupedSchedule[day].push(s);
    });

    let allHtml = '';
    const sortedDays = Object.keys(groupedSchedule).sort((a, b) => {
      const wa = daysOrder[a] || 8;
      const wb = daysOrder[b] || 8;
      return wa - wb;
    });

    sortedDays.forEach(day => {
      allHtml += `
        <div class="schedule-day-group">
          <div style="font-weight: 700; font-size: 14px; margin: 16px 0 8px 4px; color: var(--secondary-blue); border-bottom: 2px solid var(--primary-light); padding-bottom: 4px; display: flex; align-items: center; gap: 6px;">
            📅 ${day}
          </div>
          ${groupedSchedule[day].map(renderItem).join('')}
        </div>
      `;
    });
    
    allContainer.innerHTML = allHtml;
  }
}

function updateAttendanceUI() {
  const container = document.getElementById('attendanceList');
  if (!currentData.attendance || currentData.attendance.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada data presensi. Klik perbarui untuk memuat.</div>';
    return;
  }
  
  container.innerHTML = currentData.attendance.map(item => {
    const rekap = item.rekap ?? { prosentase: 0, hadir: 0, total: 0 };
    const percent = parseFloat(rekap.prosentase ?? 0);
    const statusClass = percent < 75 ? 'status-BL' : 'status-L';
    
    return `
      <div class="card schedule-item">
        <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 8px;">
          <div class="schedule-name" style="font-size: 13px; flex: 1;">${item.nama_mk ?? 'Matakuliah'}</div>
          <span class="finance-status ${statusClass}" style="margin-left: 8px; font-size: 11px;">${percent}%</span>
        </div>
        <div class="schedule-info">
          <span>📅 Hadir: ${rekap.hadir ?? 0}/${rekap.total ?? 0}</span>
          <span>🆔 Kelas: ${item.kelas ?? '-'}</span>
        </div>
        <div style="width: 100%; height: 6px; background: #f1f5f9; border-radius: 3px; margin-top: 10px; overflow: hidden;">
          <div style="width: ${percent}%; height: 100%; background: ${percent < 75 ? '#ef4444' : '#22c55e'}; transition: width 0.5s;"></div>
        </div>
      </div>
    `;
  }).join('');
}

function updateKHSUI() {
  if (!currentData.khs?.[0]) return;
  
  const semesterId = document.getElementById('semesterKHS').value;
  const ipData = currentData.khs[0][semesterId]?.[0];

  document.getElementById('ipkValue').textContent = ipData?.ipk ?? '-';
  document.getElementById('ipsValue').textContent = ipData?.ip ?? '-';
  document.getElementById('sksValue').textContent = ipData?.sks_total ?? '-';
}

function updateFinanceUI() {
  const container = document.getElementById('financeList');
  const totalSemEl = document.getElementById('totalSemFinance');

  if (!currentData.finance || currentData.finance.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada data keuangan</div>';
    return;
  }

  const data = currentData.finance[0];
  if (!data?.pembayaran?.[0]) {
    container.innerHTML = '<div class="empty-state">Struktur data keuangan tidak valid.</div>';
    return;
  }

  totalSemEl.textContent = data.total_semester ?? '-';

  const semesters = data.pembayaran[0];
  container.innerHTML = Object.keys(semesters).map(semKey => {
    const sem = semesters[semKey]?.[0];
    if (!sem) return '';
    const items = sem.itempembayaran?.[0] ?? {};
    
    return `
      <div class="finance-semester-card">
        <div class="finance-sem-title">${sem.nama_pembayaran ?? semKey}</div>
        ${Object.keys(items).map(itemKey => {
          const item = items[itemKey];
          if (!item) return '';
          const statusClass = `status-${item[3] ?? 'BL'}`;
          return `
            <div class="item-pembayaran">
              <div class="item-nama">${item[0] ?? '-'}</div>
              <div style="text-align: right">
                <div class="item-biaya">Rp ${parseInt(item[1] ?? 0).toLocaleString()}</div>
                <span class="finance-status ${statusClass}">${item[3] === 'L' ? 'LUNAS' : (item[3] === 'BL' ? 'BELUM LUNAS' : (item[3] ?? '-'))}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }).join('');
}

function updateTranscriptUI() {
  const container = document.getElementById('transkripList');
  if (!currentData.transcript?.data) {
    container.innerHTML = '<div class="empty-state">Belum ada data transkrip.</div>';
    return;
  }

  const data = currentData.transcript.data;
  const summary = currentData.transcript.summary;

  if (summary) {
    document.getElementById('sksLulus').textContent = summary.lulus?.sks ?? '-';
    document.getElementById('sksBelum').textContent = summary.tidak_lulus?.sks ?? '-';
  }

  container.innerHTML = Object.keys(data).map(mkKey => {
    const mk = data[mkKey]?.[0];
    if (!mk) return '';
    return `
      <div class="card schedule-item">
        <div class="schedule-name" style="font-size: 13px;">${mk.nama_mk ?? 'Matakuliah'}</div>
        <div class="schedule-info">
          <span>SKS: ${mk.sks ?? '0'}</span>
          <span>Grade: ${mk.nilai ?? '-'}</span>
          <span style="margin-left: auto; color: var(--primary-blue); font-weight: 700;">${mk.bobot ?? '0'}</span>
        </div>
      </div>
    `;
  }).join('');
}

// Refresh Actions
async function refreshJadwal() {
  const semesterId = document.getElementById('semesterJadwal').value;
  if (!semesterId) return;

  const creds = await Storage.getCredentials();
  setLoading(true);
  statusBadge.textContent = '⏳ Update Jadwal...';
  
  try {
    const data = await callApi('getSchedules', creds.nim, semesterId);
    currentData.schedule = data;
    await chrome.storage.local.set({ schedule: data, lastUpdate: Date.now() });
    updateScheduleUI();
    statusBadge.textContent = '✅ Updated';
  } catch (e) {
    statusBadge.textContent = '❌ Failed';
  } finally {
    setLoading(false);
  }
}

async function refreshKHS() {
  const creds = await Storage.getCredentials();
  setLoading(true);
  statusBadge.textContent = '⏳ Update KHS...';
  
  try {
    const data = await callApi('getGPA', creds.nim);
    currentData.khs = data;
    await chrome.storage.local.set({ khs: data, lastUpdate: Date.now() });
    updateKHSUI();
    statusBadge.textContent = '✅ Updated';
  } catch (e) {
    statusBadge.textContent = '❌ Failed';
  } finally {
    setLoading(false);
  }
}

async function refreshFinance() {
  const creds = await Storage.getCredentials();
  setLoading(true);
  statusBadge.textContent = '⏳ Update Keuangan...';
  
  try {
    const data = await callApi('getFinance', creds.nim);
    currentData.finance = data;
    await chrome.storage.local.set({ finance: data, lastUpdate: Date.now() });
    updateFinanceUI();
    statusBadge.textContent = '✅ Updated';
  } catch (e) {
    statusBadge.textContent = '❌ Failed';
  } finally {
    setLoading(false);
  }
}

async function refreshAttendance() {
  const semesterId = document.getElementById('semesterJadwal').value;
  if (!semesterId) {
    statusBadge.textContent = '⚠️ Pilih Semester';
    return;
  }

  const creds = await Storage.getCredentials();
  setLoading(true);
  statusBadge.textContent = '⏳ Update Presensi...';
  
  try {
    // 1. Get Schedule first to know all classes
    const scheduleData = await callApi('getSchedules', creds.nim, semesterId);
    const rawClassesMap = scheduleData?.[0] ?? {};
    const classes = Object.values(rawClassesMap).map(arr => arr[0]).filter(c => c !== undefined);
    
    if (classes.length === 0) {
      statusBadge.textContent = '⚠️ Jadwal Kosong';
      return;
    }

    // 2. Fetch attendance for each class
    const attendancePromises = classes.map(async (cls) => {
      try {
        const res = await callApi('getAttendance', creds.nim, semesterId, cls.kode);
        if (res?.[0]) {
          const jadwalObj = res[0].jadwal?.[0] ?? {};
          let present = 0;
          let total = 0;
          
          Object.values(jadwalObj).forEach(jArr => {
            const session = jArr[0];
            if (session.jam_mulai && session.jam_mulai.trim() !== '') {
              total++;
              if (session.status === "1") present++;
            }
          });
          
          const percent = total > 0 ? (present / total) * 100 : 0;

          return {
            nama_mk: cls.nama_mk,
            kelas: cls.kelas,
            rekap: { hadir: present, total: total, prosentase: percent.toFixed(1) },
            detail: res[0].jadwal
          };
        }
      } catch (e) {
        console.error(`Failed to fetch attendance for ${cls.nama_mk}`, e);
      }
      return null;
    });

    const results = (await Promise.all(attendancePromises)).filter(r => r !== null);
    
    currentData.attendance = results;
    await chrome.storage.local.set({ attendance: results, lastUpdate: Date.now() });
    updateAttendanceUI();
    statusBadge.textContent = '✅ Updated';
  } catch (e) {
    console.error('Refresh attendance failed:', e);
    statusBadge.textContent = '❌ Failed';
  } finally {
    setLoading(false);
  }
}

async function refreshTranscript() {
  const creds = await Storage.getCredentials();
  setLoading(true);
  statusBadge.textContent = '⏳ Update Transkrip...';
  
  try {
    const data = await callApi('getTranscript', creds.nim);
    currentData.transcript = data;
    await chrome.storage.local.set({ transcript: data, lastUpdate: Date.now() });
    updateTranscriptUI();
    statusBadge.textContent = '✅ Updated';
  } catch (e) {
    statusBadge.textContent = '❌ Failed';
  } finally {
    setLoading(false);
  }
}

async function refreshBiodata() {
  const creds = await Storage.getCredentials();
  try {
    const data = await callApi('getBiodata', creds.nim);
    currentData.biodata = data;
    await chrome.storage.local.set({ biodata: data });
    updateProfileUI();
  } catch (e) {
    console.error('Failed to update biodata', e);
  }
}

async function refreshAllData() {
  setLoading(true);
  try {
    await refreshBiodata();
    await refreshJadwal();
    await refreshAttendance();
    await refreshKHS();
    await refreshFinance();
    await refreshTranscript();
  } finally {
    setLoading(false);
  }
}