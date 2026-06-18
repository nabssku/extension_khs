// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  switch (request.type) {
    case 'getSchedule':
      scrapeSchedule(request.semester).then(data => sendResponse({ success: true, data }));
      break;
    case 'getAttendance':
      scrapeAttendance().then(data => sendResponse({ success: true, data }));
      break;
    case 'getKHS':
      scrapeKHS(request.semester).then(data => sendResponse({ success: true, data }));
      break;
    case 'autoAbsensi':
      performAutoAbsensi().then(result => sendResponse({ success: result }));
      break;
  }
  return true; 
});

// Helper: Fetch and parse a page without navigating the main window
async function fetchAndParse(url) {
  try {
    const response = await fetch(url);
    const text = await response.text();
    const parser = new DOMParser();
    return parser.parseFromString(text, 'text/html');
  } catch (error) {
    console.error('Fetch error:', error);
    return null;
  }
}

// Scrape jadwal kuliah
async function scrapeSchedule(semester) {
  const url = `https://infokhs.umm.ac.id/jadwal-kuliah${semester ? '/' + semester : ''}`;
  let doc = document;
  
  if (!window.location.href.includes('jadwal-kuliah')) {
    doc = await fetchAndParse(url);
    if (!doc) return [];
  }

  const schedules = [];
  const rows = doc.querySelectorAll('table.table-bordered tbody tr');
  
  rows.forEach(row => {
    const cells = row.querySelectorAll('td');
    if (cells.length >= 8) {
      // 1: Mata Kuliah, 5: Ruang, 6: Jam (Hari <br> Waktu), 7: Presensi
      const matakuliah = cells[1]?.childNodes[0]?.textContent.trim() || cells[1]?.textContent.trim();
      const jamCell = cells[6];
      const hari = jamCell?.childNodes[0]?.textContent.trim() || '';
      const waktu = jamCell?.querySelector('b')?.textContent.replace(' WIB', '').trim() || '';
      const [jam_mulai, jam_selesai] = waktu.split(' - ');

      const presensiLink = cells[7]?.querySelector('a')?.getAttribute('href');
      
      schedules.push({
        hari,
        jam_mulai: jam_mulai || '',
        jam_selesai: jam_selesai || '',
        matakuliah,
        ruang: cells[5]?.textContent.trim() || '-',
        dosen: cells[4]?.textContent.trim() || '-',
        presensiUrl: presensiLink ? (presensiLink.startsWith('http') ? presensiLink : `https://infokhs.umm.ac.id${presensiLink}`) : null
      });
    }
  });
  
  return schedules;
}

// Scrape kehadiran per mata kuliah (Deep dive)
async function scrapeAttendance() {
  const schedule = await scrapeSchedule();
  const attendanceData = [];
  
  const promises = schedule.filter(s => s.presensiUrl).map(async (course) => {
    const doc = await fetchAndParse(course.presensiUrl);
    if (!doc) return null;

    const rows = doc.querySelectorAll('table.table-bordered tbody tr');
    let hadir = 0;
    
    rows.forEach(row => {
      const cells = row.querySelectorAll('td');
      if (cells.length >= 6) {
        // Kolom 6 (indeks 5) berisi status 'v' untuk hadir
        const status = cells[5]?.textContent.trim().toLowerCase();
        if (status === 'v' || status === 'hadir') hadir++;
      }
    });

    return {
      matakuliah: course.matakuliah,
      hadir,
      total: rows.length || 1,
      url: course.presensiUrl
    };
  });

  const results = await Promise.all(promises);
  return results.filter(r => r !== null);
}

// Scrape KHS
async function scrapeKHS(semester) {
  const url = `https://infokhs.umm.ac.id/khs${semester ? '/' + semester : ''}`;
  const doc = (window.location.href.includes('/khs')) ? document : await fetchAndParse(url);
  if (!doc) return null;

  const result = {
    ipk: doc.querySelector('.ipk-value, #ipk, .alert-info b')?.textContent.trim() || '-',
    ips: doc.querySelector('.ips-value, #ips')?.textContent.trim() || '-',
    sks: doc.querySelector('.sks-tempuh, #sks')?.textContent.trim() || '-',
    detail: []
  };

  const rows = doc.querySelectorAll('table.table-bordered tbody tr');
  rows.forEach(row => {
    const cells = row.querySelectorAll('td');
    if (cells.length >= 4) {
      result.detail.push({
        matakuliah: cells[1]?.textContent.trim(),
        sks: cells[2]?.textContent.trim(),
        nilai: cells[3]?.textContent.trim(),
        grade: cells[4]?.textContent.trim()
      });
    }
  });

  return result;
}

// Auto absensi function
async function performAutoAbsensi() {
  // Needs to be on the page for interaction
  if (!window.location.href.includes('jadwal-kuliah')) {
    window.location.href = 'https://infokhs.umm.ac.id/jadwal-kuliah';
    return false;
  }

  // Look for presence buttons that are active
  const absensiButtons = Array.from(document.querySelectorAll('a, button'))
    .filter(btn => (btn.innerText.toLowerCase().includes('presensi') || btn.innerText.toLowerCase().includes('absen')) 
                   && !btn.classList.contains('disabled'));

  let count = 0;
  for (const btn of absensiButtons) {
    try {
      btn.click();
      // Most UMM forms have a confirmation or just a direct click
      // We wait a bit for any popup
      await new Promise(r => setTimeout(r, 1000));
      const confirmBtn = document.querySelector('.btn-primary, .btn-success, #confirm-btn');
      if (confirmBtn) confirmBtn.click();
      count++;
    } catch (e) {
      console.error('Absensi failed for one matkul:', e);
    }
  }

  if (count > 0) {
    chrome.runtime.sendMessage({ 
      type: 'absensiResult', 
      success: count,
      total: absensiButtons.length 
    });
  }

  return count > 0;
}