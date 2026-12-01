// Uji browser (Chromium + Playwright) terhadap index.html dengan API Apps Script TIRUAN — tanpa data asli.
// Jalankan: npm run test:e2e
//   CHROMIUM_PATH=/path/ke/chromium  bila Chromium tidak terpasang lewat Playwright
//   HTML=src/index.html              untuk menguji sumber (mode pengembangan)
//   ONLY="Riwayat"                   hanya uji yang namanya memuat teks ini;  DBG=1  cetak isi halaman saat gagal
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const NM = path.join(__dirname, '..', 'node_modules');
const HTML = process.env.HTML || path.join(__dirname, '..', 'index.html');   // default: hasil build

const MAP = [
  [/unpkg\.com\/react@/, NM + '/react/umd/react.production.min.js'],
  [/unpkg\.com\/react-dom@/, NM + '/react-dom/umd/react-dom.production.min.js'],
  [/unpkg\.com\/prop-types@/, NM + '/prop-types/prop-types.min.js'],
  [/unpkg\.com\/recharts@/, NM + '/recharts/umd/Recharts.js'],
  [/unpkg\.com\/xlsx@/, NM + '/xlsx/dist/xlsx.full.min.js'],
  [/unpkg\.com\/exceljs@/, NM + '/exceljs/dist/exceljs.min.js'],
  [/unpkg\.com\/@babel\/standalone@/, NM + '/@babel/standalone/babel.min.js'],
  [/unpkg\.com\/jspdf@/, NM + '/jspdf/dist/jspdf.umd.min.js'],
  [/unpkg\.com\/jspdf-autotable@/, NM + '/jspdf-autotable/dist/jspdf.plugin.autotable.min.js'],
  [/unpkg\.com\/pdfjs-dist@[^/]+\/legacy\/build\/pdf\.worker\.min\.js/, NM + '/pdfjs-dist/legacy/build/pdf.worker.min.js'],
  [/unpkg\.com\/pdfjs-dist@[^/]+\/legacy\/build\/pdf\.min\.js/, NM + '/pdfjs-dist/legacy/build/pdf.min.js'],
];
// PDF "Mutasi Transaksi SPPG" sintetis (bukan mutasi asli): 2 transfer keluar (+1 biaya admin), 1 dana masuk
function pdfMutasiSintetis() {
  const { jsPDF } = require('jspdf');
  const d = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  d.setFontSize(7);
  const X = [20, 40, 140, 200, 430, 460, 540, 610, 680, 760];
  const tulis = (y, k) => k.forEach((t, i) => d.text(String(t), X[i], y));
  d.text('MUTASI TRANSAKSI SPPG', 20, 30);
  tulis(60, ['NO', 'TANGGAL', 'NO JURNAL', 'DESKRIPSI', 'TIPE', 'SALDO AWAL', 'DEBET', 'KREDIT', 'SALDO AKHIR', 'CHANNEL']);
  tulis(80, ['1', '01-Nov-2026 09:00:00', '100003', 'SETORAN DANA BGN', 'K', '1.193.500', '0', '1.000.000', '2.193.500', 'TELLER']);
  tulis(100, ['2', '27-Okt-2026 10:11:12', '100002', 'PEMINDAHAN KE', 'D', '1.493.500', '300.000', '0', '1.193.500', 'BNIDIRECT']);
  d.text('9876543210 BUDI SANTOSO', 200, 110);
  tulis(130, ['3', '26-Okt-2026 08:00:01', '100001', 'BY TRX ATM PRIMA', 'D', '1.500.000', '6.500', '0', '1.493.500', 'BNIDIRECT']);
  tulis(150, ['4', '26-Okt-2026 08:00:01', '100001', 'TRANSFER KE | |0001234567890 | TOKO SAYUR', 'D', '2.000.000', '500.000', '0', '1.500.000', 'BNIDIRECT']);
  d.text('Halaman 1 dari 1', 20, 570);
  return Buffer.from(d.output('arraybuffer'));
}

const P1 = { id: 'P1', periode_no: 1, dapur: 'D1', status: 'DITUTUP', tanggal_mulai: '2026-09-01', tanggal_akhir: '2026-09-30', penerima: 100, saldoVA: 10000000, saldoPettyAwal: 0 };
const P2 = { id: 'P2', periode_no: 2, dapur: 'D1', status: 'AKTIF', tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', penerima: 100, saldoVA: 7000000, saldoPettyAwal: 0,
  sisaVA: 7000000, sisaPetty: 0, totalVATopup: 0, totalPettyTopup: 0, pengeluaranVA: 0, pengeluaranPetty: 0 };
const ITEM = { id: 'i1', urut: 1, jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'Beras 50 kg', nominal: 600000, penerima_id: 'pn1', status: 'DIAJUKAN', susulan: false };

const JAM_UJI = '2026-10-30T10:00:00';   // tanggal tetap untuk browser & data tiruan (periode tiruan P2: Oktober 2026)
function makeServer(opts) {
  const log = { urls: [], posts: [], createCount: 0, lazy: [] };
  function handle(action, p, isPost) {
    switch (action) {
      case 'login': return { ok: true, data: { token: 'tok', user: { id: 'u1', nama: 'Siti', username: p.username, role: opts.role, dapur: (opts.role === 'akuntan' || opts.role === 'pic' || opts.role === 'aslap') ? 'D1' : '' } } };
      case 'getDapur': return { ok: true, data: [{ id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, { id: 'D2', nama: 'SPPG Dua', kode: 'S2' }] };
      case 'getPeriodeList': return { ok: true, data: p.scope === 'D2' ? [{ id: 'P9', periode_no: 3, dapur: 'D2', status: 'AKTIF', tanggal_mulai: '2026-10-05', tanggal_akhir: '2026-10-25', penerima: 50, saldoVA: 3000000, saldoPettyAwal: 0 }] : [P1, P2] };
      case 'getActivePeriode': return { ok: true, data: P2 };
      case 'getVATopups': return { ok: true, data: [{ id: 'v1', periode_id: 'P1', jumlah: 1000000, tanggal: '2026-09-10', keterangan: '' }] };
      case 'getPettyTopups': return { ok: true, data: [] };
      case 'getPenandatangan': return { ok: true, data: { akuntan: 'Budi Akuntan' } };
      case 'getTransaksi':
        if (opts.riwayat && p.periode_id === 'P2') return { ok: true, data: [
          { id: 'tOps', dapur: 'D1', tanggal: '2026-10-02', no_bukti: 'OPS-1', jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas 12 kg', sumber: 'VA', riil: 100000, unriil: 100000, seq: 1 },
          { id: 'tBB', dapur: 'D1', tanggal: '2026-10-03', no_bukti: 'BB-1', jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'Beras 20 kg', sumber: 'VA', riil: 200000, unriil: 200000, seq: 2 } ] };
        return { ok: true, data: (p.periode_id === 'P1' || opts.laporan) ? [{ id: 't1', sumber: 'VA', riil: 3000000, unriil: 3000000, tanggal: '2026-09-12', jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'x', no_bukti: 'N1' }] : [] };
      case 'getKategori': return { ok: true, data: opts.riwayat ? { 'Bahan Baku': ['Beras'], 'Operasional': ['Gas', 'Listrik'] } : { 'Bahan Baku': ['Beras'] } };
      case 'getPenerima': return { ok: true, data: [{ id: 'pn1', nama: 'Toko A', bank: 'BCA', no_rek: '123', aktif: true }] };
      case 'getBADaftar': {
        const d = new Date(JAM_UJI), pd = n => (n < 10 ? '0' : '') + n, today = d.getFullYear() + '-' + pd(d.getMonth() + 1) + '-' + pd(d.getDate());
        const g = (nomor, tanggal, periode_id, st) => ({ dapur: 'D1', tanggal, nomor, periode_id, periode_no: periode_id === 'P1' ? 1 : 2, periode_status: st, periode_mulai: '', periode_akhir: '', pengajuan: 1, menunggu: 0, disetujui: 1, total: 100000 });
        return { ok: true, data: [g('BA-HARIINI', today, 'P2', 'AKTIF'), g('BA-AKTIF-LAIN', '2026-10-02', 'P2', 'AKTIF'), g('BA-LAMA', '2026-09-10', 'P1', 'DITUTUP')] };
      }
      case 'getPengajuan': {
        const d = new Date(JAM_UJI), pd = n => (n < 10 ? '0' : '') + n, today = d.getFullYear() + '-' + pd(d.getMonth() + 1) + '-' + pd(d.getDate());
        const head = (id, nomor, dapur, tanggal, status, items) => ({ id, nomor, dapur, tanggal, status, created_at: tanggal + 'T08:00:00', created_by_nama: 'Siti', total_diajukan: 600000, total_disetujui: status === 'SELESAI' ? 600000 : 0, items });
        const rng = { D1: { mulai: '2026-10-01', akhir: '2026-10-31' }, D2: { mulai: '2026-10-05', akhir: '2026-10-25' } };
        if (p.periode_id === 'P1') return { ok: true, data: { pengajuan: [head('gold', 'BA-LAMA-PJ', 'D1', '2026-09-10', 'MENUNGGU', [Object.assign({}, ITEM, { id: 'iold', uraian: 'Gula lama' })])], va: {}, periodeAktif: { D1: 'P2' }, periodeRange: rng } };
        const list = [];
        if (opts.existing) list.push(head('g1', 'BA-PA/S1/2026/10/001', 'D1', opts.tanggal, 'MENUNGGU', [ITEM]));
        if (opts.multi) list.push(head('g2', 'BA-PA/S2/2026/10/009', 'D2', today, 'MENUNGGU', [Object.assign({}, ITEM, { id: 'i2', uraian: 'Telur 20 kg' })]));
        return { ok: true, data: { pengajuan: list, va: { D1: { sisaVA: 7000000, komitmen: 0, tersedia: 7000000 }, D2: { sisaVA: 5000000, komitmen: 0, tersedia: 5000000 } }, periodeAktif: { D1: 'P2', D2: 'P9' }, periodeRange: rng } };
      }
      case 'createPengajuan': log.createCount++; return { ok: true, data: { nomor: 'BA-PA/S1/2026/10/00' + (log.createCount + 1) } };
      case 'getDashboard': return { ok: true, data: { hasActivePeriode: true, periode: P2, kpi: { penerima: 100, sisaVA: 7000000, saldoVATotal: 7000000, sisaPetty: 0, saldoPettyTotal: 0, totalRiil: 0, totalUnriil: 0, selisihAnggaran: 0, serap: 0, komitmen: 0, komitmenCount: 0, menungguNominal: 0, menungguCount: 0, vaTersedia: 7000000, daruratCount: 0 }, kategoriByJenis: {}, byDay: opts.grafik ? [{ tanggal: '01/10', value: 150000 }, { tanggal: '02/10', value: 90000 }] : [] } };
      case 'getDataLPDH': return { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: log.ident || {}, tanggal: p.tanggal,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 7000000,
        transaksi: [{ id: 'T1', tanggal: p.tanggal, no_bukti: 'NT-1', jenis: 'Bahan Baku', kategori: 'Semua Kategori', uraian: 'Beras 50 kg', sumber: 'VA', riil: 600000, bukti_url: 'https://drive.google.com/x', pemasok: 'Toko A' },
          { id: 'T2', tanggal: p.tanggal, no_bukti: '-', jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas 3 kg', sumber: 'VA', riil: 40000, bukti_url: 'https://drive.google.com/y', pemasok: '' }],
        topups: [], komponen: { awal: [5000000, 1500000, 500000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] } } };
      case 'getHarianLPDH': return { ok: true, data: { data: { pm: [{ kode: 'KS-02', target: 650, distribusi: 650, diterima: 640, tidak: 10, alasan: 'PM tidak hadir', bnba: 'Ya', bast: '', link: '' }],
        produksi: { total: 660 }, syarat: { kontaminasi: 'Tidak' } }, sumber: 'disalin dari 2026-10-29' } };
      case 'saveHarianLPDH': log.harian = p.data; return { ok: true };
      case 'getRelawanBayar': return { ok: true, data: { rows: [{ nama: 'Ani', tugas: 'Masak', hari: 10, upah: 100000, metode: 'Transfer' }], sumber: 'disalin dari daftar terakhir', total: 1500000 } };
      case 'saveRelawanBayar': log.relawan = p.rows; return { ok: true };
      case 'uploadBukti': log.upload = (log.upload || 0) + 1; return { ok: true, data: { url: 'https://drive.google.com/up' + log.upload, id: 'F' + log.upload } };
      case 'getRealisasiList': return { ok: true, data: [
        { id: 'RB', urut: 1, nomor: 'BA-PA/S1/2026/10/001', jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'Beras 50 kg', nominal: 600000, penerima_nama: 'Toko A', bank: 'BCA', no_rek: '123', status: 'DISETUJUI', nota_url: 'https://drive.google.com/nota-rb', nota_no: 'NT-RB77', rincian: [] },
        { id: 'RS', urut: 2, nomor: 'BA-PA/S1/2026/10/001', jenis: 'Operasional', kategori: 'Sewa Kendaraan', uraian: 'Sewa mobil antar', nominal: 750000, penerima_nama: 'Pak Ujang', bank: 'BRI', no_rek: '456', status: 'DISETUJUI', nota_url: '' },
        { id: 'RG', urut: 3, nomor: 'BA-PA/S1/2026/10/001', jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas 3 kg', nominal: 40000, penerima_nama: 'Toko Gas', bank: 'BRI', no_rek: '789', status: 'DISETUJUI', nota_url: '' }] };
      case 'realisasiItem': (log.real = log.real || []).push(p); return { ok: true, data: { transaksi_id: 'TX1', no_bukti: 'S1-20261030-001', bukti: p.bukti_url ? 'unggah' : (p.item_id === 'RB' ? 'nota' : 'kuitansi') } };
      case 'saveSaldoLPDH': log.saldo = p; return { ok: true };
      case 'saveIdentitasLPDH': log.ident = Object.assign({}, p); log.identPost = isPost; return { ok: true };
      case 'getUsers': return { ok: true, data: [{ id: 'u1', nama: 'Siti', username: 'siti', password: 'RAHASIA-PLAINTEXT', role: 'admin', dapur: '', aktif: 'YA' }] };
      default: return { ok: true, data: [] };
    }
  }
  return { log, handle };
}

async function run(name, opts, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return true;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(JAM_UJI));   // uji tidak bergantung tanggal hari ini
  const srv = makeServer(opts);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url.startsWith('file://')) return route.continue();
    if (/templates\/LPDH_SPPG\.xlsx/.test(url)) { srv.log.lazy.push(url); return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fs.readFileSync(path.join(__dirname, '..', 'templates', 'LPDH_SPPG.xlsx')) }); }
    for (const [re, file] of MAP) if (re.test(url)) { srv.log.lazy.push(url); return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(file) }); }
    if (/cdn\.tailwindcss\.com/.test(url)) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });   // hanya src/index.html; tanpa CSS
    if (/script\.google\.com/.test(url)) {
      const req = route.request();
      let action, params;
      if (req.method() === 'POST') { params = JSON.parse(req.postData()); action = params.action; srv.log.posts.push({ action, params }); }
      else { const u = new URL(url); params = Object.fromEntries(u.searchParams); action = params.action; srv.log.urls.push(url); }
      let out = opts.override && opts.override(action, req.method(), params);
      if (!out) out = srv.handle(action, params, req.method() === 'POST');
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(out) });
    }
    return route.abort();
  });
  await page.goto('file://' + HTML);
  let ok = true, msg = '';
  try { await fn(page, srv); } catch (e) { ok = false; msg = e.message.split('\n').slice(0, 14).join(' | '); if (process.env.DBG) { console.log('---BODY---\n' + (await page.innerText('body')).slice(0, 1500)); } }
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (msg ? ' — ' + msg : ''));
  if (errors.length) console.log('   errors:', errors.slice(0, 5));
  await browser.close();
  return ok;
}

async function login(page, user) {
  await page.fill('input[placeholder="cth. akuntan1"]', user);
  await page.fill('input[type=password]', 'pw-rahasia-1');
  await page.click('text=Masuk >> nth=-1');
}
function assert(c, m) { if (!c) throw new Error(m); }
// Pengajuan Bahan Baku: uraian + 1 baris rincian bahan (nominal = volume × harga, dihitung aplikasi)
async function isiBahanBaku(page, uraian, volume, harga) {
  await page.fill('input[placeholder="cth. Belanja sayur menu Kamis"]', uraian);
  await page.fill('[aria-label="Nama bahan 1"]', uraian);
  await page.selectOption('[aria-label="Kategori bahan 1"]', 'Karbohidrat');
  await page.fill('[aria-label="Volume 1"]', String(volume));
  await page.fill('[aria-label="Satuan 1"]', 'kg');
  await page.fill('[aria-label="Harga satuan 1"]', String(harga));
  await page.fill('[aria-label="Nomor nota"]', 'NT-' + uraian.slice(0, 4).toUpperCase());
  await page.setInputFiles('input[type=file] >> nth=0', { name: 'nota.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('foto-nota') });
}

(async () => {
  let all = true;
  all &= await run('login via POST, password tidak di URL', { role: 'akuntan' }, async (page, srv) => {
    await login(page, 'siti');
        await page.waitForSelector('header');
    assert(srv.log.posts.some(p => p.action === 'login' && p.params.password === 'pw-rahasia-1'), 'login tidak lewat POST');
    assert(!srv.log.urls.some(u => u.includes('pw-rahasia-1') || u.includes('action=login')), 'password/login bocor ke URL GET');
  });

  all &= await run('tidak ada fallback GET: password tidak pernah masuk URL walau POST ditolak', { role: 'akuntan',
    override: (a, m) => (a === 'login' && m === 'POST') ? { ok: false, error: 'Unknown action: login' } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('text=Unknown action');
    assert(!srv.log.urls.some(u => u.includes('action=login') || u.includes('pw-rahasia-1')), 'password bocor ke GET');
  });

  all &= await run('salah password tidak jatuh ke GET', { role: 'akuntan',
    override: (a, m) => (a === 'login') ? { ok: false, error: 'Username atau password salah' } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('text=Username atau password salah');
    assert(!srv.log.urls.some(u => u.includes('action=login')), 'salah password malah dikirim ulang via GET');
  });

  let sesiTolak = 0;
  all &= await run('Sesi: penolakan sesaat setelah login tidak menendang pengguna (dicoba ulang sekali)', { role: 'asisten',
    override: (a) => (a !== 'login' && sesiTolak++ < 1) ? { ok: false, error: 'Sesi tidak valid atau kedaluwarsa. Silakan keluar lalu masuk lagi.' } : null }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.waitForTimeout(3000);
    assert(await page.isVisible('header'), 'pengguna terpental ke layar login');
    assert(!(await page.isVisible('input[type=password]')), 'form login muncul lagi');
  });

  all &= await run('Sesi: bila server tetap menolak, pengguna dikeluarkan dengan pesan', { role: 'asisten',
    override: (a) => a !== 'login' ? { ok: false, error: 'Sesi tidak valid atau kedaluwarsa. Silakan keluar lalu masuk lagi.' } : null }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('input[type=password]', { timeout: 10000 });
    await page.waitForSelector('text=Sesi tidak valid');
  });

  all &= await run('LPDH: isi identitas, unduh file berisi data hari itu', { role: 'akuntan' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.waitForSelector('text=Belum diisi');
    await page.waitForSelector('text=Nomor bukti kosong');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/lpdh-1.png', fullPage: true });
    await page.click('text=Ubah');
    await page.fill('.sheet input >> nth=0', '32.04.01.0001');
    await page.fill('.sheet input >> nth=10', '3204000000000001');
    await page.fill('.sheet input >> nth=8', 'https://drive.google.com/drive/folders/BAST');
    await page.click('.sheet >> text=Simpan');
    await page.waitForSelector('text=Identitas LPDH disimpan');
    assert(srv.log.identPost && srv.log.ident.id_sppg === '32.04.01.0001' && srv.log.ident.pengawas_nik === '3204000000000001' && srv.log.ident.bast_folder === 'https://drive.google.com/drive/folders/BAST', 'identitas tidak terkirim via POST');
    assert(!srv.log.urls.some(u => u.includes('3204000000000001')), 'NIK bocor ke URL GET');
    await page.fill('[aria-label="Saldo VA rekening"]', '6000000');
    await page.waitForSelector('text=wajib dijelaskan');   // aplikasi: 7.000.000 − 640.000 = 6.360.000 → selisih
    await page.fill('[aria-label="Penjelasan selisih"]', 'kas kecil di tangan');
    await page.click('text=Simpan saldo');
    await page.waitForSelector('text=Saldo rekening disimpan');
    assert(srv.log.saldo && Number(srv.log.saldo.saldo_va) === 6000000 && srv.log.saldo.penjelasan === 'kas kecil di tangan', 'saldo rekening tidak terkirim');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Unduh LPDH')]);
    const file = await dl.path();
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
    const v = (s, a) => wb.getWorksheet(s).getCell(a).value;
    assert(v('Identitas', 'B7') === 'SPPG Satu' && v('Identitas', 'B6') === '32.04.01.0001', 'identitas tidak masuk file');
    assert(v('B_BahanBaku', 'D6') === 'Beras 50 kg' && v('B_BahanBaku', 'H6') === 600000 && v('C_Operasional', 'G13') === 40000 && v('C_Operasional', 'D13') === 'Gas', 'transaksi tidak masuk file');
    assert(dl.suggestedFilename().startsWith('32.04.01.0001_SPPG Satu_LPDH_'), 'nama file salah: ' + dl.suggestedFilename());
    assert(v('Identitas', 'B25') instanceof Date && v('Identitas', 'B26') != null, 'tanggal & jam unggah tidak terisi: ' + v('Identitas', 'B25') + ' / ' + v('Identitas', 'B26'));
    await page.waitForSelector('text=lengkapi di Excel');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/lpdh-2.png', fullPage: true });
  });

  all &= await run('LPDH: PIC mengisi porsi POP/Fleet (disalin) & daftar relawan honor', { role: 'pic',
    override: (a, m, p) => a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: {}, tanggal: p.tanggal, harian: null,
      periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 5000000, topups: [],
      transaksi: [{ id: 'TH', tanggal: p.tanggal, no_bukti: 'HN-1', jenis: 'Operasional', kategori: 'Gaji/honor relawan pekerja SPPG', uraian: 'Honor relawan', sumber: 'VA', riil: 1500000, bukti_url: 'https://x', relawan: null }],
      komponen: { awal: [3000000, 1500000, 500000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] } } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.waitForSelector('text=Belum diisi untuk tanggal ini');
    await page.click('button:has-text("Isi") >> nth=0');
    await page.waitForSelector('text=disalin dari 2026-10-29');
    assert((await page.inputValue('[aria-label="KS-02 target"]')) === '650', 'angka kemarin tidak tersalin');
    assert((await page.inputValue('[aria-label="KS-02 BAST"]')) === '', 'nomor BAST kemarin ikut tersalin');
    if (process.env.SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: process.env.SHOT + '/harian.png' }); }
    await page.fill('[aria-label="KS-02 diterima"]', '');
    await page.type('[aria-label="KS-02 diterima"]', '645');   // ketik per huruf: fokus tidak boleh lepas
    assert((await page.inputValue('[aria-label="KS-02 diterima"]')) === '645', 'ketik per huruf terputus (fokus hilang)');
    await page.waitForSelector('text=Didistribusikan ≠ diterima');
    await page.fill('[aria-label="KS-02 tidak"]', '5');
    await page.fill('[aria-label="KS-02 BAST"]', 'BAST-30');
    await page.fill('[aria-label="KS-02 link"]', 'https://cloud/bast30');
    await page.click('.sheet >> text=Simpan');
    await page.waitForSelector('text=Porsi PM disimpan');
    const ks2 = srv.log.harian.pm.find(x => x.kode === 'KS-02');
    assert(ks2.diterima === '645' && ks2.tidak === '5' && ks2.bast === 'BAST-30' && srv.log.harian.pm.length === 10, 'data harian terkirim salah: ' + JSON.stringify(ks2));
    // daftar relawan: total harus sama dengan transaksi
    await page.click('button:has-text("Isi") >> nth=-1');
    await page.waitForSelector('text=disalin dari daftar terakhir');
    if (process.env.SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: process.env.SHOT + '/relawan.png' }); }
    await page.waitForSelector('text=harus sama sebelum disimpan');
    await page.fill('[aria-label="Hari 1"]', '15');
    await page.waitForSelector('text=harus sama sebelum disimpan', { state: 'detached' });
    await page.click('.sheet >> text=Simpan');
    await page.waitForSelector('text=Daftar relawan disimpan');
    assert(srv.log.relawan.length === 1 && srv.log.relawan[0].hari === 15, 'daftar relawan terkirim salah');
  });

  all &= await run('LPDH: PIC unggah kuitansi insentif bertanda tangan; nomor PPK terakhir dipakai', { role: 'pic',
    override: (a, m, p, log) => a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: {}, tanggal: p.tanggal, harian: null, ppkTerakhir: 'PPK/07/2026',
      periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 5000000, topups: [],
      transaksi: [{ id: 'TI', tanggal: p.tanggal, no_bukti: 'KW-S1-001', jenis: 'Fasilitas SPPG', kategori: 'Sewa Gedung', uraian: 'Insentif yayasan', sumber: 'VA', riil: 300000, bukti_url: 'https://x', ref: 'BA-PA/S1/001 #4', insentif: null }],
      komponen: { awal: [3000000, 1500000, 500000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] } } }
      : a === 'saveTtdInsentif' ? (globalThis.__ttd = p, { ok: true }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.waitForSelector('text=Pernyataan PPK PPK/07/2026 (nomor terakhir)');
    await page.waitForSelector('text=TTD akuntan / PIC belum diunggah di Profil');
    await page.setInputFiles('[aria-label="Unggah kuitansi ttd TI"]', { name: 'ttd.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ffe0', 'hex') });
    await page.waitForSelector('text=Kuitansi bertanda tangan tersimpan');
    assert(globalThis.__ttd && globalThis.__ttd.transaksi_id === 'TI' && /^https:\/\/drive\.google\.com\/up/.test(globalThis.__ttd.ttd_url), 'ttd tidak terkirim: ' + JSON.stringify(globalThis.__ttd));
  });

  all &= await run('Admin: mode uji peran (bertindak sebagai akuntan) lalu kembali', { role: 'admin' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    assert(await page.isVisible('nav:visible >> text=Pengguna'), 'menu admin tidak tampil');
    await page.click('[aria-label="Mode peran"]');
    await page.selectOption('[aria-label="Peran uji"]', 'akuntan');
    await page.selectOption('[aria-label="Dapur uji"]', 'D1');
    await page.click('.sheet >> text=Mulai');
    await page.waitForSelector('text=Mode uji: bertindak sebagai');
    await page.waitForSelector('nav:visible >> text=Setup');
    assert(!(await page.isVisible('nav:visible >> text=Realisasi')), 'menu Realisasi terpisah tidak boleh tampil lagi untuk akuntan');
    assert(!(await page.isVisible('nav:visible >> text=Pengguna')), 'menu admin masih tampil saat sebagai akuntan');
    const n0 = srv.log.urls.length + srv.log.posts.length;
    await page.click('nav:visible >> text=Riwayat');
    await page.waitForTimeout(800);
    const baru = srv.log.urls.slice(-5).concat(srv.log.posts.slice(-5).map(p => JSON.stringify(p.params)));
    assert(srv.log.urls.length + srv.log.posts.length > n0 && baru.some(u => /sebagai[=":]+"?akuntan/.test(u) && /sebagai_dapur[=":]+"?D1/.test(u)), 'permintaan tidak membawa mode peran: ' + baru.join(' || '));
    await page.click('text=Kembali ke Admin');
    await page.waitForSelector('nav:visible >> text=Pengguna');
    assert(!(await page.isVisible('nav:visible >> text=Input Darurat')), 'menu Input Darurat harus sudah dihapus');
    assert(!(await page.isVisible('text=Mode uji: bertindak sebagai')), 'spanduk mode uji masih tampil');
  });

  all &= await run('Pengajuan Operasional lainnya: wajib rencana realisasi & bukti, rekomendasi biaya admin dari bank VA, total potong VA = anggaran + admin', { role: 'akuntan',
    override: (a, m, p) => a === 'getKategori' ? { ok: true, data: { 'Bahan Baku': ['Beras'], 'Operasional': ['Gas', 'Insentif Guru/PIC Sekolah', 'Asuransi kecelakaan kerja (BPJS) relawan'], 'Fasilitas SPPG': ['Sewa Gedung'] } }
      : a === 'getPenerima' ? { ok: true, data: [{ id: 'pnBRI', nama: 'Toko Gas', bank: 'BRI', no_rek: '456', aktif: true }, { id: 'pnBNI', nama: 'Pak Guru', bank: 'BNI', no_rek: '789', aktif: true }] }
      : a === 'getBankVA' ? { ok: true, data: { bank: 'Bank Negara Indonesia (BNI)', fee: 6500 } }
      : a === 'getPaguOps' ? { ok: true, data: { tanggal: p.tanggal, pm: 1000, indeks: 100, libur: false, pagu: 3000000, terpakai: 0, diajukan: 0, nDiajukan: 0, rencanaBelum: 0, bankVA: 'BNI' } }
      : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    assert(!(await page.isVisible('nav:visible >> text=Realisasi')), 'akuntan tidak boleh punya menu Realisasi terpisah');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Buat pengajuan")');
    await page.selectOption('.rounded-lg select >> nth=0', 'Operasional');
    await page.selectOption('.rounded-lg select >> nth=1', 'Gas');
    await page.fill('input[placeholder="cth. Isi gas 12 kg 8 tabung"]', 'Gas 12 kg');
    await page.fill('[aria-label="Anggaran pengajuan"]', '300000');
    await page.waitForSelector('[aria-label="Rencana realisasi"]');
    await page.selectOption('select >> nth=-1', 'pnBRI');
    await page.waitForSelector('[aria-label="Biaya admin baris"] >> text=Antarbank BRI → VA BNI: biaya admin Rp 6.500');
    assert(await page.isDisabled('button:has-text("Kirim untuk persetujuan")'), 'harus terkunci sebelum rencana realisasi & bukti diisi');
    await page.fill('[aria-label="Rencana realisasi"]', '280000');
    assert(await page.isDisabled('button:has-text("Kirim untuk persetujuan")'), 'harus tetap terkunci sebelum bukti/nota diunggah');
    await page.setInputFiles('input[type=file] >> nth=0', { name: 'nota-gas.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nota-gas') });
    await page.waitForSelector('text=Total potong VA');
    const txt = await page.innerText('main');
    assert(txt.includes('Rp 306.500'), 'total potong VA harus anggaran + biaya admin (Rp 306.500)');
    await page.click('text=Kirim untuk persetujuan');
    await page.click('.sheet button:text-is("Kirim")');
    await page.waitForSelector('text=Pengajuan terkirim.');
    const sent = srv.log.posts.find(x => x.action === 'createPengajuan');
    const it = sent && sent.params.items[0];
    assert(it && it.nominal === 300000 && it.rencana_riil === 280000 && it.biaya_admin === 6500 && /^https:\/\/drive\.google\.com\/up/.test(it.nota_url),
      'kiriman Operasional lainnya salah: ' + JSON.stringify(it));
  });

  all &= await run('Pengajuan kuitansi otomatis (Insentif PIC Sekolah): realisasi = anggaran, tanpa unggah bukti, sesama bank tanpa admin', { role: 'akuntan',
    override: (a, m, p) => a === 'getKategori' ? { ok: true, data: { 'Operasional': ['Insentif Guru/PIC Sekolah', 'Gas'] } }
      : a === 'getPenerima' ? { ok: true, data: [{ id: 'pnBNI', nama: 'Pak Guru', bank: 'BNI', no_rek: '789', aktif: true }] }
      : a === 'getBankVA' ? { ok: true, data: { bank: 'BNI', fee: 6500 } }
      : a === 'getPaguOps' ? { ok: true, data: { tanggal: p.tanggal, pm: 1000, indeks: 100, libur: false, pagu: 3000000, terpakai: 0, diajukan: 0, nDiajukan: 0, rencanaBelum: 0, bankVA: 'BNI' } }
      : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Buat pengajuan")');
    await page.selectOption('.rounded-lg select >> nth=0', 'Operasional');
    await page.selectOption('.rounded-lg select >> nth=1', 'Insentif Guru/PIC Sekolah');
    assert(!(await page.isVisible('[aria-label="Rencana realisasi"]')), 'Insentif PIC tidak boleh meminta rencana realisasi terpisah');
    await page.waitForSelector('text=Kuitansi / bukti pembayaran dibuat otomatis');
    await page.fill('input[placeholder="cth. Isi gas 12 kg 8 tabung"]', 'Insentif PIC Okt');
    await page.fill('[aria-label="Nominal"]', '500000');
    await page.selectOption('select >> nth=-1', 'pnBNI');
    await page.waitForSelector('[aria-label="Biaya admin baris"] >> text=Sesama BNI: tanpa biaya admin');
    await page.click('text=Kirim untuk persetujuan');
    await page.click('.sheet button:text-is("Kirim")');
    await page.waitForSelector('text=Pengajuan terkirim.');
    const it = srv.log.posts.find(x => x.action === 'createPengajuan').params.items[0];
    assert(it.nominal === 500000 && it.rencana_riil === 500000 && it.biaya_admin === 0 && it.nota_url === '' && !srv.log.upload,
      'kiriman Insentif PIC salah: ' + JSON.stringify(it));
  });

  all &= await run('Persetujuan: menampilkan anggaran & rencana realisasi (aktual) + biaya admin; melebihi pagu / VA tersedia tetap bisa disetujui dengan catatan wajib', { role: 'pic',
    override: (a, m, p) => a === 'getPengajuan' ? { ok: true, data: {
        pengajuan: [{ id: 'g1', nomor: 'BA-PA/S1/2026/10/010', dapur: 'D1', tanggal: '2026-10-30', status: 'MENUNGGU', created_at: '2026-10-30T08:00:00', created_by_nama: 'Siti',
          total_diajukan: 200000, total_disetujui: 0,
          items: [{ id: 'it1', urut: 1, jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas 12 kg', nominal: 200000, rencana_riil: 170000, biaya_admin: 6500, penerima_nama: 'Toko Gas', bank: 'BRI', no_rek: '456', status: 'DIAJUKAN', nota_url: 'https://drive.google.com/gas',
            catatan: 'Catatan akuntan: Melebihi pagu harian Rp 50.000. Alasan: belum merealisasikan pagu hari sebelumnya' }] }],
        va: { D1: { sisaVA: 205000, komitmen: 0, tersedia: 205000 } }, periodeAktif: { D1: 'P2' }, periodeRange: { D1: { mulai: '2026-10-01', akhir: '2026-10-31' } } } }
      : a === 'decidePengajuan' ? { ok: true, data: { totalSetuju: 206500, terealisasi: 1 } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Persetujuan');
    await page.waitForSelector('text=Gas 12 kg');
    const txt = await page.innerText('main');
    assert(txt.includes('Rp 200.000') && txt.includes('Rencana realisasi') && txt.includes('Rp 170.000') && txt.includes('Rp 6.500'),
      'kartu persetujuan harus menampilkan anggaran, rencana realisasi, dan biaya admin: ' + txt);
    await page.click('button:text-is("Setuju")');
    await page.waitForSelector('text=Total disetujui (potong VA)');
    await page.waitForSelector('text=Total rencana realisasi (aktual)');
    await page.waitForSelector('text=melebihi VA tersedia');
    assert(await page.isDisabled('button:has-text("Kirim keputusan")'), 'keputusan harus tertahan sebelum catatan persetujuan diisi');
    await page.fill('[aria-label="Catatan keputusan"]', 'Disetujui PIC: rapel pagu hari sebelumnya');
    assert(!(await page.isDisabled('button:has-text("Kirim keputusan")')), 'setelah catatan persetujuan diisi, tombol Kirim keputusan harus aktif');
    await page.click('button:has-text("Kirim keputusan")');
    await page.click('.sheet button:text-is("Kirim")');
    await page.waitForFunction(() => document.body.innerText.includes('tersimpan'));
    const sent = srv.log.posts.find(x => x.action === 'decidePengajuan');
    assert(sent && sent.params.keputusan[0].status === 'DISETUJUI' && /rapel pagu/i.test(sent.params.keputusan[0].catatan), 'catatan persetujuan PIC harus terkirim: ' + JSON.stringify(sent));
  });

  all &= await run('Rencana Ops: usulan otomatis dari periode lalu, simpan, ajukan satu hari', { role: 'akuntan',
    override: (a, m, p, log) => {
      const L = globalThis.__ro = globalThis.__ro || { save: [], aju: [] };
      if (a === 'getRencanaOps') return { ok: true, data: { dapur: 'D1', bisaUbah: true, bankVA: 'BSI', status: {}, aktual: {}, rencana: L.saved || null,
        periode: { id: 'P19', periode_no: 19, tanggal_mulai: '2026-11-09', tanggal_akhir: '2026-11-20', penerima: 1000, status: 'AKTIF' },
        penerima: [{ id: 'W', nama: 'Wanda', bank: 'BANK SYARIAH INDONESIA', no_rek: '1' }, { id: 'G', nama: 'PT Gas', bank: 'MANDIRI', no_rek: '2' }],
        riwayat: { periode_no: 18, hari: 5, tx: [].concat(...['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].map(t => [
          { tanggal: t, kategori: 'Gaji/honor relawan pekerja SPPG', uraian: 'Honor relawan ' + t.slice(8) + ' November', nominal: 1500000, penerima_id: 'W' }])).concat(
          [{ tanggal: '2026-11-03', kategori: 'Gas', uraian: 'Isi gas 12kg 10 tabung', nominal: 2400000, penerima_id: 'G' }]) } } };
      if (a === 'getKategori') return { ok: true, data: { 'Operasional': ['Gaji/honor relawan pekerja SPPG', 'Gas', 'APD'] } };
      if (a === 'saveRencanaOps') { L.save.push(p); L.saved = Object.assign({}, p.data, { versi: (p.data.versi || 0) + 1 }); return { ok: true, data: { versi: L.saved.versi } }; }
      if (a === 'createPengajuan') { L.aju.push(p); return { ok: true, data: { id: 'PA9', nomor: 'BA-PA/S1/2026/11/009' } }; }
      return null; } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Rencana Ops');
    await page.waitForSelector('text=Rencana operasional · Periode 19');
    await page.click('text=Usulkan otomatis');
    await page.waitForSelector('text=Usulan dibuat');
    await page.waitForSelector('text=Semua kebutuhan muat di pagu harian.');
    await page.waitForSelector('[aria-label="Matriks rencana operasional"]');
    assert(await page.isVisible('th:has-text("Honor relawan")') && await page.isVisible('th:has-text("Gas")') && await page.isVisible('td:has-text("Tidak muat")'), 'kolom pos / baris ringkasan matriks tidak tampil');
    if (process.env.SHOT) { await page.waitForTimeout(600); await page.screenshot({ path: process.env.SHOT + '/rencana.png', fullPage: true }); }
    // PM per hari langsung di matriks: pagu hari itu ikut berubah
    await page.fill('[aria-label="PM 2026-11-10"]', '');
    await page.type('[aria-label="PM 2026-11-10"]', '800');
    assert((await page.inputValue('[aria-label="PM 2026-11-10"]')) === '800', 'isian PM terputus saat diketik');
    await page.waitForSelector('td:has-text("Rp 2.400.000")');   // pagu 3.000 × 800
    await page.fill('[aria-label="PM 2026-11-10"]', '1000');
    await page.click('[aria-label="Gas 2026-11-09"]');
    await page.waitForSelector('text=Tambah kebutuhan >> nth=1');
    assert((await page.inputValue('[aria-label="Tanggal rencana"]')) === '2026-11-09', 'sel kosong tidak membuka baris baru di tanggal itu');
    await page.click('[aria-label="Tutup"]');
    await page.click('button:has-text("Per hari")');
    assert(await page.isVisible('text=bagian 1/2 >> nth=0'), 'gas besar tidak dipecah');
    await page.click('button:has-text("Tabel matriks")');
    await page.click('text=Simpan perubahan');
    await page.waitForSelector('text=Rencana tersimpan');
    const L = globalThis.__ro;
    assert(L.save.length === 1 && L.save[0].data.items.length >= 12 && L.save[0].periode_id === 'P19', 'rencana tidak tersimpan: ' + JSON.stringify(L.save[0] && L.save[0].data.items.length));
    // Unggah bukti pada baris Honor relawan 2026-11-09 agar siap diajukan
    await page.click('[aria-label="Honor relawan 2026-11-09"]');
    await page.setInputFiles('.sheet input[type=file] >> nth=0', { name: 'nota-honor.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await page.click('.sheet button:has-text("Simpan baris")');
    await page.click('button:has-text("Ajukan") >> nth=0');
    await page.waitForSelector('text=Ajukan 1 baris untuk');
    assert(globalThis.__ro.aju.length === 0, 'pengajuan terkirim sebelum dikonfirmasi');
    await page.click('text=Ya, ajukan');
    await page.waitForSelector('text=Pengajuan BA-PA/S1/2026/11/009 terkirim');
    await page.waitForSelector('text=Kabari Yayasan lewat WhatsApp');
    const wa = await page.inputValue('.sheet textarea');
    assert(/BA-PA\/S1\/2026\/11\/009/.test(wa) && /Transfer ke: Wanda/.test(wa) && /Senin, 9 November 2026/.test(wa), 'teks WA salah: ' + wa);
    await page.click('button:has-text("Tutup")');
    const aj = L.aju[0];
    assert(aj && aj.tanggal === '2026-11-09' && aj.items.every(i => i.jenis === 'Operasional' && i.penerima_id && /^https:/.test(i.nota_url)) && aj.items.some(i => /honor/i.test(i.kategori)), 'pengajuan salah: ' + JSON.stringify(aj));
    assert(L.save.length >= 2 && L.save[L.save.length - 1].data.items.filter(x => x.pengajuan_id === 'PA9').length === aj.items.length, 'baris yang diajukan tidak ditandai di rencana');
    globalThis.__ro = null;
  });

  all &= await run('Rencana Ops: tanggal lewat terkunci, ajukan baris siap saja, ajukan satu baris', { role: 'akuntan',
    override: (a, m, p) => {
      const L = globalThis.__ro2 = globalThis.__ro2 || { save: [], aju: [], versi: 3 };
      const it = (id, t, kat, nom, pn) => ({ id, tanggal: t, kategori: kat, uraian: kat, nominal: nom, penerima_id: pn || '', nota_url: pn ? 'https://drive.google.com/nota-' + id : '' });
      if (a === 'getRencanaOps') return { ok: true, data: { dapur: 'D1', bisaUbah: true, bankVA: 'BSI', status: {}, aktual: {}, riwayat: null,
        periode: { id: 'P18', periode_no: 18, tanggal_mulai: '2026-10-26', tanggal_akhir: '2026-11-06', penerima: 1000, status: 'AKTIF' },
        penerima: [{ id: 'W', nama: 'Wanda', bank: 'BSI', no_rek: '1' }],
        rencana: L.saved || { versi: 3, setelan: { indeks: 100, batas: 95 }, hari: {}, items: [
          it('A', '2026-10-28', 'Gaji/honor relawan pekerja SPPG', 1500000, 'W'), it('B', '2026-10-30', 'Gaji/honor relawan pekerja SPPG', 1500000, 'W'),
          it('C', '2026-10-30', 'Gas', 800000, ''), it('D', '2026-11-02', 'Gaji/honor relawan pekerja SPPG', 1500000, 'W'), it('E', '2026-11-02', 'Sewa Kendaraan', 270000, 'W')] } } };
      if (a === 'getKategori') return { ok: true, data: { 'Operasional': ['Gaji/honor relawan pekerja SPPG', 'Gas', 'Sewa Kendaraan'] } };
      if (a === 'saveRencanaOps') { if ((p.data.versi || 0) !== L.versi) return { ok: false, error: 'Rencana sudah diubah di perangkat lain.' }; L.versi++; L.save.push(p); L.saved = Object.assign({}, p.data, { versi: L.versi }); return { ok: true, data: { versi: L.versi } }; }
      if (a === 'createPengajuan') { L.aju.push(p); return { ok: true, data: { id: 'PA' + L.aju.length, nomor: 'BA-PA/S1/2026/10/00' + L.aju.length } }; }
      return null; } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Rencana Ops');
    await page.waitForSelector('[aria-label="Matriks rencana operasional"]');
    assert(!(await page.isVisible('th:has-text("Sewa Kendaraan")')), 'kolom Sewa Kendaraan masih tampil');
    assert(await page.isVisible('text=lewat · >> nth=0'), 'tanggal lewat tidak ditandai');
    // PM & HPE hari yang sudah lewat tetap bisa diubah; pagu periode penuh ikut berubah
    await page.waitForSelector('text=Satu periode penuh');
    const paguAwal = await page.innerText('text=/Pagu periode \\(\\d+ HPE/ >> xpath=..');
    await page.fill('[aria-label="PM 2026-10-27"]', '500');
    await page.uncheck('[aria-label="HPE 2026-10-28"]');
    const paguBaru = await page.innerText('text=/Pagu periode \\(\\d+ HPE/ >> xpath=..');
    assert(paguAwal !== paguBaru && /9 HPE/.test(paguBaru), 'pagu periode tidak ikut PM/HPE hari lewat: ' + paguAwal + ' → ' + paguBaru);
    await page.check('[aria-label="HPE 2026-10-28"]');
    await page.fill('[aria-label="PM 2026-10-27"]', '1000');
    // sel kosong di tanggal lewat tidak membuka form
    await page.click('[aria-label="Gas 2026-10-28"]');
    await page.waitForTimeout(300);
    assert(!(await page.isVisible('[aria-label="Uraian rencana"]')), 'sel kosong tanggal lewat masih bisa diisi');
    // baris lama di tanggal lewat: terlihat, tidak bisa diubah/diajukan
    await page.click('[aria-label="Honor relawan 2026-10-28"]');
    await page.waitForSelector('text=Tanggal sudah lewat');
    assert(!(await page.isVisible('text=Ajukan baris ini')), 'baris tanggal lewat masih bisa diajukan');
    await page.click('[aria-label="Tutup"]');
    // 30 Okt: honor siap, gas belum ada penerima → hanya honor yang diajukan
    await page.click('button:has-text("Ajukan 1") >> nth=0');
    await page.click('text=Ya, ajukan');
    await page.waitForSelector('text=BA-PA/S1/2026/10/001 terkirim');
    await page.click('button:has-text("Tutup")');
    const L = globalThis.__ro2;
    assert(L.aju[0].tanggal === '2026-10-30' && L.aju[0].items.length === 1 && /honor/i.test(L.aju[0].items[0].kategori), 'ajukan harian harus melewati baris tanpa penerima: ' + JSON.stringify(L.aju[0]));
    // ajukan satu baris dari selnya (2 Nov)
    await page.click('[aria-label="Honor relawan 2026-11-02"]');
    await page.click('text=Ajukan baris ini');
    await page.click('text=Ya, ajukan');
    await page.waitForSelector('text=BA-PA/S1/2026/10/002 terkirim');
    await page.click('button:has-text("Tutup")');
    assert(L.aju[1].tanggal === '2026-11-02' && L.aju[1].items.length === 1, 'ajukan satu baris salah: ' + JSON.stringify(L.aju[1]));
    assert(!L.saved.items.some(x => x.kategori === 'Sewa Kendaraan'), 'baris Sewa Kendaraan lama tidak dibuang');
    assert(L.saved.items.filter(x => x.pengajuan_id).length === 2, 'status diajukan tidak tersimpan');
    globalThis.__ro2 = null;
  });

  all &= await run('Rencana Ops: pengajuan dibatalkan PIC → baris bisa diubah & diajukan lagi', { role: 'akuntan',
    override: (a, m, p) => {
      const L = globalThis.__ro3 = globalThis.__ro3 || { aju: [], versi: 2 };
      const it = (id, t, kat, nom, pid) => ({ id, tanggal: t, kategori: kat, uraian: kat, nominal: nom, penerima_id: 'W', pengajuan_id: pid || '', nomor: pid ? 'BA-' + pid : '' });
      if (a === 'getRencanaOps') return { ok: true, data: { dapur: 'D1', bisaUbah: true, bankVA: 'BSI', aktual: {}, riwayat: null,
        status: { PA1: ['DIBATALKAN'], PA2: ['DISETUJUI'] },
        periode: { id: 'P19', periode_no: 19, tanggal_mulai: '2026-11-02', tanggal_akhir: '2026-11-13', penerima: 1000, status: 'AKTIF' },
        penerima: [{ id: 'W', nama: 'Wanda', bank: 'BSI', no_rek: '1' }],
        rencana: L.saved || { versi: 2, setelan: { indeks: 100, batas: 95 }, hari: {}, items: [it('A', '2026-11-03', 'Gas', 900000, 'PA1'), it('B', '2026-11-04', 'Gas', 500000, 'PA2')] } } };
      if (a === 'getKategori') return { ok: true, data: { 'Operasional': ['Gas'] } };
      if (a === 'saveRencanaOps') { if ((p.data.versi || 0) !== L.versi) return { ok: false, error: 'Rencana sudah diubah di perangkat lain.' }; L.versi++; L.saved = Object.assign({}, p.data, { versi: L.versi }); return { ok: true, data: { versi: L.versi } }; }
      if (a === 'createPengajuan') { L.aju.push(p); return { ok: true, data: { id: 'PA3', nomor: 'BA-PA3' } }; }
      if (a === 'batalkanItem') { L.batal = p; return { ok: true }; }
      return null; } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Rencana Ops');
    await page.waitForSelector('text=ditolak/dibatalkan — bisa diubah');
    await page.click('[aria-label="Gas 2026-11-03"]');
    await page.waitForSelector('text=Pengajuan sebelumnya dibatalkan');
    assert(!(await page.isVisible('text=Sudah diajukan (BA-PA1)')) && await page.isEnabled('[aria-label="Nominal rencana"]'), 'baris dibatalkan masih terkunci');
    await page.fill('[aria-label="Nominal rencana"]', '700000');
    await page.fill('[aria-label="Rencana realisasi"]', '650000');
    await page.setInputFiles('.sheet input[type=file] >> nth=0', { name: 'nota-gas.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await page.click('text=Ajukan baris ini');
    await page.click('text=Ya, ajukan');
    await page.waitForSelector('text=Pengajuan BA-PA3 terkirim');
    await page.click('button:has-text("Tutup")');
    const L = globalThis.__ro3;
    assert(L.aju.length === 1 && L.aju[0].items[0].nominal === 700000 && L.aju[0].items[0].rencana_riil === 650000 && /^https:/.test(L.aju[0].items[0].nota_url) && L.aju[0].tanggal === '2026-11-03', 'pengajuan ulang salah: ' + JSON.stringify(L.aju[0]));
    assert(L.saved.items.find(x => x.id === 'A').pengajuan_id === 'PA3' && L.saved.items.find(x => x.id === 'B').pengajuan_id === 'PA2', 'status baris tidak tersimpan benar');
    // batalkan pengajuan yang sudah disetujui langsung dari matriks
    await page.click('[aria-label="Gas 2026-11-04"]');
    await page.waitForSelector('text=Sudah diajukan (BA-PA2)');
    await page.waitForSelector('text=sudah disetujui, belum direalisasi');
    await page.click('text=Batalkan pengajuan baris ini');
    await page.fill('[aria-label="Alasan batal"]', 'salah tanggal');
    await page.click('text=Ya, batalkan');
    await page.waitForSelector('text=Pengajuan BA-PA2 dibatalkan');
    assert(globalThis.__ro3.batal && globalThis.__ro3.batal.item_id === 'PA2-1' && globalThis.__ro3.batal.alasan === 'salah tanggal', 'batalkanItem salah: ' + JSON.stringify(globalThis.__ro3.batal));
    globalThis.__ro3 = null;
  });

  all &= await run('Rencana Ops: tambah penerima/bank dari baris, usulan tanpa yang tidak muat, hapus semua tidak muat', { role: 'akuntan',
    override: (a, m, p) => {
      const L = globalThis.__ro4 = globalThis.__ro4 || { pn: [] };
      if (a === 'getRencanaOps') return { ok: true, data: { dapur: 'D1', bisaUbah: true, bankVA: 'BSI', aktual: {}, status: {},
        periode: { id: 'P19', periode_no: 19, tanggal_mulai: '2026-11-02', tanggal_akhir: '2026-11-06', penerima: 300, status: 'AKTIF' },
        penerima: [{ id: 'W', nama: 'Wanda', bank: 'BSI', no_rek: '1' }],
        riwayat: { periode_no: 18, hari: 5, tx: ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'].map(t => ({ tanggal: t, kategori: 'Gaji/honor relawan pekerja SPPG', uraian: 'Honor', nominal: 700000, penerima_id: 'W' }))
          .concat([{ tanggal: '2026-10-28', kategori: 'Gas', uraian: 'Isi gas', nominal: 2400000, penerima_id: 'W' }]) },
        rencana: { versi: 1, setelan: { indeks: 100, batas: 100 }, hari: {}, items: [{ id: 'T1', tanggal: '', kategori: 'APD', uraian: 'Masker', nominal: 900000, penerima_id: '' }, { id: 'T2', tanggal: '', kategori: 'APD', uraian: 'Sarung tangan', nominal: 800000, penerima_id: '' }] } } };
      if (a === 'getKategori') return { ok: true, data: { 'Operasional': ['Gaji/honor relawan pekerja SPPG', 'Gas', 'APD'] } };
      if (a === 'savePenerima') { L.pn.push(p); return { ok: true, data: { id: 'PNB', nama: p.nama, bank: p.bank, no_rek: p.no_rek } }; }
      if (a === 'saveRencanaOps') return { ok: true, data: { versi: (p.data.versi || 0) + 1 } };
      return null; } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Rencana Ops');
    // hapus semua tidak muat
    await page.click('text=Hapus semua yang tidak muat (2)');
    await page.click('.sheet >> button:has-text("Hapus")');
    await page.waitForSelector('text=Baris tidak muat dihapus');
    assert(!(await page.isVisible('text=Hapus semua yang tidak muat')), 'baris tidak muat masih ada');
    // usulan: gas 2,4 jt tidak muat di pagu 900 rb/hari → tidak dimasukkan
    await page.click('text=Usulkan otomatis');
    await page.waitForSelector('text=tidak dimasukkan');
    assert(!(await page.isVisible('text=Hapus semua yang tidak muat')) && !(await page.isVisible('th:has-text("Gas")')), 'usulan masih memasukkan yang tidak muat');
    // tambah penerima/bank baru dari baris rencana
    await page.click('[aria-label="Honor relawan 2026-11-02"]');
    await page.click('[aria-label="Penerima rencana"] >> button[title="Tambah penerima baru"]');
    await page.fill('input[placeholder="cth. Toko Beras Barokah"]', 'Toko Gas Baru');
    await page.fill('input[placeholder="Pilih atau ketik nama bank"]', 'BNI');
    await page.fill('input[placeholder="1234567890"]', '998877');
    await page.locator('button', { hasText: /^\s*Simpan\s*$/ }).click();
    await page.waitForSelector('text=Penerima ditambahkan');
    assert(globalThis.__ro4.pn.length === 1 && globalThis.__ro4.pn[0].bank === 'BNI', 'penerima baru tidak tersimpan');
    assert((await page.inputValue('[aria-label="Penerima rencana"] >> select')) === 'PNB', 'penerima baru tidak langsung terpilih');
    await page.waitForSelector('text=Beda bank dengan VA');
    globalThis.__ro4 = null;
  });

  all &= await run('Rencana Ops: pengajuan dari menu Pengajuan masuk matriks & mengurangi pagu', { role: 'akuntan',
    override: (a, m, p) => {
      const L = globalThis.__ro5 = globalThis.__ro5 || { aju: [], batal: null };
      if (a === 'getRencanaOps') return { ok: true, data: { dapur: 'D1', bisaUbah: true, bankVA: 'BSI', aktual: {}, status: {}, riwayat: null,
        periode: { id: 'P19', periode_no: 19, tanggal_mulai: '2026-11-02', tanggal_akhir: '2026-11-06', penerima: 1000, status: 'AKTIF' },
        penerima: [{ id: 'W', nama: 'Wanda', bank: 'BSI', no_rek: '1' }],
        luar: [{ id: 'LUAR-X1', pitem_id: 'PAX-1', tanggal: '2026-11-03', kategori: 'Gas', uraian: 'Gas dari menu Pengajuan', nominal: 2500000, penerima_id: 'W', pengajuan_id: 'PAX', nomor: 'BA-X', status: 'DISETUJUI' },
          { id: 'LUAR-T9', tanggal: '2026-11-03', kategori: 'Listrik', uraian: 'Token darurat', nominal: 300000, penerima_id: '', pengajuan_id: '', nomor: 'NB-9', status: 'TRANSAKSI' }],
        rencana: { versi: 1, setelan: { indeks: 100, batas: 100 }, hari: {}, items: [{ id: 'R1', tanggal: '2026-11-03', kategori: 'APD', uraian: 'Masker', nominal: 400000, rencana_riil: 380000, nota_url: 'https://drive.google.com/nota-r1', penerima_id: 'W' }] } } };
      if (a === 'getKategori') return { ok: true, data: { 'Operasional': ['Gas', 'Listrik', 'APD'] } };
      if (a === 'saveRencanaOps') return { ok: true, data: { versi: (p.data.versi || 0) + 1 } };
      if (a === 'createPengajuan') { L.aju.push(p); return { ok: true, data: { id: 'PA9', nomor: 'BA-9' } }; }
      if (a === 'batalkanItem') { L.batal = p; return { ok: true }; }
      return null; } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Rencana Ops');
    await page.waitForSelector('[aria-label="Matriks rencana operasional"]');
    assert(await page.isVisible('th:has-text("Gas")') && await page.isVisible('th:has-text("Listrik")'), 'pos di luar rencana tidak tampil di matriks');
    await page.waitForSelector('text=termasuk di luar rencana');
    // tombol WA per hari: pengajuan hari itu (termasuk yang sudah disetujui) bisa disalin, penanda hilang setelah disalin
    assert(/● WA/.test(await page.innerText('[aria-label="WA 2026-11-03"]')), 'penanda belum disalin di matriks tidak tampil');
    await page.click('[aria-label="WA 2026-11-03"]');
    const tw = await page.inputValue('.sheet textarea');
    assert(/BA-X/.test(tw) && /sudah disetujui/.test(tw) && /Gas dari menu Pengajuan/.test(tw), 'teks WA per hari salah: ' + tw);
    await page.click('.sheet button:has-text("Salin pesan")');
    await page.click('.sheet button:text-is("Tutup")');
    assert(!/●/.test(await page.innerText('[aria-label="WA 2026-11-03"]')), 'penanda tidak hilang setelah disalin');
    // 3 Nov: 2,5 jt + 0,3 jt di luar rencana + APD 0,4 jt = 3,2 jt > pagu 3 jt → boleh diajukan, tapi alasan wajib
    await page.click('button:has-text("Ajukan 1") >> nth=0');
    await page.waitForSelector('text=Melebihi pagu harian Rp 200.000');
    assert(await page.isDisabled('button:has-text("Ajukan dengan catatan")'), 'tanpa alasan, pengajuan melebihi pagu tetap bisa dikirim');
    await page.fill('[aria-label="Catatan untuk Yayasan"]', 'Stok masker habis, harus beli hari ini');
    await page.click('button:has-text("Ajukan dengan catatan")');
    await page.waitForSelector('text=Pengajuan BA-9 terkirim');
    const aj5 = globalThis.__ro5.aju[0];
    assert(aj5 && /^Melebihi pagu harian Rp 200\.000 \(pagu Rp 3\.000\.000, PM 1\.000\)\. Alasan: Stok masker habis/.test(aj5.items[0].catatan), 'catatan tidak terkirim: ' + JSON.stringify(aj5));
    assert(/Catatan:\* Melebihi pagu harian/.test(await page.inputValue('.sheet textarea')), 'catatan tidak ada di teks WA');
    await page.click('button:has-text("Tutup")');
    await page.click('[aria-label="Gas 2026-11-03"]');
    await page.waitForSelector('text=Diajukan di luar rencana');
    assert(!(await page.isEnabled('[aria-label="Nominal rencana"]')), 'baris di luar rencana bisa diubah di matriks');
    await page.click('text=Batalkan pengajuan baris ini');
    await page.click('text=Ya, batalkan');
    await page.waitForSelector('text=Pengajuan BA-X dibatalkan');
    assert(globalThis.__ro5.batal && globalThis.__ro5.batal.item_id === 'PAX-1', 'pembatalan baris luar salah');
    globalThis.__ro5 = null;
  });

  all &= await run('Setup: daftar relawan tetap bisa diatur kapan saja', { role: 'akuntan',
    override: (a, m, p) => a === 'getRelawanTetap' ? { ok: true, data: { rows: globalThis.__rt || [{ nama: 'Ani', tugas: 'Masak', hari: 1, upah: 100000, metode: 'Transfer', hadir: true }], sumber: globalThis.__rt ? 'tetap' : 'dari pembayaran terakhir' } }
      : a === 'saveRelawanTetap' ? (globalThis.__rt = p.rows, { ok: true, data: { jumlah: p.rows.length, perHari: 0 } }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Setup');
    await page.waitForSelector('text=1 relawan aktif · Rp 100.000 per hari');
    await page.waitForSelector('text=Masih dari pembayaran terakhir');
    await page.click('button:has-text("Atur")');
    await page.waitForSelector('text=Daftar relawan tetap (pengaturan gaji)');
    await page.click('button:has-text("Ubah detail")');
    await page.click('.sheet >> button:has-text("Tambah relawan") >> nth=-1');
    await page.fill('[aria-label="Nama 2"]', 'Budi');
    await page.fill('[aria-label="Tugas 2"]', 'Cuci');
    await page.locator('.sheet input[inputmode=numeric][placeholder="0"]').nth(1).fill('90000');
    await page.click('.sheet >> button:has-text("Simpan")');
    await page.waitForSelector('text=Daftar relawan tetap disimpan');
    assert(globalThis.__rt.length === 2 && globalThis.__rt[1].nama === 'Budi' && globalThis.__rt[1].upah === 90000, 'daftar tetap tidak tersimpan: ' + JSON.stringify(globalThis.__rt));
    await page.waitForSelector('text=2 relawan aktif · Rp 190.000 per hari');
    globalThis.__rt = null;
  });

  all &= await run('Data Penerima: Akuntan tambah kader + TTD digambar; Profil PIC ada TTD Kepala SPPG', { role: 'akuntan',
    override: (a, m, p) => a === 'getDataPenerima' ? { ok: true, data: { bisaUbah: true, rows: globalThis.__dp || [{ id: 'DP1', jenis: 'RELAWAN', nama: 'Siti', jabatan: 'Juru masak', lembaga: '', pm: 0, nominal: 150000, metode: 'Transfer', aktif: true, ada_ttd: true }] } }
      : a === 'saveDataPenerima' ? (globalThis.__dpSave = p, globalThis.__dp = [{ id: 'DP1', jenis: 'RELAWAN', nama: 'Siti', jabatan: 'Juru masak', lembaga: '', pm: 0, nominal: 150000, metode: 'Transfer', aktif: true, ada_ttd: true },
        { id: 'DP2', jenis: p.jenis, nama: p.nama, jabatan: '', lembaga: p.lembaga, pm: p.pm, nominal: p.nominal, metode: p.metode, aktif: true, ada_ttd: false }], { ok: true, data: { id: 'DP2' } })
      : a === 'getTtd' ? { ok: true, data: { ttd: null } }
      : a === 'saveTtd' ? ((globalThis.__ttdSave = globalThis.__ttdSave || []).push(p), { ok: true }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Data Penerima');
    await page.waitForSelector('text=✓ TTD tersimpan');
    await page.click('button:has-text("Kader Posyandu")');
    await page.waitForSelector('text=Belum ada data Kader Posyandu');
    await page.click('button:has-text("Tambah Kader Posyandu")');
    await page.fill('[aria-label="Nama"]', 'Bu Ani');
    await page.fill('[aria-label="Lembaga"]', 'Posyandu Melati');
    await page.fill('[aria-label="PM"]', '40');
    await page.fill('[aria-label="Nominal"]', '50000');
    await page.click('.sheet >> button:has-text("Simpan")');
    await page.waitForSelector('text=Tanda tangan Bu Ani');
    const d = globalThis.__dpSave;
    assert(d.jenis === 'KADER' && d.nama === 'Bu Ani' && d.lembaga === 'Posyandu Melati' && d.pm === 40 && d.nominal === 50000, 'data kader salah: ' + JSON.stringify(d));
    await page.click('.sheet >> button:has-text("Gambar tanda tangan")');
    const c = await page.locator('.sheet canvas').boundingBox();
    await page.mouse.move(c.x + 30, c.y + 40); await page.mouse.down(); await page.mouse.move(c.x + 150, c.y + 100, { steps: 8 }); await page.mouse.up();
    await page.click('.sheet >> button:has-text("Simpan tanda tangan")');
    await page.waitForSelector('text=Tanda tangan tersimpan');
    const t = globalThis.__ttdSave.pop();
    assert(t.untuk === 'penerima' && t.id === 'DP2' && /^data:image\/png/.test(t.fileData), 'TTD penerima salah sasaran: ' + JSON.stringify(Object.assign({}, t, { fileData: String(t.fileData).slice(0, 30) })));
    await page.click('.sheet button[aria-label="Tutup"]');
    await page.waitForSelector('text=1 penerima aktif belum punya tanda tangan');
    await page.click('nav:visible >> text=Profil');
    await page.waitForSelector('text=Tanda tangan saya');
    globalThis.__dp = null;
  });

  all &= await run('Kwitansi harian: pilih penerima, ubah PM, terbitkan → PDF terunduh (1 orang 1 halaman)', { role: 'akuntan',
    override: (a, m, p) => a === 'getKwitansiHarian' ? { ok: true, data: { sudahTerbit: 0, dariHonor: true, bisaUbah: true, rows: [
        { penerima_id: 'R1', jenis: 'RELAWAN', nama: 'Siti Aminah', jabatan: 'Juru masak', lembaga: '', pm: 0, nominal: 150000, ada_ttd: true, pilih: true, nomor: '' },
        { penerima_id: 'R2', jenis: 'RELAWAN', nama: 'Joko', jabatan: 'Distribusi', lembaga: '', pm: 0, nominal: 120000, ada_ttd: false, pilih: false, nomor: '' },
        { penerima_id: 'K1', jenis: 'KADER', nama: 'Bu Rina', jabatan: '', lembaga: 'Posyandu Mawar', pm: 35, nominal: 50000, ada_ttd: true, pilih: true, nomor: '' }] } }
      : a === 'terbitkanKwitansi' ? (globalThis.__kw = p, { ok: true, data: { tanggal: p.tanggal, dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'CPJ02', alamat: 'Jl. Raya 1' }, logo: null,
        akuntan: { nama: 'Wanda Azira Agustina, S.Ak', ttd: null }, kepala: { nama: 'Ners. Debbi Prasetiawan, S.Kep', nip: '', ttd: null },
        rows: p.rows.map((r, i) => ({ penerima_id: r.penerima_id, jenis: r.penerima_id[0] === 'K' ? 'KADER' : 'RELAWAN', nomor: r.penerima_id[0] === 'K' ? '01/BASTI/SPPG-CPJ02/XI/2026' : '001/TTUR/SPPG-CPJ02/XI/2026',
          nama: r.penerima_id === 'K1' ? 'Bu Rina' : 'Siti Aminah', jabatan: 'Juru masak', lembaga: 'Posyandu Mawar', pm: r.pm, nominal: r.nominal, keterangan: '', ttd: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' })) } }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Kwitansi');
    await page.waitForSelector('text=Relawan dicentang sesuai kehadiran');
    await page.waitForSelector('text=2 orang hadir');
    await page.fill('[aria-label="PM Bu Rina"]', '40');
    await page.check('[aria-label="Pilih Joko"]');
    await page.waitForSelector('text=3 orang hadir');
    await page.uncheck('[aria-label="Pilih Joko"]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Unduh PDF Kwitansi sekarang")')]);
    const k = globalThis.__kw;
    assert(k.rows.length === 2 && k.rows.find(r => r.penerima_id === 'K1').pm === 40 && k.rows.find(r => r.penerima_id === 'R1').nominal === 150000, 'kiriman salah: ' + JSON.stringify(k.rows));
    assert(/^Kwitansi_CPJ02_\d{4}-\d{2}-\d{2}\.pdf$/.test(dl.suggestedFilename()), 'nama file: ' + dl.suggestedFilename());
    const f = (process.env.SHOT || require('os').tmpdir()) + '/kwitansi.pdf'; await dl.saveAs(f);
    const isi = fs.readFileSync(f, 'latin1');
    assert((isi.match(/\/Type \/Page\b/g) || []).length === 2, 'harus 2 halaman');
    assert(/DCTDecode/.test(isi), 'gambar TTD harus diperkecil ke JPEG di PDF');
    await page.waitForSelector('text=2 kwitansi diunduh & tertaut ke LPDH — belum ada: akuntan, Kepala SPPG');
    const up = srv.log.posts.filter(x => x.action === 'simpanKwitansiFile');
    assert(up.length === 2 && up.map(x => x.params.jenis).sort().join() === 'KADER,RELAWAN' && up.every(x => (x.params.fileData || '').startsWith('JVBER')), 'PDF per jenis harus disimpan ke Drive: ' + up.map(x => x.params.jenis));
    globalThis.__kw = null;
  });

  all &= await run('Kwitansi per periode: hitung 1 hari insentif × hari efektif (5 hari), TTD basah penerima & TTD otomatis Akuntan+KSPPG, tidak menyentuh LPDH', { role: 'akuntan',
    override: (a) => a === 'getKwitansiHarian' ? { ok: true, data: { sudahTerbit: 0, dariHonor: false, bisaUbah: true, rows: [] } }
      : a === 'getDataPenerima' ? { ok: true, data: { rows: [
          { id: 'R1', jenis: 'RELAWAN', nama: 'Siti Aminah', jabatan: 'Juru masak', lembaga: '', pm: 0, nominal: 150000, aktif: true, ada_ttd: true },
          { id: 'PS1', jenis: 'PIC_SEKOLAH', nama: 'Pak Hendra', jabatan: '', lembaga: 'SDN 1 Cibodas', pm: 120, nominal: 60000, aktif: true, ada_ttd: true },
          { id: 'K1', jenis: 'KADER', nama: 'Bu Rina', jabatan: '', lembaga: 'Posyandu Mawar', pm: 35, nominal: 50000, aktif: true, ada_ttd: true }] } }
      : a === 'getTtdPengesahan' ? { ok: true, data: {
          pengawas: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
          kepala: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' } }
      : a === 'getIdentitasLPDH' ? { ok: true, data: { pengawas_nama: 'Wanda Azira, S.Ak', kepala_nama: 'Ners. Debbi, S.Kep', kepala_nip: '19900101' } }
      : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Kwitansi');
    await page.click('button:has-text("Kwitansi Per Periode (TTD Basah)")');
    await page.waitForSelector('text=Kwitansi 1 Periode (TTD Basah Penerima)');
    // Klik pintasan 5 hari efektif beroperasi → otomatis mengalikan tarif 1 hari × 5 hari untuk Relawan, PIC Sekolah, dan Kader Posyandu
    await page.click('button:has-text("5 hari")');
    await page.waitForSelector('text=3 kwitansi periode (5 hari efektif)');
    // Total: (150.000 + 60.000 + 50.000) × 5 hari = 1.300.000
    await page.waitForSelector('text=Rp 1.300.000');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Unduh PDF Kwitansi 1 Periode (TTD Basah Penerima)")')]);
    assert(/^Kwitansi_Periode_2_S1\.pdf$/.test(dl.suggestedFilename()), 'nama file salah: ' + dl.suggestedFilename());
    const f = (process.env.SHOT || require('os').tmpdir()) + '/kwitansi_periode.pdf'; await dl.saveAs(f);
    const isi = fs.readFileSync(f, 'latin1');
    assert((isi.match(/\/Type \/Page\b/g) || []).length === 3, 'harus 3 halaman (Relawan, PIC Sekolah, Kader Posyandu)');
    assert(isi.includes('5 \\(lima\\) hari efektif'), 'PDF harus mencantumkan 5 (lima) hari efektif');
    assert(isi.includes('750.000') && isi.includes('300.000') && isi.includes('250.000'), 'PDF harus memuat hasil kali 1 hari insentif × 5 hari');
    assert(isi.includes('Wanda Azira, S.Ak') && isi.includes('Ners. Debbi, S.Kep'), 'PDF harus memuat nama Akuntan & Kepala SPPG');
    assert(/DCTDecode/.test(isi), 'TTD Akuntan & Kepala SPPG tetap ditempel otomatis di PDF');
    // Pastikan tidak memanggil terbitkanKwitansi atau simpanKwitansiFile agar LPDH harian tidak terganggu
    assert(!srv.log.posts.some(x => x.action === 'terbitkanKwitansi' || x.action === 'simpanKwitansiFile'), 'Kwitansi per periode tidak boleh mengubah data LPDH harian');
  });

  all &= await run('LPDH: unduh membuat dulu kwitansi bertanda tangan yang belum ada, link-nya masuk Excel', { role: 'pic',
    override: (a, m, p) => a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: { id_sppg: '32.04.01.0001' }, tanggal: p.tanggal,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 7000000,
        transaksi: [{ id: 'T6', tanggal: p.tanggal, no_bukti: 'K-6', jenis: 'Operasional', kategori: 'Insentif Kader Posyandu', uraian: 'Insentif kader', sumber: 'VA', riil: 50000, bukti_url: 'https://drive.google.com/bukti-transfer' },
          { id: 'T8', tanggal: p.tanggal, no_bukti: 'INS-8', jenis: 'Fasilitas SPPG', kategori: 'Sewa Gedung', uraian: 'Sewa gedung', sumber: 'VA', riil: 300000, bukti_url: 'https://drive.google.com/kuitansi-lama', insentif: { ttd_otomatis: true } }],
        topups: [], komponen: { awal: [5000000, 1500000, 500000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] },
        kwitansi: globalThis.__kwf || {}, kwitansiNomor: { PIC_SEKOLAH: [], KADER: ['01/BASTI/SPPG-S1/X/2026'] } } }
      : a === 'getKwitansiPerlu' ? { ok: true, data: { perlu: globalThis.__kwf ? [] : ['KADER', 'INSENTIF'] } }
      : a === 'getKwitansiCetak' ? { ok: true, data: { tanggal: p.tanggal, dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, logo: null,
        akuntan: { nama: 'Wanda', ttd: null }, kepala: { nama: 'Debbi', nip: '', ttd: null }, pengawas: { nama: 'Wanda', ttd: null }, pic: { nama: 'Pemilik', ttd: null },
        rows: [{ penerima_id: 'K1', jenis: 'KADER', nomor: '01/BASTI/SPPG-S1/X/2026', nama: 'Bu Rina', jabatan: '', lembaga: 'Posyandu Mawar', pm: 35, nominal: 50000, keterangan: '', ttd: null }],
        insentif: [{ id: 'T8', tanggal: p.tanggal, no_bukti: 'INS-8', nominal: 300000, uraian: 'Sewa gedung', kategori: 'Sewa Gedung', penerima: 'Pemilik', bank: 'BRI', no_rek: '1', ref: '' }], perlu: ['KADER', 'INSENTIF'] } }
      : a === 'simpanKwitansiFile' ? ((globalThis.__kwf = globalThis.__kwf || {})[p.jenis] = 'https://drive.google.com/kw-' + p.jenis, { ok: true, data: { url: globalThis.__kwf[p.jenis] } }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.waitForSelector('text=Kuitansi bertanda tangan dibuat otomatis saat LPDH diunduh');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Unduh LPDH')]);
    const up = srv.log.posts.filter(x => x.action === 'simpanKwitansiFile').map(x => x.params.jenis).sort().join();
    const cetak = srv.log.urls.concat(srv.log.posts.map(x => JSON.stringify(x.params))).find(u => /getKwitansiCetak/.test(u)) || '';
    assert(/KADER(%2C|,)INSENTIF/.test(cetak), 'cetak ulang harus meminta jenis yang perlu saja: ' + cetak.slice(0, 200));
    assert(up === 'INSENTIF,KADER', 'kwitansi yang diminta LPDH harus dibuat & disimpan dulu: ' + up);
    const nLpdh = srv.log.urls.filter(u => /action=getDataLPDH/.test(u)).length;
    assert(nLpdh === 1, 'unduh LPDH tidak boleh memanggil ulang getDataLPDH setelah kwitansi dibuat (dipanggil ' + nLpdh + 'x)');
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(await dl.path());
    const v = (s, a) => wb.getWorksheet(s).getCell(a).value;
    assert(v('C_Operasional', 'J8') === 'https://drive.google.com/kw-KADER', 'link kader harus kwitansi BASTI bertanda tangan: ' + v('C_Operasional', 'J8'));
    assert(v('C_Operasional', 'I8') === '01/BASTI/SPPG-S1/X/2026', 'No. Bukti kader harus nomor BASTI: ' + v('C_Operasional', 'I8'));
    assert(v('D_Insentif', 'C26') === 'https://drive.google.com/kw-INSENTIF' && v('D_Insentif', 'C25') === 'Ya', 'link insentif harus kuitansi bertanda tangan: ' + v('D_Insentif', 'C26'));
    globalThis.__kwf = null;
  });

  all &= await run('Tugas Harian PIC: daftar tugas & isi porsi PM per sekolah dari tabel POP', { role: 'pic',
    override: (a, m, p) => a === 'getTugasHarian' ? { ok: true, data: { tanggal: p.tanggal, bisaSetuju: true,
        persetujuan: { baris: 3, nominal: 750000, tanggal: ['2026-10-30'] }, porsi: globalThis.__ph ? { ada: true, sekolah: 3, total: 878, syarat: true } : { ada: false, sekolah: 0, total: 0, syarat: false },
        penerima: { aktif: { RELAWAN: 40, PIC_SEKOLAH: 11, KADER: 3 }, tanpaTtd: { RELAWAN: 2, PIC_SEKOLAH: 0, KADER: 0 } },
        kwitansi: { terbit: { RELAWAN: 38, PIC_SEKOLAH: 11, KADER: 3 }, nilai: { RELAWAN: 4295000, PIC_SEKOLAH: 280000, KADER: 250000 }, honor: 4295000 },
        ttd: { kepala: false, pic: true, akuntan: true }, lpdh: { transaksi: 12, kwitansiPerlu: ['RELAWAN'] } } }
      : a === 'getHarianLPDH' ? { ok: true, data: { data: null, sumber: 'baru' } }
      : a === 'saveHarianLPDH' ? (globalThis.__ph = p.data, { ok: true }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('text=Pastikan porsi PM di POP');   // PIC langsung mendarat di Tugas Harian
    await page.waitForSelector('text=3 baris menunggu persetujuan');
    await page.waitForSelector('text=38 dari 40 relawan aktif hadir');
    await page.waitForSelector('text=Belum ada: Kepala SPPG, 2 penerima aktif');
    if (process.env.SHOT) { await page.waitForTimeout(600); await page.screenshot({ path: process.env.SHOT + '/tugas.png' }); }
    await page.click('button:has-text("Isi porsi")');
    await page.click('.sheet >> button:has-text("Tempel tabel POP")');
    await page.fill('[aria-label="Tempel tabel POP"]', 'NAMA SEKOLAH\tPORSI BESAR\tPORSI KECIL\nSDN CAGAK\t235\t228\nTK IT AISYAH\t9\t37\nB3 RW 01\t41\t61\nUji Organoleptik\t5\t5');
    await page.waitForSelector('text=3 sekolah terbaca · organoleptik 10');
    await page.click('.sheet >> button:has-text("Masukkan")');
    assert((await page.inputValue('[aria-label="Jenjang 1"]')) === 'SD' && (await page.inputValue('[aria-label="Jenjang 2"]')) === 'PAUD' && (await page.inputValue('[aria-label="Jenjang 3"]')) === 'B3_HAMIL', 'jenjang tidak tertebak');
    assert((await page.textContent('[aria-label="KS-02 didistribusikan"]')).trim() === '228' && (await page.textContent('[aria-label="KS-03 didistribusikan"]')).trim() === '235'
      && (await page.textContent('[aria-label="PTK didistribusikan"]')).trim() === '9' && (await page.textContent('[aria-label="KS-09 didistribusikan"]')).trim() === '61', 'konversi ke kelompok salah');
    assert((await page.textContent('[aria-label="Total diproduksi"]')).trim() === '621', 'total produksi = 611 porsi + 10 organoleptik');
    if (process.env.SHOT) { await page.waitForTimeout(600); await page.screenshot({ path: process.env.SHOT + '/porsi.png' }); }
    await page.fill('[aria-label="KS-02 tidak"]', '3');
    await page.selectOption('[aria-label="KS-02 alasan"]', 'PM tidak hadir');
    await page.click('.sheet >> button:has-text("Simpan")');
    await page.waitForSelector('text=Porsi PM disimpan');
    const h = globalThis.__ph, k2 = h.pm.find(x => x.kode === 'KS-02');
    assert(h.sekolah.length === 3 && h.sekolah[0].besar === '235' && k2.distribusi === 228 && k2.diterima === 225 && k2.tidak === 3 && h.produksi.total === 621 && String(h.produksi.organoleptik) === '10',
      'data porsi terkirim salah: ' + JSON.stringify({ k2, total: h.produksi.total }));
    await page.waitForSelector('text=3 sekolah/penerima · 878 porsi');   // daftar tugas dimuat ulang
    await page.click('button:has-text("Buka Persetujuan")');
    await page.waitForSelector('nav:visible >> button:has-text("Persetujuan")');
    globalThis.__ph = null;
  });

  all &= await run('LPDH: saldo VA tersimpan tidak sinkron dengan transaksi → peringatan & konfirmasi sebelum unduh', { role: 'akuntan',
    override: (a, m, p) => a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: { id_sppg: '32.04.01.0001' }, tanggal: p.tanggal,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 287633700, topups: [],
        transaksi: [{ id: 'T1', tanggal: p.tanggal, no_bukti: 'NB-1', jenis: 'Operasional', kategori: 'BBM Operasional Kendaraan', uraian: 'BBM', sumber: 'VA', riil: 37715950, bukti_url: 'https://x' }],
        komponen: { awal: [169101748, 70333249, 48198703], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] },
        saldoRekening: { saldo_va: 249351250, penjelasan: '' } } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.waitForSelector('[aria-label="Saldo tidak sinkron"] >> text=selisih Rp 566.500');
    await page.click('text=Unduh LPDH');
    await page.waitForSelector('.sheet >> text=Saldo VA tidak sinkron');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet >> button:has-text("Tetap unduh")')]);
    assert(/\.xlsx$/.test(dl.suggestedFilename()), 'LPDH tetap bisa diunduh setelah konfirmasi');
  });

  all &= await run('LPDH: lembar pengesahan PDF bertanda tangan tiga pihak', { role: 'pic',
    override: (a, m, p) => a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG BANDUNG PACET CIPEUJEUH 02', kode: 'CPJ02' },
        identitas: { id_sppg: 'BNDOZFPK', kabupaten: 'KABUPATEN BANDUNG', provinsi: 'JAWA BARAT', yayasan: 'YAYASAN INSAN SINERGI CENDIKIA', pengawas_nama: 'Wanda Azira Agustina, S.Ak', pengawas_nik: '3204294108000007',
          kepala_nama: 'Ners. Debbi Prasetiawan, S.Kep', kepala_nip: '198909272026211002', wakil_nama: 'Eri Yusron', wakil_nik: '3204300604950011', bast_folder: 'https://drive.google.com/bast' }, tanggal: p.tanggal,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 287633700, topups: [],
        transaksi: [{ id: 'T1', tanggal: p.tanggal, no_bukti: 'NB-1', jenis: 'Bahan Baku', kategori: 'Semua Kategori', uraian: 'Beras', sumber: 'VA', riil: 25484700, bukti_url: 'https://x' },
          { id: 'T2', tanggal: p.tanggal, no_bukti: 'NB-2', jenis: 'Operasional', kategori: 'Listrik', uraian: 'Listrik', sumber: 'VA', riil: 7111250, bukti_url: 'https://y' }],
        komponen: { awal: [169101748, 70333249, 48198703], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] },
        harian: { pm: [{ kode: 'KS-02', target: 2560, distribusi: 2560, diterima: 2560, tidak: 0 }], produksi: {}, syarat: {} } } }
      : a === 'getTtdPengesahan' ? { ok: true, data: { pengawas: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', kepala: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', wakil: null } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Lembar Pengesahan (PDF bertanda tangan)')]);
    assert(/^BNDOZFPK_SPPG BANDUNG PACET CIPEUJEUH 02_LPDH_\d{8}_Pengesahan\.pdf$/.test(dl.suggestedFilename()), 'nama file: ' + dl.suggestedFilename());
    const f = (process.env.SHOT || require('os').tmpdir()) + '/pengesahan.pdf'; await dl.saveAs(f);
    const isi = fs.readFileSync(f, 'latin1');
    assert(/DCTDecode/.test(isi) && (isi.match(/\/Type \/Page\b/g) || []).length === 1, 'PDF 1 halaman dengan gambar TTD');
    await page.waitForSelector('text=belum ada TTD: Perwakilan Mitra/Yayasan');
  });

  all &= await run('HP (iOS): navigasi bawah & header menempel ke area terlihat saat viewport bergeser', { role: 'admin' }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    const ukur = () => page.evaluate(() => ({ geser: document.documentElement.classList.contains('vv-geser'),
      navBawah: Math.round(document.getElementById('nav-bawah').getBoundingClientRect().bottom), headAtas: Math.round(document.querySelector('header').getBoundingClientRect().top) }));
    const pasang = (vv) => page.evaluate(async (vv) => { window.visualViewport = Object.assign({ scale: 1, addEventListener() {} }, vv); window.__vvAtur();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }, vv);
    let u = await ukur();
    assert(!u.geser && u.navBawah === 900 && u.headAtas === 0, 'kondisi normal salah: ' + JSON.stringify(u));
    // bug iOS: area terlihat tertinggal 165px di bawah viewport tata letak (keyboard sudah tertutup)
    await pasang({ offsetTop: 165, height: 900 });
    u = await ukur();
    assert(u.geser && u.navBawah === 1065 && u.headAtas === 165, 'koreksi geser salah: ' + JSON.stringify(u));
    await page.evaluate(() => window.__vvAtur());   // ukur ulang saat koreksi terpasang → tetap stabil
    await page.waitForTimeout(50);
    u = await ukur();
    assert(u.navBawah === 1065, 'koreksi tidak stabil: ' + JSON.stringify(u));
    // toolbar browser mengecil tapi posisi fixed tertinggal: hanya navigasi bawah yang turun
    await pasang({ offsetTop: 0, height: 1000 });
    u = await ukur();
    assert(u.geser && u.navBawah === 1000 && u.headAtas === 0, 'koreksi toolbar salah: ' + JSON.stringify(u));
    // kembali normal → kelas dilepas
    await pasang({ offsetTop: 0, height: 900 });
    u = await ukur();
    assert(!u.geser && u.navBawah === 900, 'koreksi tidak dilepas: ' + JSON.stringify(u));
    // sedang mengetik (keyboard terbuka) → jangan geser apa pun
    await page.evaluate(() => { const i = document.createElement('input'); i.id = 'uji-ketik'; document.querySelector('main').prepend(i); i.focus(); });
    await pasang({ offsetTop: 165, height: 600 });
    u = await ukur();
    assert(!u.geser, 'saat mengetik tidak boleh digeser: ' + JSON.stringify(u));
    // zoom (cubit) → jangan geser
    await page.evaluate(() => { document.getElementById('uji-ketik').remove(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
    await pasang({ offsetTop: 165, height: 450, scale: 2 });
    u = await ukur();
    assert(!u.geser, 'saat zoom tidak boleh digeser: ' + JSON.stringify(u));
  });

  all &= await run('Realisasi Massal (admin): unggah mutasi, simulasi, konfirmasi jumlah, eksekusi', { role: 'admin',
    override: (a, m, p) => a === 'realisasiMassal' ? (p.eksekusi ? (globalThis.__rm = p, { ok: true, data: { simulasi: false, dibuat: 204, ditautkanUlang: 0, nominal: 399884755, perPeriode: [], saldo: [{ periode_no: 9, saldo_sekarang: 563283290, saldo_sesudah: 261035035 }] } })
        : (globalThis.__rmSim = p, { ok: true, data: { simulasi: true, jumlah: 204, nominal: 399884755, sudahTertaut: 0, dilewati: 0, alasanLewat: [], bankVA: 'BNI', admin: 546000, nAdmin: 84,
          mutasi: { dari: '2026-10-26', sampai: '2026-11-01', debit: 2, tanpaMutasi: [{ id: 'x1', tanggal: '2026-10-28', uraian: 'Ayam potong', nominal: 80000, penerima: 'Toko Ayam', bank: 'BRI', rek: '111' }], nTanpaMutasi: 1, nilaiTanpaMutasi: 80000,
            rekBeda: [], nRekBeda: 0, diluarMutasi: 0, nilaiDiluar: 0, sisaDebit: [{ tgl: '2026-10-27', nom: 5000000, fee: 6500, rek: '999', ket: 'GAJI PLOG' }], nSisaDebit: 1, sisaNominal: 5006500, saldoAkhirBank: 2193500 },
          cekSaldo: { tanggal: '2026-11-01', periode_no: 9, aplikasi: 1193500, bank: 2193500, selisih: -1000000 },
          perPeriode: [{ periode_no: 9, status: 'DITUTUP', baris: 164, nominal: 302248255, jenis: { 'Bahan Baku': 184787115 }, dari: '2026-10-25', sampai: '2026-11-07' }, { periode_no: 10, status: 'AKTIF', baris: 40, nominal: 97636500, jenis: { Operasional: 26142500 }, dari: '2026-11-09', sampai: '2026-11-13' }],
          saldo: [{ periode_no: 9, saldo_sekarang: 563283290, saldo_sesudah: 261035035 }], contoh: [{ tanggal: '2026-10-25', no_bukti: 'MKS01-20261025-001', jenis: 'Bahan Baku', kategori: 'Semua Kategori', uraian: 'Beras', nominal: 2560000 }] } }))
      : a === 'getDapur' ? { ok: true, data: [{ id: 'D2', nama: 'SPPG Mekarsari', kode: 'MKS01' }] } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Realisasi Massal');
    await page.click('button:has-text("Cocokkan mutasi BNI (PDF)")');
    await page.selectOption('[aria-label="Dapur realisasi massal"]', 'D2');
    await page.check('[aria-label="Sertakan periode ditutup"]');
    assert(await page.isDisabled('button:has-text("Simulasi")'), 'simulasi harus terkunci sebelum mutasi diunggah');
    await page.setInputFiles('[aria-label="File mutasi"]', { name: 'mutasi.pdf', mimeType: 'application/pdf', buffer: pdfMutasiSintetis() });
    await page.waitForSelector('[aria-label="Ringkasan mutasi"] >> text=4 baris mutasi', { timeout: 20000 });
    const rk = await page.textContent('[aria-label="Ringkasan mutasi"]');
    assert(/26-10-2026 s\.d\. 01-11-2026/.test(rk) && /2 transfer keluar/.test(rk) && /1 dana masuk \(Rp 1\.000\.000\)/.test(rk) && /Rp 2\.000\.000 → Rp 2\.193\.500/.test(rk) && /bersambung ✓/.test(rk), 'ringkasan mutasi salah: ' + rk);
    await page.click('button:has-text("Simulasi")');
    await page.waitForSelector('text=204 baris akan direalisasi');
    const ms = globalThis.__rmSim.mutasi;
    assert(ms && ms.debit.length === 2 && ms.saldoAkhir === 2193500 && ms.saldoAwal === 2000000 && ms.dari === '2026-10-26' && ms.sampai === '2026-11-01', 'mutasi terkirim salah: ' + JSON.stringify(ms));
    const tk = ms.debit.find(x => x.ref === '100001');
    assert(tk && tk.nom === 500000 && tk.rek === '1234567890' && tk.fee === 6500 && tk.tgl === '2026-10-26', 'transfer + admin dari PDF salah: ' + JSON.stringify(ms.debit));
    assert(ms.debit.find(x => x.ref === '100002').rek === '9876543210', 'rekening di baris lanjutan tidak terbaca');
    await page.waitForSelector('[aria-label="Cek saldo mutasi"] >> text=selisih Rp -1.000.000');
    await page.click('button:has-text("Pengajuan tanpa transfer di mutasi")');
    await page.waitForSelector('text=Ayam potong · Rp 80.000 · Toko Ayam (BRI)');
    await page.click('button:has-text("Transfer di mutasi tanpa pengajuan")');
    await page.waitForSelector('text=Rp 5.000.000 + admin Rp 6.500 · GAJI PLOG');
    await page.waitForSelector('text=Periode 9 (ditutup)');
    await page.waitForSelector('text=+ biaya admin Rp 546.000 (potongan nyata di mutasi, 84 transfer)');
    assert(await page.isDisabled('button:has-text("Realisasikan sekarang")'), 'tombol eksekusi harus terkunci sebelum jumlah diketik');
    await page.fill('[aria-label="Ketik jumlah baris untuk konfirmasi"]', '203');
    assert(await page.isDisabled('button:has-text("Realisasikan sekarang")'), 'jumlah salah → tetap terkunci');
    await page.fill('[aria-label="Ketik jumlah baris untuk konfirmasi"]', '204');
    await page.click('button:has-text("Realisasikan sekarang")');
    await page.waitForSelector('text=Selesai: 204 transaksi dibuat');
    const p = globalThis.__rm;
    assert(p.dapur === 'D2' && p.eksekusi === true && p.jumlah_konfirmasi === 204 && p.sertakan_tutup === true && p.mutasi && p.mutasi.debit.length === 2, 'kiriman eksekusi salah: ' + JSON.stringify(p).slice(0, 300));
    globalThis.__rm = null; globalThis.__rmSim = null;
  });

  all &= await run('Realisasi Massal (admin): mode langsung (tunggakan lama semua dapur tanpa mutasi)', { role: 'admin',
    override: (a, m, p) => a === 'realisasiMassal' ? (p.eksekusi ? (globalThis.__rmd = p, { ok: true, data: { simulasi: false, tanpaMutasi: true, dibuat: 12, ditautkanUlang: 0, nominal: 5400000, admin: 19500, nAdmin: 3, perPeriode: [], saldo: [{ dapur_id: 'D1', dapur_nama: 'SPPG Satu', periode_no: 2, saldo_sekarang: 7000000, saldo_sesudah: 4000000 }] } })
        : (globalThis.__rmdSim = p, { ok: true, data: { simulasi: true, tanpaMutasi: true, jumlah: 12, nominal: 5400000, sudahTertaut: 0, dilewati: 0, alasanLewat: [], bankVA: '', admin: 19500, nAdmin: 3, mutasi: null, cekSaldo: null,
          perPeriode: [{ dapur_id: 'D1', dapur_nama: 'SPPG Satu', periode_no: 2, status: 'AKTIF', baris: 7, nominal: 3000000, jenis: { 'Bahan Baku': 3000000 }, dari: '2026-10-10', sampai: '2026-10-20' },
                       { dapur_id: 'D2', dapur_nama: 'SPPG Dua', periode_no: 3, status: 'AKTIF', baris: 5, nominal: 2400000, jenis: { Operasional: 2400000 }, dari: '2026-10-12', sampai: '2026-10-22' }],
          saldo: [{ dapur_id: 'D1', dapur_nama: 'SPPG Satu', periode_no: 2, saldo_sekarang: 7000000, saldo_sesudah: 4000000 }],
          contoh: [{ dapur_id: 'D1', dapur_nama: 'SPPG Satu', tanggal: '2026-10-10', no_bukti: 'S1-20261010-001', jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'Beras 50 kg', nominal: 500000 }] } }))
      : null }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Realisasi Massal');
    // Default sudah mode langsung & Semua dapur, tombol Simulasi langsung aktif tanpa unggah PDF
    assert((await page.inputValue('[aria-label="Dapur realisasi massal"]')) === 'ALL', 'default dapur mode langsung harus ALL');
    assert(await page.isChecked('[aria-label="Hitung biaya admin otomatis"]'), 'hitung biaya admin otomatis default harus tercentang');
    assert(!(await page.isDisabled('button:has-text("Simulasi")')), 'tombol Simulasi mode langsung harus langsung aktif tanpa mutasi');
    await page.click('button:has-text("Simulasi")');
    await page.waitForSelector('text=12 baris akan direalisasi');
    await page.waitForSelector('text=SPPG Satu · Periode 2');
    await page.waitForSelector('text=SPPG Dua · Periode 3');
    assert(globalThis.__rmdSim && globalThis.__rmdSim.dapur === 'ALL' && globalThis.__rmdSim.tanpa_mutasi === true && globalThis.__rmdSim.catat_admin === true,
      'payload simulasi mode langsung salah: ' + JSON.stringify(globalThis.__rmdSim));
    await page.fill('[aria-label="Ketik jumlah baris untuk konfirmasi"]', '12');
    await page.click('button:has-text("Realisasikan sekarang")');
    await page.waitForSelector('text=Selesai: 12 transaksi dibuat');
    const p = globalThis.__rmd;
    assert(p && p.dapur === 'ALL' && p.tanpa_mutasi === true && p.catat_admin === true && p.eksekusi === true && p.jumlah_konfirmasi === 12,
      'payload eksekusi mode langsung salah: ' + JSON.stringify(p));
    globalThis.__rmd = null; globalThis.__rmdSim = null;
  });

  all &= await run('Relawan: daftar kosong bisa diisi (tombol tidak tertutup) & tempel dari Excel', { role: 'akuntan',
    override: (a, m, p) => a === 'getRelawanBayar' ? { ok: true, data: { rows: [], sumber: 'baru', total: 6240000 } }
      : a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: {}, tanggal: p.tanggal, harian: null,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 9000000, topups: [],
        transaksi: [{ id: 'TH', tanggal: p.tanggal, no_bukti: 'HN-4', jenis: 'Operasional', kategori: 'Gaji/honor relawan pekerja SPPG', uraian: 'Pembayaran Honor/Gaji Relawan 4 November', sumber: 'VA', riil: 6240000, bukti_url: 'https://x', relawan: null }],
        komponen: { awal: [6000000, 2000000, 1000000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] } } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.click('button:has-text("Isi") >> nth=-1');
    await page.waitForSelector('text=Belum ada relawan');
    if (process.env.SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: process.env.SHOT + '/relawan-kosong.png' }); }
    await page.click('.sheet button:has-text("Tambah relawan")', { timeout: 5000 });   // gagal bila tertutup elemen lain
    assert(await page.isVisible('[aria-label="Nama 1"]'), 'baris relawan tidak muncul setelah Tambah');
    await page.click('.sheet button:has-text("Tempel daftar")');
    const baris = Array.from({ length: 52 }, (_, i) => 'Relawan ' + (i + 1) + '\tJuru masak\t1\t120.000').join('\n');
    await page.fill('[aria-label="Tempel daftar relawan"]', 'Nama\tTugas\tHari\tUpah\n' + baris);
    await page.waitForSelector('text=52 relawan terbaca');
    await page.click('.sheet button:has-text("Masukkan")');
    await page.waitForSelector('text=52 relawan dibayar · total');
    assert(!(await page.isVisible('text=harus sama sebelum disimpan')), 'total 52 × 120.000 seharusnya pas dengan transaksi');
    await page.click('.sheet >> text=Simpan');
    await page.waitForSelector('text=Daftar relawan disimpan');
    assert(srv.log.relawan.length === 52 && srv.log.relawan[51].nama === 'Relawan 52' && srv.log.relawan[0].upah === 120000, 'daftar tempel terkirim salah');
  });

  all &= await run('Relawan: daftar tersalin, tinggal hapus centang yang tidak hadir', { role: 'pic',
    override: (a, m, p) => a === 'getRelawanBayar' ? { ok: true, data: { rows: [{ nama: 'Ani', tugas: 'Masak', hari: 1, upah: 120000, metode: 'Transfer', hadir: true },
        { nama: 'Budi', tugas: 'Supir', hari: 1, upah: 120000, metode: 'Transfer', hadir: true }, { nama: 'Cici', tugas: 'Cuci', hari: 1, upah: 120000, metode: 'Transfer', hadir: true }], sumber: 'disalin dari daftar terakhir', total: 240000 } }
      : a === 'getDataLPDH' ? { ok: true, data: { dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: {}, tanggal: p.tanggal, harian: null,
        periode: { id: 'P2', periode_no: 2, tanggal_mulai: '2026-10-01', tanggal_akhir: '2026-10-31', status: 'AKTIF' }, saldoAwal: 9000000, topups: [],
        transaksi: [{ id: 'TH', tanggal: p.tanggal, no_bukti: 'HN-5', jenis: 'Operasional', kategori: 'Gaji/honor relawan pekerja SPPG', uraian: 'Honor 5 Nov', sumber: 'VA', riil: 240000, bukti_url: 'https://x', relawan: null }],
        komponen: { awal: [6000000, 2000000, 1000000], topups: [], geser: [], nama: ['Bahan Baku', 'Operasional', 'Insentif'] } } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=LPDH Harian');
    await page.click('button:has-text("Isi") >> nth=-1');
    await page.waitForSelector('text=3 hadir dari 3');
    await page.waitForSelector('text=harus sama sebelum disimpan');
    await page.uncheck('[aria-label="Hadir Budi"]');
    await page.waitForSelector('text=2 hadir dari 3');
    await page.waitForSelector('text=harus sama sebelum disimpan', { state: 'detached' });
    if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: process.env.SHOT + '/relawan-ceklis.png' }); }
    await page.click('.sheet >> text=Simpan');
    await page.waitForSelector('text=Daftar relawan disimpan');
    assert(srv.log.relawan.length === 3 && srv.log.relawan.find(x => x.nama === 'Budi').hadir === false && srv.log.relawan.filter(x => x.hadir).length === 2, 'daftar lengkap + tanda hadir tidak terkirim benar: ' + JSON.stringify(srv.log.relawan));
  });

  all &= await run('Setup: kartu sinkron saldo + form periode', { role: 'akuntan' }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Setup').catch(async () => { await page.click('nav:visible >> text=Setup'); });
    await page.waitForSelector('text=Sinkron saldo dengan periode sebelumnya');
    const txt = await page.innerText('body');
    assert(/Saldo akhir Periode 1/.test(txt) && txt.includes('Rp 8.000.000'), 'saldo akhir P1 harus Rp 8.000.000 (10jt+1jt-3jt)');
    assert(txt.includes('Rp 7.000.000') && /Selisih/.test(txt), 'saldo awal P2 / selisih tidak tampil');
    assert(txt.includes('1.000.000'), 'selisih 1.000.000 tidak tampil');
    await page.click('text=Samakan dengan saldo akhir Periode 1');
    await page.waitForSelector('text=Alasan perubahan saldo awal *');
    const v = await page.inputValue('input[placeholder="0"] >> nth=1').catch(() => '');
    const modal = await page.innerText('.sheet');
    assert(modal.includes('Saldo akhir Periode 1'), 'info carry tidak tampil di form');
    const vals = await page.$$eval('.sheet input[inputmode=numeric]', els => els.map(e => e.value));
    assert(vals[0] === '8.000.000', 'saldo VA prefill harus 8.000.000, dapat: ' + vals.join(','));
  });

  all &= await run('Dashboard akuntan: banner selisih + "Sudah sesuai" menyembunyikan', { role: 'akuntan' }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('text=tidak sama dengan saldo akhir Periode 1');
    await page.click('text=Sudah sesuai');
    await page.waitForFunction(() => !document.body.innerText.includes('tidak sama dengan saldo akhir Periode 1'));
  });

  const form = async (page, existing) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Buat pengajuan")');
    await page.selectOption('.rounded-lg select >> nth=0', 'Bahan Baku');
    await isiBahanBaku(page, 'Beras 50 kg', 50, 12000);
    await page.selectOption('select >> nth=-1', 'pn1');
    await page.click('text=Kirim untuk persetujuan');
    await page.click('.sheet button:text-is("Kirim")');
  };
  const today = new Date(JAM_UJI); const pad = n => (n < 10 ? '0' : '') + n;
  const tgl = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());

  all &= await run('Pengajuan: kiriman identik tertangkap sebagai duplikat', { role: 'akuntan', existing: true, tanggal: tgl }, async (page, srv) => {
    await form(page);
    await page.waitForSelector('text=Kemungkinan pengajuan ganda');
    assert(srv.log.createCount === 0, 'pengajuan terkirim padahal duplikat');
    await page.click('.sheet button:text-is("Tetap kirim")');
    await page.waitForFunction(() => document.body.innerText.includes('terkirim untuk persetujuan'));
    assert(srv.log.createCount === 1, 'Tetap kirim harus mengirim tepat 1x');
    assert(srv.log.posts.find(p => p.action === 'createPengajuan').params.request_id, 'request_id tidak terkirim');
    const it0 = srv.log.posts.find(p => p.action === 'createPengajuan').params.items[0];
    assert(it0.nota_no === 'NT-BERA', 'nomor nota tidak terkirim: ' + it0.nota_no);
    assert(it0.nominal === 600000 && it0.rincian && it0.rincian[0].volume === 50 && it0.rincian[0].harga === 12000 && it0.rincian[0].kategori === 'Karbohidrat', 'rincian bahan tidak terkirim / nominal tidak dihitung: ' + JSON.stringify(it0));
  });

  all &= await run('Pengajuan: tanpa duplikat langsung terkirim 1x', { role: 'akuntan', existing: false, tanggal: tgl }, async (page, srv) => {
    await form(page);
    await page.waitForFunction(() => document.body.innerText.includes('terkirim untuk persetujuan'));
    assert(srv.log.createCount === 1, 'harus 1x kirim');
  });

  all &= await run('Pengajuan: koneksi putus → peringatan, bukan sukses palsu', { role: 'akuntan', existing: false, tanggal: tgl,
    override: (a, m) => a === 'createPengajuan' ? { ok: false, error: 'Koneksi gagal: Failed to fetch' } : null }, async (page, srv) => {
    await form(page);
    await page.waitForSelector('text=MUNGKIN sudah terkirim');
  });

  all &= await run('Pengguna: password tidak tampil', { role: 'admin' }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengguna');
    await page.waitForSelector('text=Manajemen Pengguna');
    const txt = await page.innerText('body');
    assert(!txt.includes('RAHASIA-PLAINTEXT') && !/tampilkan/.test(txt) && !/^Password$/m.test(txt), 'password masih tampil');
  });


  all &= await run('Periode baru: saldo awal terisi dari saldo akhir, ubah → wajib alasan', { role: 'akuntan',
    override: (a) => a === 'getActivePeriode' ? { ok: true, data: null } : a === 'getPeriodeList' ? { ok: true, data: [P1, Object.assign({}, P2, { status: 'DITUTUP' })] } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Setup');
    await page.waitForSelector('text=Belum ada periode aktif');
    await page.waitForTimeout(800);
    await page.click('text=Buat Periode Baru');
    await page.waitForSelector('text=Terisi otomatis');
    const vals = await page.$$eval('.sheet input[inputmode=numeric]', els => els.map(e => e.value));
    assert(vals[0] === '7.000.000', 'prefill VA harus 7.000.000, dapat: ' + vals.join(','));
    assert(!(await page.innerText('.sheet')).includes('Alasan saldo awal berbeda'), 'alasan tidak boleh muncul sebelum diubah');
    await page.fill('.sheet input[inputmode=numeric] >> nth=0', '9000000');
    await page.waitForSelector('text=Alasan saldo awal berbeda dari saldo akhir periode lalu *');
  });

  all &= await run('Periode baru: Realisasi Aktual ≠ LPDH → saldo awal tidak diisi otomatis, pilih sesuai rekening koran', { role: 'akuntan',
    override: (a, m, p) => a === 'getActivePeriode' ? { ok: true, data: null } : a === 'getPeriodeList' ? { ok: true, data: [P1, Object.assign({}, P2, { status: 'DITUTUP' })] }
      : a === 'getTransaksi' && p.periode_id === 'P2' ? { ok: true, data: [{ id: 'tA', sumber: 'VA', riil: 1000000, unriil: 1300000, tanggal: '2026-10-05', jenis: 'Operasional', kategori: 'ATK', uraian: 'ATK', no_bukti: 'A1' },
          { id: 'tB', sumber: 'VA', riil: 500000, unriil: 500000, tanggal: '2026-10-06', jenis: 'Bahan Baku', kategori: 'Beras', uraian: 'Beras', no_bukti: 'B1' }] }
      : a === 'addPeriode' ? (globalThis.__addP = p, { ok: true, data: { id: 'P3', periode_no: 3 } }) : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Setup');
    await page.waitForSelector('text=Belum ada periode aktif');
    await page.waitForTimeout(800);
    await page.click('text=Buat Periode Baru');
    await page.waitForSelector('[aria-label="Saldo akhir dua hitungan"]');
    const box = await page.innerText('[aria-label="Saldo akhir dua hitungan"]');
    assert(/rekening koran \(mutasi\) per 31-10-2026/.test(box) && box.includes('Rp 5.500.000') && box.includes('Rp 5.200.000'), 'dua hitungan salah: ' + box);
    let vals = await page.$$eval('.sheet input[inputmode=numeric]', els => els.map(e => e.value));
    assert(vals[0] === '', 'saldo VA awal tidak boleh terisi otomatis bila dua hitungan berbeda, dapat: ' + vals.join(','));
    await page.fill('.sheet input[type=date] >> nth=0', '2026-11-02');
    await page.fill('.sheet input[type=date] >> nth=1', '2026-11-13');
    await page.click('.sheet button:has-text("Simpan")');
    await page.waitForSelector('text=Isi Saldo VA awal sesuai rekening koran');
    assert(!globalThis.__addP, 'tidak boleh tersimpan tanpa saldo awal');
    await page.click('[aria-label="Saldo akhir dua hitungan"] button >> nth=1');   // Pakai: menurut LPDH
    vals = await page.$$eval('.sheet input[inputmode=numeric]', els => els.map(e => e.value));
    assert(vals[0] === '5.200.000', 'Pakai LPDH harus mengisi 5.200.000, dapat: ' + vals.join(','));
    assert(!(await page.innerText('.sheet')).includes('Alasan saldo awal berbeda'), 'memilih salah satu hitungan tidak perlu alasan');
    await page.fill('.sheet input[inputmode=numeric] >> nth=0', '5250000');
    await page.waitForSelector('text=Alasan saldo awal berbeda dari saldo akhir periode lalu *');
    await page.waitForSelector('text=Selisih VA Rp 50.000');
    await page.fill('.sheet input[placeholder^="cth. penambahan kas"]', 'Sesuai rekening koran 31 Okt');
    await page.click('.sheet button:has-text("Simpan")');
    await page.waitForSelector('text=Periode dibuat');
    assert(globalThis.__addP && Number(globalThis.__addP.saldoVA) === 5250000, 'saldo awal terkirim salah: ' + JSON.stringify(globalThis.__addP));
    globalThis.__addP = null;
  });

  all &= await run('Setup: kartu sinkron menampilkan saldo akhir Aktual & LPDH bila berbeda', { role: 'akuntan',
    override: (a, m, p) => a === 'getTransaksi' && p.periode_id === 'P1' ? { ok: true, data: [{ id: 't1', sumber: 'VA', riil: 3000000, unriil: 3500000, tanggal: '2026-09-12', jenis: 'Operasional', kategori: 'ATK', uraian: 'x', no_bukti: 'N1' }] } : null }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Setup');
    await page.waitForSelector('[aria-label="Dua saldo akhir"]');
    const txt = await page.innerText('body');
    assert(txt.includes('Saldo akhir Periode 1 (Realisasi Aktual)') && txt.includes('Rp 8.000.000') && txt.includes('Saldo akhir Periode 1 (menurut LPDH)') && txt.includes('Rp 7.500.000'), 'dua baris saldo akhir tidak tampil');
    assert(/Selisih[\s\S]*Rp -500.000/.test(txt), 'selisih harus terhadap hitungan terdekat (LPDH 7,5 jt): ' + txt.slice(txt.indexOf('Selisih'), txt.indexOf('Selisih') + 60));
    await page.click('button:has-text("Ubah saldo awal")');
    await page.waitForSelector('[aria-label="Saldo akhir dua hitungan"]');
    const vals = await page.$$eval('.sheet input[inputmode=numeric]', els => els.map(e => e.value));
    assert(vals[0] === '7.000.000', 'edit tetap memakai saldo awal sekarang (tidak menebak), dapat: ' + vals.join(','));
  });

  for (const role of ['pic', 'admin', 'yayasan']) {
    all &= await run('Persetujuan: ' + role + ' melihat menu & bisa memutuskan', { role, existing: true, tanggal: '2026-10-15',
      override: (a) => a === 'decidePengajuan' ? { ok: true, data: { totalSetuju: 600000 } } : null }, async (page, srv) => {
      await login(page, 'siti');
      await page.waitForSelector('header');
      await page.click('nav:visible >> text=Persetujuan');
      await page.waitForSelector('text=Beras 50 kg');
      await page.click('button:text-is("Setuju")');
      await page.click('text=Kirim keputusan');
      await page.click('.sheet button:text-is("Kirim")');
      await page.waitForFunction(() => document.body.innerText.includes('tersimpan'));
      const d = srv.log.posts.find(p => p.action === 'decidePengajuan');
      assert(d && d.params.keputusan[0].status === 'DISETUJUI', 'keputusan tidak terkirim');
    });
  }
  all &= await run('Persetujuan: akuntan & asisten TIDAK punya menu Persetujuan', { role: 'akuntan' }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    const nav = await page.innerText('nav');
    assert(!/Persetujuan/.test(nav), 'akuntan melihat menu Persetujuan');
  });

  all &= await run('Pengajuan: tab terpisah, tombol kirim terlihat tanpa scroll, banner sukses setelah kirim', { role: 'akuntan', existing: true, tanggal: '2026-10-15',
    override: (a) => a === 'createPengajuan' ? { ok: true, data: { nomor: 'BA-PA/S1/2026/10/777' } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    // default akuntan: tab daftar → daftar terlihat, formulir tidak
    await page.click('button:has-text("Periode aktif")');
    await page.waitForSelector('text=BA-PA/S1/2026/10/001');
    assert(!(await page.isVisible('text=Kirim untuk persetujuan')), 'tombol kirim tidak boleh tampil di tab daftar');
    await page.click('button:has-text("Buat pengajuan")');
    assert(!(await page.isVisible('text=BA-PA/S1/2026/10/001')), 'daftar tidak boleh tampil di tab formulir');
    for (let i = 0; i < 4; i++) await page.click('text=Tambah baris');   // form dibuat panjang
    await page.evaluate(() => window.scrollTo(0, 0));
    const r = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('Kirim untuk persetujuan')).getBoundingClientRect(); return { bottom: b.bottom, top: b.top, h: innerHeight, formH: document.body.scrollHeight }; });
    assert(r.formH > r.h * 1.5, 'form harus lebih panjang dari layar agar uji bermakna: ' + JSON.stringify(r));
    assert(r.top >= 0 && r.bottom <= r.h, 'tombol kirim harus terlihat di layar tanpa scroll: ' + JSON.stringify(r));
    // isi 1 baris lengkap, hapus 3 baris kosong lalu kirim
    for (let i = 0; i < 4; i++) await page.click('text=Hapus baris >> nth=-1');
    await page.selectOption('.rounded-lg select >> nth=0', 'Bahan Baku');
    await isiBahanBaku(page, 'Gula 10 kg', 10, 15000);
    await page.selectOption('select >> nth=-1', 'pn1');
    await page.click('text=Kirim untuk persetujuan');
    await page.click('.sheet button:text-is("Kirim")');
    await page.waitForSelector('text=Pengajuan terkirim.');
    await page.waitForSelector('text=Kabari Yayasan lewat WhatsApp').catch(() => {});
    await page.waitForSelector('text=Kabari Yayasan lewat WhatsApp');
    await page.click('.sheet button:text-is("Tutup")');   // jendela WA (perilaku lama) menutupi halaman
    assert(await page.isVisible('text=BA-PA/S1/2026/10/001'), 'setelah kirim harus pindah ke daftar');
    assert(!(await page.isVisible('text=Kirim untuk persetujuan')), 'formulir harus tersembunyi setelah kirim');
    await page.click('button:has-text("Buat pengajuan")');
    assert((await page.inputValue('input[placeholder="cth. Belanja sayur menu Kamis"]')) === '', 'formulir harus kosong lagi setelah kirim');
  });

  all &= await run('Berita Acara: asisten punya menu; default hanya hari ini; periode lain dimuat bila dipilih', { role: 'asisten' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Berita Acara');
    await page.waitForSelector('text=BA-HARIINI');
    let body = await page.innerText('main');
    assert(!body.includes('BA-AKTIF-LAIN') && !body.includes('BA-LAMA'), 'default harus hanya hari ini');
    const u1 = srv.log.urls.filter(u => u.includes('action=getBADaftar')).pop();
    assert(/mode=hari/.test(u1) && /tanggal=\d{4}-\d{2}-\d{2}/.test(u1), 'permintaan harus mode=hari: ' + u1);
    await page.click('button:text-is("Periode aktif")');
    await page.waitForSelector('text=BA-AKTIF-LAIN');
    body = await page.innerText('main');
    assert(body.includes('BA-HARIINI') && !body.includes('BA-LAMA'), 'periode aktif: tanpa periode ditutup');
    await page.click('button:text-is("Periode ditutup")');
    await page.waitForSelector('text=Pilih periode yang sudah ditutup untuk menampilkan');
    const n = srv.log.urls.filter(u => u.includes('action=getBADaftar')).length;
    await page.selectOption('main select:visible', 'P1');
    await page.waitForSelector('text=BA-LAMA');
    body = await page.innerText('main');
    assert(!body.includes('BA-HARIINI') && !body.includes('BA-AKTIF-LAIN'), 'periode ditutup: hanya periode itu');
    const u3 = srv.log.urls.filter(u => u.includes('action=getBADaftar')).pop();
    assert(/mode=periode/.test(u3) && /periode_id=P1/.test(u3), 'permintaan harus mode=periode&periode_id=P1: ' + u3);
    assert(srv.log.urls.filter(u => u.includes('action=getBADaftar')).length === n + 1, 'memilih tab ditutup tidak boleh memuat sebelum periode dipilih');
  });
  all &= await run('Pengajuan: peringatan pagu operasional harian sebelum dikirim', { role: 'akuntan', existing: true, tanggal: '2026-10-15',
    override: (a, m, p) => a === 'getKategori' ? { ok: true, data: { 'Bahan Baku': ['Beras'], 'Operasional': ['Gas', 'Listrik'] } }
      : a === 'getPaguOps' ? (globalThis.__pg = p, { ok: true, data: { tanggal: p.tanggal, pm: 1000, indeks: 100, libur: false, pagu: 3000000, terpakai: 1000000, diajukan: 1500000, nDiajukan: 2, rencanaBelum: 400000, bankVA: 'BCA' } })
      : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Buat pengajuan")');
    await page.selectOption('.rounded-lg select >> nth=0', 'Operasional');
    await page.selectOption('.rounded-lg select >> nth=1', 'Gas');
    await page.fill('input[placeholder="cth. Isi gas 12 kg 8 tabung"]', 'Isi gas 12 kg');
    await page.fill('.rounded-lg input[inputmode=numeric] >> nth=0', '400000');
    await page.selectOption('select >> nth=-1', 'pn1');
    await page.waitForSelector('text=masih dalam pagu harian');
    assert(await page.isVisible('text=Sudah diajukan, belum direalisasi (2 baris)') && await page.isVisible('text=belum diajukan — pastikan tidak dobel'), 'rincian pagu tidak lengkap');
    await page.fill('.rounded-lg input[inputmode=numeric] >> nth=0', '600000');
    await page.waitForSelector('text=melebihi pagu harian Rp 100.000');
    await page.waitForSelector('[aria-label="Alasan melebihi pagu"]');
    assert(globalThis.__pg && globalThis.__pg.tanggal, 'getPaguOps tidak dipanggil');
    globalThis.__pg = null;
  });

  all &= await run('Pengajuan: salin WA untuk pengajuan disetujui + penanda belum disalin', { role: 'akuntan', existing: true, tanggal: '2026-10-15',
    override: (a, m, p) => {
      if (a !== 'getPengajuan' || p.periode_id === 'P1') return null;
      const it = (id, st, ur, cat) => ({ id, urut: 1, jenis: 'Operasional', kategori: 'Gas', uraian: ur, nominal: 600000, penerima_nama: 'Toko A', bank: 'BCA', no_rek: '123', status: st, catatan: cat || '', putaran: 1 });
      return { ok: true, data: { pengajuan: [
        { id: 'gs', nomor: 'BA-PA/S1/2026/10/005', dapur: 'D1', tanggal: '2026-10-30', status: 'SELESAI', created_at: '2026-10-30T08:00:00', created_by_nama: 'Siti', total_diajukan: 600000, total_disetujui: 600000,
          items: [it('s1', 'DISETUJUI', 'Gas 12 kg', 'Catatan akuntan: Melebihi pagu harian Rp 100.000. Alasan: stok habis')] },
        { id: 'gm', nomor: 'BA-PA/S1/2026/10/006', dapur: 'D1', tanggal: '2026-10-30', status: 'MENUNGGU', created_at: '2026-10-30T09:00:00', created_by_nama: 'Siti', total_diajukan: 600000, total_disetujui: 0,
          items: [it('m1', 'DIAJUKAN', 'Galon 10')] }],
        va: { D1: { sisaVA: 7000000, komitmen: 0, tersedia: 7000000 } }, periodeAktif: { D1: 'P2' }, periodeRange: { D1: { mulai: '2026-10-01', akhir: '2026-10-31' } } } };
    } }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.waitForSelector('text=2 pengajuan');
    await page.waitForSelector('text=Belum disalin ke WA');
    assert((await page.locator('text=Belum disalin ke WA').count()) === 2, 'penanda belum disalin harus ada di kedua pengajuan');
    // pengajuan yang sudah disetujui juga bisa disalin
    await page.click('button:has-text("Salin pesan WA") >> nth=0');
    const t = await page.inputValue('.sheet textarea');
    assert(/yang \*sudah disetujui\*/.test(t) && /Mohon transfernya/.test(t) && /Catatan:\* Melebihi pagu harian Rp 100\.000/.test(t), 'teks WA disetujui salah: ' + t);
    await page.click('.sheet button:has-text("Salin pesan")');
    await page.click('.sheet button:text-is("Tutup")');
    await page.waitForSelector('text=1 pengajuan');
    assert((await page.locator('text=Belum disalin ke WA').count()) === 1, 'penanda tidak hilang setelah disalin');
    await page.click('button:has-text("Salin semua (1)")');
    assert(/BA-PA\/S1\/2026\/10\/006/.test(await page.inputValue('.sheet textarea')), 'salin semua tidak memuat pengajuan yang belum disalin');
  });

  all &= await run('Pengajuan: daftar memakai Berita Acara periode aktif saja', { role: 'akuntan', existing: true, tanggal: '2026-10-15' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Periode aktif")');
    await page.waitForSelector('text=BA-PA/S1/2026/10/001');
    const u = srv.log.urls.filter(x => x.includes('action=getBADaftar')).pop();
    assert(/mode=aktif/.test(u), 'getBADaftar di halaman pengajuan harus mode=aktif: ' + u);
  });

  all &= await run('Pengajuan admin: dikelompokkan per dapur, Hari ini/Periode aktif, periode ditutup hanya bila dipilih', { role: 'admin', existing: true, multi: true, tanggal: '2026-10-15' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.waitForSelector('text=BA-PA/S2/2026/10/009');            // hari ini: hanya pengajuan hari H hari ini
    let main = await page.innerText('main');
    assert(!main.includes('BA-PA/S1/2026/10/001'), 'Hari ini tidak boleh menampilkan hari lain');
    await page.click('button:has-text("Periode aktif")');
    await page.waitForSelector('text=BA-PA/S1/2026/10/001');
    main = await page.innerText('main');
    const iSatu = main.indexOf('SPPG Satu'), iDua = main.indexOf('SPPG Dua');
    assert(iSatu >= 0 && iDua >= 0 && iDua < iSatu && (main.match(/Periode aktif · /g) || []).length === 2, 'harus ada judul kelompok per dapur (urut abjad) + info periode masing-masing');
    assert(!main.includes('BA-LAMA-PJ'), 'periode ditutup tidak boleh ikut');
    const n = srv.log.urls.filter(u => u.includes('action=getPengajuan') && u.includes('periode_id')).length;
    await page.click('button:has-text("Periode ditutup")');
    await page.waitForSelector('text=Pilih periode yang sudah ditutup untuk melihat pengajuannya.');
    assert(srv.log.urls.filter(u => u.includes('action=getPengajuan') && u.includes('periode_id')).length === n, 'tidak boleh memuat sebelum periode dipilih');
    await page.selectOption('main select:visible', 'P1');
    await page.waitForSelector('text=BA-LAMA-PJ');
    main = await page.innerText('main');
    assert(/\(ditutup\)/.test(main) && !main.includes('BA-PA/S2/2026/10/009'), 'periode ditutup: hanya periode itu');
  });
  all &= await run('Pengajuan akuntan: pengingat pengajuan tertunda di hari lain; periode ditutup tanpa tombol ubah', { role: 'akuntan', existing: true, tanggal: '2026-10-15' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.waitForSelector('text=dari hari lain di periode aktif masih menunggu keputusan');
    await page.click('button:has-text("Lihat di Periode aktif")');
    await page.waitForSelector('text=BA-PA/S1/2026/10/001');
    assert(await page.isVisible('main button:text-is("Edit")'), 'periode aktif: tombol Edit ada');
    await page.click('button:has-text("Periode ditutup")');
    await page.selectOption('main select:visible', 'P1');
    await page.waitForSelector('text=BA-LAMA-PJ');
    assert(!(await page.isVisible('main button:text-is("Edit")')) && !(await page.isVisible('main button:text-is("Batalkan")')), 'periode ditutup harus hanya-baca');
  });
  all &= await run('Persetujuan PIC: tab Menunggu (dengan jumlah), Hari ini, Periode aktif, Periode ditutup hanya bisa ditolak', { role: 'pic', existing: true, tanggal: '2026-10-15',
    override: (a) => a === 'decidePengajuan' ? { ok: true, data: { totalSetuju: 0 } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Persetujuan');
    await page.waitForSelector('text=Kirim keputusan');
    assert(/Menunggu\s*1/.test(await page.innerText('main')), 'tab Menunggu harus menampilkan jumlah 1');
    await page.click('button:has-text("Hari ini")');
    await page.waitForSelector('text=Belum ada pengajuan dengan hari H');
    await page.click('button:has-text("Periode aktif")');
    await page.waitForSelector('text=Kirim keputusan');
    await page.click('button:has-text("Periode ditutup")');
    await page.selectOption('main select:visible', 'P1');
    await page.waitForSelector('text=BA-LAMA-PJ');
    await page.waitForSelector('text=hanya bisa');
    assert(!(await page.isVisible('main button:text-is("Setuju")')) && !(await page.isVisible('main button:text-is("Revisi")')), 'periode ditutup: tidak ada tombol Setuju/Revisi');
    assert(await page.isDisabled('button:has-text("Kirim keputusan")'), 'belum diputuskan → Kirim nonaktif');
    await page.click('button:text-is("Tolak semua")');
    assert(!(await page.isDisabled('button:has-text("Kirim keputusan")')), 'Tolak semua mengisi alasan bawaan → bisa dikirim');
    await page.click('text=Kirim keputusan');
    await page.click('.sheet button:text-is("Kirim")');
    await page.waitForFunction(() => document.body.innerText.includes('tersimpan'));
    const d = srv.log.posts.find(p => p.action === 'decidePengajuan');
    assert(d && d.params.keputusan[0].status === 'DITOLAK' && /ganda/i.test(d.params.keputusan[0].catatan), 'keputusan tolak + alasan terkirim: ' + JSON.stringify(d && d.params.keputusan));
  });
  all &= await run('Persetujuan: tab Menunggu juga menampilkan baris tertinggal dari periode ditutup (hanya Tolak)', { role: 'pic',
    override: (a, m, p) => a === 'getPengajuan' && p.filter === 'menunggu' ? { ok: true, data: { pengajuan: [{ id: 'gold', nomor: 'BA-LAMA-PJ', dapur: 'D1', tanggal: '2026-09-10', status: 'MENUNGGU', periode_tutup: true,
      created_at: '2026-09-10T08:00:00', created_by_nama: 'Siti', total_diajukan: 600000, total_disetujui: 0, items: [Object.assign({}, ITEM, { id: 'iold', uraian: 'Gula lama' })] }],
      va: { D1: { sisaVA: 7000000, komitmen: 0, tersedia: 7000000 } }, periodeAktif: { D1: 'P2' }, periodeRange: {} } } : null }, async (page) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Persetujuan');
    await page.waitForSelector('text=BA-LAMA-PJ');
    await page.waitForSelector('text=hanya bisa');
    assert(!(await page.isVisible('main button:text-is("Setuju")')) && await page.isVisible('main button:text-is("Tolak")'), 'periode ditutup di tab Menunggu: hanya tombol Tolak');
  });

  for (const c of [
    { role: 'admin', ov: null, harap: '(Budi Akuntan)', larang: '(Siti)', ket: 'admin mencetak → nama akuntan dapur, bukan admin' },
    { role: 'yayasan', ov: null, harap: '(Budi Akuntan)', larang: '(Siti)', ket: 'yayasan mencetak → nama akuntan dapur' },
    { role: 'admin', ov: 'lama', harap: '(.................................)', larang: '(Siti)', ket: 'backend lama + admin → dikosongkan untuk tanda tangan basah' },
    { role: 'akuntan', ov: 'lama', harap: '(Siti)', larang: null, ket: 'backend lama + akuntan dapur itu → namanya sendiri' },
  ]) {
    all &= await run('Laporan: ' + c.ket, { role: c.role, laporan: true,
      override: c.ov ? (a) => a === 'getPenandatangan' ? { ok: false, error: 'Unknown action: getPenandatangan' } : null : null }, async (page, srv) => {
      await login(page, 'siti');
      await page.waitForSelector('header');
      await page.click('nav:visible >> text=Laporan');
      await page.waitForSelector('text=Dibuat oleh,');
      await page.waitForFunction(h => document.body.innerText.includes(h), c.harap);
      const body = await page.innerText('main');
      assert(!c.larang || !body.includes(c.larang), 'tidak boleh memuat ' + c.larang);
    });
  }
  all &= await run('Laporan: menampilkan TTD & nama Mitra/Yayasan dan Kepala SPPG dari LPDH + berpindah kategori & cache data instan', { role: 'akuntan', laporan: true,
    override: (a) => a === 'getPenandatangan' ? { ok: true, data: {
      akuntan: 'Wanda Azira Agustina', wakil: 'H. Ahmad Yayasan', kepala: 'Drs. Hendra Kepala',
      ttd: {
        akuntan: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        wakil: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        kepala: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      }
    } } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    // Pindah lewat bar kategori atas: Laporan Periode & LPDH
    await page.click('button:has-text("Laporan Periode & LPDH")');
    await page.waitForSelector('text=Dibuat oleh,');
    await page.waitForFunction(() => document.body.innerText.includes('(H. Ahmad Yayasan)'));
    const body = await page.innerText('main');
    assert(body.includes('(Wanda Azira Agustina)') && body.includes('(H. Ahmad Yayasan)') && body.includes('(Drs. Hendra Kepala)'), 'nama 3 penanda tangan harus tampil: ' + body);
    assert(body.includes('Perwakilan Mitra/Yayasan') && body.includes('Kepala SPPG SPPG Satu'), 'jabatan Mitra/Yayasan & Kepala SPPG harus tampil');
    assert(await page.isVisible('img[alt="TTD Akuntan"]') && await page.isVisible('img[alt="TTD Mitra/Yayasan"]') && await page.isVisible('img[alt="TTD Kepala SPPG"]'), 'ketiga gambar TTD harus tampil');
    // Sub-tab di kategori Laporan: Laporan Periode <-> Laporan LPDH Harian
    await page.click('button:has-text("Laporan LPDH Harian")');
    await page.waitForSelector('text=Unduh LPDH');
    // Pindah ke kategori Riwayat & Buku Kas, lalu cek perpindahan ke Buku Besar (Kas) & kembali ke Laporan Periode memakai cache (0 request getTransaksi baru)
    await page.click('button:has-text("Riwayat & Buku Kas")');
    await page.waitForSelector('text=Riwayat Transaksi');
    const nTx0 = srv.log.urls.filter(u => u.includes('action=getTransaksi')).length;
    await page.click('button:has-text("Buku Besar (Kas)")');
    await page.waitForSelector('text=Total Kredit Aktual');
    await page.click('button:has-text("Laporan Periode & LPDH")');
    await page.waitForSelector('text=LAPORAN KEUANGAN');
    const nTx1 = srv.log.urls.filter(u => u.includes('action=getTransaksi')).length;
    assert(nTx1 === nTx0, 'pindah ke Buku Besar & Laporan Periode harus instan dari cache tanpa memanggil getTransaksi lagi (' + nTx0 + ' -> ' + nTx1 + ')');
  });

  all &= await run('Riwayat: saldo tetap benar saat difilter (layar & Excel)', { role: 'akuntan', riwayat: true }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Riwayat');
    await page.waitForSelector('text=Beras 20 kg');
    // tanpa filter: 7.000.000 + 1.000.000 (top-up) − 100.000 − 200.000
    assert((await page.innerText('main')).includes('Rp 7.700.000'), 'saldo akhir tanpa filter harus Rp 7.700.000');
    await page.selectOption('main select:visible >> nth=1', 'Bahan Baku');
    await page.waitForFunction(() => !document.querySelector('main').innerText.includes('Gas 12 kg'));
    const main = await page.innerText('main');
    assert(!main.includes('Gas 12 kg'), 'baris Operasional harus tersembunyi');
    assert(main.includes('Rp 7.700.000') && !main.includes('Rp 7.800.000'), 'saldo baris Bahan Baku harus 7.700.000 (bukan 7.800.000 seperti sebelumnya)');
    assert(main.includes('Filter aktif') && /1 dari 2 transaksi/.test(main) && main.includes('Rp 200.000'), 'keterangan filter + total kredit tersaring');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('main button:has-text("Excel")')]);
    const f = path.join(require('os').tmpdir(), 'mbg-riwayat-uji.xlsx'); await dl.saveAs(f);
    const XLSX = require(path.join(NM, 'xlsx'));
    const rows = XLSX.utils.sheet_to_json(XLSX.readFile(f).Sheets['Buku Besar']);
    const bb = rows.find(r => r.Uraian === 'Beras 20 kg');
    assert(rows.length === 2 && bb && bb.Saldo === 7700000, 'Excel: harus 2 baris (saldo awal + Bahan Baku) dengan saldo 7.700.000, dapat: ' + JSON.stringify(rows));
    assert(/tersaring/.test(dl.suggestedFilename()), 'nama file menandai data tersaring: ' + dl.suggestedFilename());
  });

  all &= await run('Riwayat: ganti dapur (admin) → periode ikut pindah ke periode aktif dapur baru', { role: 'admin', riwayat: true }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Riwayat');
    await page.waitForSelector('text=Beras 20 kg');
    await page.selectOption('header select', 'D2');
    await page.waitForFunction(() => [...document.querySelectorAll('main select')].some(x => x.value === 'P9'), null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const u = srv.log.urls.filter(x => x.includes('action=getTransaksi')).pop();
    assert(/periode_id=P9/.test(u), 'transaksi harus diminta untuk periode dapur baru (P9): ' + u);
  });
  all &= await run('Edit transaksi: ganti jenis → kategori lama dikosongkan, tidak bisa simpan sebelum dipilih ulang', { role: 'akuntan', riwayat: true }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Riwayat');
    await page.waitForSelector('text=Beras 20 kg');
    await page.click('main button[title="Edit"] >> nth=1');
    await page.waitForSelector('.sheet >> text=Jenis Transaksi');
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => { const sh = document.querySelector('.sheet'); const ov = sh.parentElement.getBoundingClientRect(); const sr = sh.getBoundingClientRect(); return { ovTop: Math.round(ov.top), ovH: Math.round(ov.height), vh: innerHeight, sheetTop: Math.round(sr.top) }; });
    assert(g.ovTop === 0 && g.ovH === g.vh && g.sheetTop >= 0, 'overlay modal harus menutupi seluruh layar dan atas modal terlihat: ' + JSON.stringify(g));
    await page.click('.sheet button:text-is("Operasional")');
    await page.waitForTimeout(300);
    const katSel = page.locator('.sheet select').first();
    assert((await katSel.inputValue()) === '', 'kategori harus dikosongkan setelah ganti jenis, dapat: ' + (await katSel.inputValue()));
    assert(await page.isDisabled('.sheet button:has-text("Simpan Perubahan")'), 'tombol simpan harus nonaktif');
    assert(await page.isVisible('.sheet >> text=Kategori wajib dipilih (sesuai jenis Operasional)'), 'pesan kategori harus tampil');
    await katSel.selectOption('Gas');
    assert(!(await page.isDisabled('.sheet button:has-text("Simpan Perubahan")')), 'setelah memilih kategori yang cocok, bisa disimpan');
  });

  all &= await run('Modal konfirmasi kirim pengajuan tampil di tengah LAYAR, bukan di kotak halaman (halaman panjang, sudah digulir)', { role: 'akuntan', existing: true, tanggal: '2026-10-15' }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Pengajuan');
    await page.click('button:has-text("Buat pengajuan")');
    for (let i = 0; i < 4; i++) await page.click('text=Tambah baris');
    await page.selectOption('.rounded-lg select >> nth=0', 'Bahan Baku');
    for (let i = 0; i < 4; i++) await page.click('text=Hapus baris >> nth=-1');
    await isiBahanBaku(page, 'Gula', 1, 1000);
    await page.selectOption('select >> nth=-1', 'pn1');
    await page.evaluate(() => window.scrollTo(0, 99999));
    await page.click('text=Kirim untuk persetujuan');
    await page.waitForSelector('.sheet >> text=Kirim pengajuan?');
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => { const sh = [...document.querySelectorAll('.sheet')].pop(); const ov = sh.parentElement.getBoundingClientRect(); const sr = sh.getBoundingClientRect(); return { ovTop: Math.round(ov.top), ovH: Math.round(ov.height), vh: innerHeight, top: Math.round(sr.top), bottom: Math.round(sr.bottom) }; });
    assert(g.ovTop === 0 && g.ovH === g.vh && g.top >= 0 && g.bottom <= g.vh, 'modal konfirmasi harus utuh di dalam layar: ' + JSON.stringify(g));
  });

  all &= await run('Dashboard: grafik harian dimuat belakangan (Recharts tidak menghambat pembukaan)', { role: 'akuntan', grafik: true }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    await page.waitForSelector('text=Realisasi Aktual Harian');
    await page.waitForSelector('.recharts-surface', { timeout: 15000 });
    assert(srv.log.lazy.some(u => /recharts/.test(u)), 'Recharts harus diminta saat Dashboard butuh grafik');
  });

  all &= await run('Persetujuan Backdate: Admin ACC meneruskan ke PIC/Yayasan', { role: 'admin',
    override: (a, m, p) => a === 'getPengajuan' ? { ok: true, data: {
        pengajuan: [{ id: 'PBD1', nomor: 'BA-PA/S1/2026/10/010', dapur: 'D1', periode_id: 'P1', tanggal: '2026-10-10', status: 'MENUNGGU_ADMIN', created_at: '2026-10-15T10:00:00', created_by_nama: 'Siti', total_diajukan: 100000, total_disetujui: 0,
          items: [{ id: 'PBD1-1', pengajuan_id: 'PBD1', urut: 1, jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas backdate', nominal: 100000, rencana_riil: 100000, penerima_nama: 'Toko A', bank: 'BCA', no_rek: '123', status: 'MENUNGGU_ADMIN', catatan: '', putaran: 1 }] }],
        va: { D1: { sisaVA: 5000000, komitmen: 0, tersedia: 5000000 } },
        periodeAktif: { D1: 'P1' }, periodeRange: { D1: { mulai: '2026-10-01', akhir: '2026-10-31' } } } }
      : a === 'decideBackdatePengajuan' ? { ok: true, data: { status: p.status === 'DITOLAK' ? 'DITOLAK' : 'DIAJUKAN', jumlah: 1 } } : null }, async (page, srv) => {
    await login(page, 'admin');
    await page.waitForSelector('header');
    await page.click('nav:visible >> text=Persetujuan');
    await page.waitForSelector('text=Pengajuan Backdate');
    await page.waitForSelector('text=Menunggu ACC Admin');
    await page.fill('[aria-label="Catatan ACC backdate Admin"]', 'Nota fisik valid');
    await page.click('button:has-text("ACC ke PIC/Yayasan")');
    await page.waitForSelector('text=Ya, ACC & Teruskan');
    await page.click('button:has-text("Ya, ACC & Teruskan")');
    await page.waitForSelector('text=di-ACC Admin');
    const sent = srv.log.posts.find(x => x.action === 'decideBackdatePengajuan');
    assert(sent && sent.params.pengajuan_id === 'PBD1' && sent.params.status === 'DISETUJUI' && sent.params.catatan === 'Nota fisik valid',
      'decideBackdatePengajuan tidak terkirim benar: ' + JSON.stringify(sent));
  });

  all &= await run('Aslap: journey 3 tahap (1. POP & total diproduksi → 2. PIC/Posyandu otomatis rekomendasi kosongkan sekolah tak dikirim → 3. Relawan + pengganti)', { role: 'aslap',
    override: (a, m, p) => a === 'getKwitansiHarian' ? { ok: true, data: {
        bisaUbah: true, sembunyiNominal: true, sudahTerbit: 0, adaParafAslap: true,
        totalPilih: { RELAWAN: 220000, PIC_SEKOLAH: 100000, KADER: 0 },
        tercatat: { RELAWAN: 220000, PIC_SEKOLAH: 50000, KADER: 0 },
        anggaran: { RELAWAN: 220000, PIC_SEKOLAH: 50000, KADER: 0 },
        rows: [
          { penerima_id: 'DP1', jenis: 'RELAWAN', nama: 'Relawan A', jabatan: 'Masak', lembaga: '', ada_ttd: true, pm: 0, nominal: null, pengganti: '', pilih: true },
          { penerima_id: 'DP2', jenis: 'RELAWAN', nama: 'Relawan B', jabatan: 'Cuci', lembaga: '', ada_ttd: true, pm: 0, nominal: null, pengganti: '', pilih: true },
          { penerima_id: 'PIC1', jenis: 'PIC_SEKOLAH', nama: 'Pak Budi', jabatan: '', lembaga: 'SDN A', ada_ttd: true, pm: 50, nominal: null, pengganti: '', pilih: true },
          { penerima_id: 'PIC2', jenis: 'PIC_SEKOLAH', nama: 'Bu Ani', jabatan: '', lembaga: 'Kb Raudhotussalikin', ada_ttd: true, pm: 50, nominal: null, pengganti: '', pilih: true },
          { penerima_id: 'KD1', jenis: 'KADER', nama: 'Bu Siti', jabatan: '', lembaga: 'Sarimekar 01', ada_ttd: true, pm: 10, nominal: null, pengganti: '', pilih: true },
        ] } }
      : a === 'terbitkanKwitansi' ? { ok: true, data: { sudahTerbit: p.rows.length, totalPilih: { RELAWAN: 220000, PIC_SEKOLAH: 50000, KADER: 50000 }, anggaran: { RELAWAN: 220000, PIC_SEKOLAH: 50000, KADER: 50000 } } }
      : a === 'getHarianLPDH' ? { ok: true, data: { sumber: 'disalin dari 2026-10-14', pmRencana: 120, data: {
          sekolah: [
            { nama: 'SDN A', jenjang: 'SD', besar: 30, kecil: 20, dikirim: true },
            { nama: 'PAUD Raudhatus Salikin', jenjang: 'PAUD', besar: 40, kecil: 10, dikirim: true },
            { nama: 'RA Al-Muslim', jenjang: 'PAUD', besar: 25, kecil: 25, dikirim: true },
            { nama: 'B3 RW 01', jenjang: 'B3_HAMIL', besar: 10, kecil: 0, dikirim: true },
          ], pm: [], produksi: { organoleptik: 0 }, syarat: {} } } }
      : a === 'saveHarianLPDH' ? { ok: true } : null }, async (page, srv) => {
    await login(page, 'aslap1');
    await page.waitForSelector('text=Tugas Harian Aslap (Bertahap)');
    // Langkah 2 & 3 terkunci sebelum Langkah 1 disimpan
    assert(await page.isDisabled('button:has-text("2. PIC & Posyandu")'), 'Langkah 2 harus terkunci sebelum Langkah 1 selesai');
    assert(await page.isDisabled('button:has-text("3. Relawan")'), 'Langkah 3 harus terkunci sebelum Langkah 2 selesai');
    // Langkah 1: hilangkan centang SDN A (dikirim=110), isi Uji organoleptik=10 → total diproduksi=120 cocok dengan pmRencana=120
    await page.uncheck('[aria-label="Dikirim SDN A"]');
    await page.fill('[aria-label="Uji organoleptik"]', '10');
    await page.waitForSelector('text=Total PM diproduksi (120) cocok dengan PM Rencana Ops Akuntan');
    await page.click('button:has-text("Simpan POP & Lanjut ke PIC/Posyandu")');
    // Langkah 2: Pak Budi (SDN A) otomatis di-uncheck + Bu Ani cocok PAUD Raudhatus Salikin + Bu Siti ("Sarimekar 01") cocok "B3 RW 01"
    await page.waitForSelector('text=Tidak dikirim di POP (SDN A)');
    await page.waitForSelector('text=Dikirim di POP (50 PM · PAUD Raudhatus Salikin)');
    await page.waitForSelector('text=Dikirim di POP (10 PM · B3 RW 01)');
    assert(!(await page.isChecked('[aria-label="Pilih Pak Budi"]')), 'PIC sekolah tidak dikirim harus otomatis direkomendasikan kosong');
    assert(await page.isChecked('[aria-label="Pilih Bu Ani"]'), 'PIC sekolah dikirim harus tetap dicentang');
    assert(await page.isChecked('[aria-label="Pilih Bu Siti"]'), 'Kader Sarimekar 01 harus cocok dengan B3 RW 01 dan tetap dicentang');
    assert((await page.locator('[aria-label^="Nominal "]').count()) === 0, 'Aslap tidak boleh melihat nominal per orang');
    await page.click('button:has-text("Lanjut ke Kehadiran Relawan")');
    // Langkah 3: Relawan A diganti AB → Simpan Semua Kehadiran
    await page.waitForSelector('text=Relawan A');
    await page.click('button:has-text("Diganti?") >> nth=0');
    await page.fill('[aria-label="Pengganti Relawan A"]', 'AB');
    await page.click('button:has-text("Simpan Semua Kehadiran")');
    await page.waitForSelector('text=Semua kehadiran tersimpan');
    await page.waitForSelector('text=Rekap Penyelesaian Tugas Harian Aslap');
    await page.waitForSelector('text=AB → Relawan A');
    assert(!srv.log.urls.some(u => u.includes('action=getDashboard')), 'Aslap tidak boleh memanggil getDashboard');
    assert((await page.locator('nav >> text=Dashboard').count()) === 0, 'Aslap tidak boleh punya menu Dashboard');
    // Masih bisa diedit lagi lewat tombol Edit di rekap
    await page.click('button:has-text("Edit Relawan")');
    await page.waitForSelector('button:has-text("Simpan Perubahan Kehadiran")');
    const popSent = srv.log.posts.find(x => x.action === 'saveHarianLPDH');
    assert(popSent && popSent.params.data.sekolah.length === 4 && popSent.params.data.sekolah[0].dikirim === false && popSent.params.data.produksi.total === 120,
      'saveHarianLPDH salah: ' + JSON.stringify(popSent && popSent.params.data));
    const kwSent = srv.log.posts.find(x => x.action === 'terbitkanKwitansi');
    const ids = (kwSent && kwSent.params.rows || []).map(r => r.penerima_id);
    assert(kwSent && kwSent.params.simpan_saja === true && !ids.includes('PIC1') && ids.includes('PIC2') && ids.includes('KD1') && kwSent.params.rows.find(r => r.penerima_id === 'DP1').pengganti === 'AB',
      'terbitkanKwitansi salah: ' + JSON.stringify(kwSent));
  });

  all &= await run('Journey PIC & Akuntan: PIC terkunci antar tahap & menu ringkas; Akuntan 4 tahap bebas + langsung ubah PM, ajukan rencana hari ini & input VA Akhir di tempat', { role: 'akuntan',
    override: (a, m, p) => a === 'getTugasHarian' ? { ok: true, data: {
        tanggal: p.tanggal, bisaSetuju: false,
        persetujuan: { baris: 1, nominal: 500000, tanggal: [p.tanggal], hariIni: { total: 2, menunggu: 1, backdate: 0, setuju: 1 } },
        porsi: { ada: true, sekolah: 3, dikirimSekolah: 2, total: 100, dikirim: 100, diproduksi: 2550, syarat: true },
        penerima: { aktif: { RELAWAN: 10, PIC_SEKOLAH: 3, KADER: 2 }, tanpaTtd: { RELAWAN: 0, PIC_SEKOLAH: 0, KADER: 0 } },
        kwitansi: { terbit: { RELAWAN: 10, PIC_SEKOLAH: 2, KADER: 2 }, nilai: { RELAWAN: 1100000, PIC_SEKOLAH: 100000, KADER: 100000 }, honor: 1100000,
          anggaran: { RELAWAN: 1100000, PIC_SEKOLAH: 100000, KADER: 100000 } },
        ttd: { kepala: true, pic: true, akuntan: true }, lpdh: { transaksi: 4, kwitansiPerlu: [] } } }
      : a === 'getRencanaOps' ? { ok: true, data: {
          bisaUbah: true, dapurNama: 'SPPG Satu', bankVA: 'BNI', bbDefault: 5,
          periode: { id: 'P1', periode_no: 1, tanggal_mulai: '2026-01-01', tanggal_akhir: '2026-12-31', penerima: 2600, status: 'AKTIF' },
          penerima: [{ id: 'PN1', nama: 'Agen Gas', bank: 'BNI', no_rek: '112233' }],
          rencana: { versi: 1, setelan: { indeks: 100, batas: 95, bb: 5 }, hari: {},
            items: [{ id: 'RO1', tanggal: JAM_UJI.slice(0, 10), kategori: 'Insentif Guru/PIC Sekolah', uraian: 'Insentif PIC', nominal: 250000, penerima_id: 'PN1' }] },
          status: {}, luar: [], pmPop: {} } }
      : a === 'saveRencanaOps' ? { ok: true, data: { versi: 2 } }
      : a === 'getDataLPDH' ? { ok: true, data: {
          dapur: { id: 'D1', nama: 'SPPG Satu', kode: 'S1' }, identitas: {}, tanggal: p.tanggal,
          periode: { id: 'P1', periode_no: 1, tanggal_mulai: '2026-01-01', tanggal_akhir: '2026-12-31', status: 'AKTIF' },
          saldoAwal: 10000000, topups: [], transaksi: [{ id: 'T1', tanggal: p.tanggal, no_bukti: 'NB1', jenis: 'Operasional', kategori: 'Gas', uraian: 'Gas', sumber: 'VA', riil: 500000 }],
          saldoRekening: null } }
      : a === 'saveSaldoLPDH' ? { ok: true } : null }, async (page, srv) => {
    await login(page, 'siti');
    await page.waitForSelector('header');
    // Akuntan tetap memiliki akses LPDH Harian & Kwitansi + menu Alur Harian (4 tahap bebas tidak dikunci)
    assert(await page.isVisible('nav:visible >> text=LPDH Harian'), 'Akuntan harus punya akses LPDH Harian');
    assert(await page.isVisible('nav:visible >> text=Kwitansi'), 'Akuntan harus punya akses Kwitansi');
    await page.click('nav:visible >> text=Alur Harian');
    await page.waitForSelector('text=Alur Kerja Harian Akuntan');
    assert(!(await page.isDisabled('button:has-text("2. Pengajuan & Absensi")')), 'Tahap 2 Akuntan tidak boleh dikunci');
    assert(!(await page.isDisabled('button:has-text("3. Pantau ACC & BA")')), 'Tahap 3 Akuntan tidak boleh dikunci');
    assert(!(await page.isDisabled('button:has-text("4. Sinkron VA & LPDH")')), 'Tahap 4 Akuntan tidak boleh dikunci');
    // Tahap 1: Samakan PM langsung di tempat tanpa pindah ke halaman Rencana Ops
    await page.click('button:has-text("Samakan PM Rencana = 2.550 PM")');
    await page.waitForSelector('text=diperbarui menjadi 2.550 PM');
    const roSaved = srv.log.posts.find(x => x.action === 'saveRencanaOps');
    assert(roSaved, 'saveRencanaOps harus langsung terpanggil dari Tahap 1');
    // Tahap 2: Rencana Operasional hari ini langsung tampil & bisa diajukan di tempat
    await page.click('button:has-text("2. Pengajuan & Absensi")');
    await page.waitForSelector('text=Tahap 2A · Rencana Operasional Hari Ini');
    await page.waitForSelector('text=Insentif PIC');
    await page.click('button:has-text("Ajukan 1 Baris Siap")');
    await page.waitForSelector('text=Ya, ajukan sekarang');
    await page.click('button:has-text("Batal")');
    // Tahap 4: Input Saldo VA Akhir langsung di tempat tanpa pindah ke halaman LPDH
    await page.click('button:has-text("4. Sinkron VA & LPDH")');
    await page.waitForSelector('text=Saldo Akhir Menurut Aplikasi');
    await page.click('button:has-text("Isi sama dengan aplikasi")');
    await page.click('button:has-text("Simpan Saldo VA Akhir")');
    await page.waitForSelector('text=tersimpan');
    const vaSaved = srv.log.urls.find(u => u.includes('action=saveSaldoLPDH'));
    assert(vaSaved && vaSaved.includes('saldo_va=9500000'), 'saveSaldoLPDH harus menyimpan 9500000 langsung dari Tahap 4: ' + vaSaved);
  });

  console.log(all ? 'SEMUA LULUS' : 'ADA YANG GAGAL');
  process.exit(all ? 0 : 1);
})();
