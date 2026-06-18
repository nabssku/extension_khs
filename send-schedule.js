const path = require('path');
const { execSync } = require('child_process');

// Import the existing UMMApi from api.js
const { UMMApi } = require(path.join(__dirname, 'api.js'));

// Helper to format schedule entries
function formatSchedule(data) {
  if (!Array.isArray(data) || data.length === 0) return 'Tidak ada jadwal hari ini.';
  return data.map(item => {
    const day = item.hari || item.day || '';
    const time = item.jam || item.time || '';
    const course = item.matkul || item.course || '';
    const room = item.ruangan || item.room || '';
    return `• ${day} ${time} – ${course} (${room})`;
  }).join('\n');
}

async function main() {
  try {
    // Prompt user for NIM & password via environment variables (set by OpenClaw before exec)
    const nim = process.env.NIM;
    const password = process.env.PWD;
    if (!nim || !password) {
      console.error('NIM atau password tidak diberikan lewat env var NIM/PWD');
      process.exit(1);
    }

    // Login (stores token internally)
    await UMMApi.login(nim, password);

    // Get list of semesters, pick the first active one
    const semesters = await UMMApi.getSemesters(nim);
    if (!semesters || semesters.length === 0) {
      console.error('Tidak ada semester ditemukan');
      process.exit(1);
    }
    const semesterId = semesters[0].id || semesters[0].semester_id || semesters[0].semesterId;

    // Get schedule for today (filter by current date)
    const allSchedules = await UMMApi.getSchedules(nim, semesterId);
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const todaySchedules = allSchedules.filter(item => {
      // API may return "tanggal" or "date"
      const dateStr = item.tanggal || item.date || '';
      return dateStr.startsWith(today);
    });

    const message = `📚 *Jadwal kuliah hari ini* (${today}):\n` + formatSchedule(todaySchedules);

    // Kirim via OpenClaw CLI (chat with self)
    // openclaw send expects plain text; we escape quotes
    execSync(`openclaw send "${message.replace(/"/g, '\\"')}"`, { stdio: 'ignore' });
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
}

main();
