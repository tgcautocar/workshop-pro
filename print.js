// =========================================================================
// WORKSHOP PRO v7 — PRINT, PREVIEW, LOGO OPTIMIZER & HD IMAGE SHARE (print.js)
// =========================================================================

let lastPrintHTML = '';
let lastPrintMeta = { jobNo: 'Invoice', carNo: '', custPhone: '', custName: '' };
let _h2cPromise = null;
let _jspdfPromise = null;

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/[&<>"']/g, m => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[m]));
}

function fmt(n) {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

function fmt2(n) {
  return '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDateIN(iso) {
  if (!iso) return '-';
  const p = String(iso).split('-');
  return p.length === 3 ? (p[2] + '-' + p[1] + '-' + p[0]) : iso;
}

function numToIndianWords(num) {
  let n = Math.round(Math.abs(Number(num) || 0));
  if (n === 0) return 'Zero Rupees Only';
  const a = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const b = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const two = x => x < 20 ? a[x] : (b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : ''));
  let out = '';
  if (n >= 10000000) { out += two(Math.floor(n / 10000000)) + ' Crore '; n %= 10000000; }
  if (n >= 100000) { out += two(Math.floor(n / 100000)) + ' Lakh '; n %= 100000; }
  if (n >= 1000) { out += two(Math.floor(n / 1000)) + ' Thousand '; n %= 1000; }
  if (n >= 100) { out += a[Math.floor(n / 100)] + ' Hundred '; n %= 100; }
  if (n > 0) out += two(n) + ' ';
  return out.trim() + ' Rupees Only';
}

function calcLineDisc(qty, rate, dv, dt) {
  const gross = (Number(qty) || 0) * (Number(rate) || 0);
  return dt === 'PCT' ? Math.round(gross * (Number(dv) || 0)) / 100 : (Number(dv) || 0);
}

function calcLineNet(qty, rate, dv, dt) {
  const gross = (Number(qty) || 0) * (Number(rate) || 0);
  return Math.max(0, Math.round((gross - calcLineDisc(qty, rate, dv, dt)) * 100) / 100);
}

// ========== WHITE-SAFE IMAGE UPLOADER (LOGO & SIGNATURE) ==========
function handleImgUpload(inp, kind) {
  const file = inp.files && inp.files[0];
  if (!file) return;
  const key = kind === 'logo' ? 'logoData' : 'signData';
  const prevId = kind === 'logo' ? 'logoPrev' : 'signPrev';
  const clrId = kind === 'logo' ? 'logoClrBtn' : 'signClrBtn';
  const infoId = kind === 'logo' ? 'logoInfo' : 'signInfo';
  const maxDim = kind === 'logo' ? 240 : 200;

  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);

      let q = 0.88;
      let data = c.toDataURL('image/jpeg', q);
      while (data.length > 34000 && q > 0.35) {
        q -= 0.12;
        data = c.toDataURL('image/jpeg', q);
      }

      DB.settings[key] = data;
      document.getElementById(prevId).src = data;
      document.getElementById(prevId).classList.remove('hidden');
      document.getElementById(clrId).classList.remove('hidden');
      document.getElementById(infoId).textContent = Math.round(data.length / 1024) + ' KB saved';

      const patch = {};
      patch[key] = data;
      enqueue('saveSettings', [patch]);
      syncNow(true);
      toast((kind === 'logo' ? 'Logo' : 'Signature') + ' uploaded and saved.');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  inp.value = '';
}

function clearImg(kind) {
  const key = kind === 'logo' ? 'logoData' : 'signData';
  DB.settings[key] = '';
  document.getElementById(kind === 'logo' ? 'logoPrev' : 'signPrev').classList.add('hidden');
  document.getElementById(kind === 'logo' ? 'logoClrBtn' : 'signClrBtn').classList.add('hidden');
  document.getElementById(kind === 'logo' ? 'logoInfo' : 'signInfo').textContent = '';
  const patch = {};
  patch[key] = '';
  enqueue('saveSettings', [patch]);
  toast((kind === 'logo' ? 'Logo' : 'Signature') + ' removed.');
}

// ========== VYAPAR-STYLE CRISP INVOICE HTML ==========
function buildInvoiceHTML(j, isEst) {
  const s = DB.settings || {};
  const col = s.accentColor || '#7c6a1f';
  const fz = (s.fontSize || '12.5') + 'px';
  const isA5 = s.paperSize === 'A5';
  const showDisc = s.showPartDisc !== 'false';
  const title = isEst ? 'Estimate / Quotation' : (j.docType === 'SALE' ? 'Cash Memo / Bill' : 'Service Invoice');

  let lineDiscTotal = 0;
  let totalQty = 0;

  const pRows = (j.parts || []).map((p, idx) => {
    const q = Number(p.qty) || 0;
    const r = Number(p.rate) || 0;
    const dAmt = calcLineDisc(q, r, p.discVal, p.discType);
    const net = calcLineNet(q, r, p.discVal, p.discType);
    lineDiscTotal += dAmt;
    totalQty += q;
    const dTxt = dAmt > 0 ? (fmt2(dAmt) + (p.discType === 'PCT' ? ' (' + p.discVal + '%)' : '')) : '₹0.00';
    return `<tr>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${idx + 1}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;"><b>${esc(p.name)}</b></td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">${q}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${esc(p.unit || 'Pcs')}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">${fmt2(r)}</td>
      ${showDisc ? `<td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">${dTxt}</td>` : ''}
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;"><b>${fmt2(net)}</b></td>
    </tr>`;
  }).join('');

  const lRows = (j.labour || []).map((l, idx) => {
    const r = Number(l.rate) || 0;
    const dAmt = calcLineDisc(1, r, l.discVal, l.discType);
    const net = calcLineNet(1, r, l.discVal, l.discType);
    lineDiscTotal += dAmt;
    const dTxt = dAmt > 0 ? (fmt2(dAmt) + (l.discType === 'PCT' ? ' (' + l.discVal + '%)' : '')) : '₹0.00';
    return `<tr>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${idx + 1}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;"><b>${esc(l.name)}</b></td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">${fmt2(r)}</td>
      ${showDisc ? `<td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">${dTxt}</td>` : ''}
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;"><b>${fmt2(net)}</b></td>
    </tr>`;
  }).join('');

  const comDisc = Number(j.commonDiscAmt) || 0;
  const totalSaved = Math.round((lineDiscTotal + comDisc) * 100) / 100;
  const subAfterLine = (Number(j.partsSub) || 0) + (Number(j.labourSub) || 0);

  const jobPays = (DB.payments || []).filter(p => p.type === 'IN' && p.refId === j.id);
  const payModes = [...new Set(jobPays.map(p => p.mode))].join(' + ') || (j.balance > 0 ? 'Credit' : 'Cash');

  const upiStr = s.upiId ? `upi://pay?pa=${encodeURIComponent(s.upiId)}&pn=${encodeURIComponent(s.companyName || 'Workshop')}&cu=INR${j.balance > 0 ? '&am=' + j.balance : ''}` : '';
  const qrUrl = upiStr ? `https://api.qrserver.com/v1/create-qr-code/?size=110x110&margin=2&data=${encodeURIComponent(upiStr)}` : '';

  const thStyle = `background:${col};color:#ffffff;font-weight:700;padding:6.5px 7px;text-align:left;border:none;`;
  const thR = `background:${col};color:#ffffff;font-weight:700;padding:6.5px 7px;text-align:right;border:none;white-space:nowrap;`;
  const subRowTd = `padding:6px 7px;border-top:1.5px solid #64748b;border-bottom:1.5px solid #64748b;font-weight:800;background:#f8fafc;`;

  return `<div class="inv-root${isA5 ? ' a5-mode' : ''}" style="font-size:${fz};">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:10px;border-bottom:1.5px solid #cbd5e1;">
      <div style="flex:1;">
        <div style="font-size:20px;font-weight:800;color:#000;margin-bottom:2px;">${esc(s.companyName || 'My Auto Workshop')}</div>
        ${s.tagline ? `<div style="font-size:11px;font-weight:600;color:#334155;margin-bottom:3px;">${esc(s.tagline)}</div>` : ''}
        <div style="font-size:11px;color:#1f2937;line-height:1.45;">
          ${esc(s.address || '')}<br>
          ${s.phone ? `<b>Phone:</b> ${esc(s.phone)}` : ''}${s.phone && s.email ? ' &nbsp;|&nbsp; ' : ''}${s.email ? `<b>Email:</b> ${esc(s.email)}` : ''}
        </div>
      </div>
      ${s.showLogo !== 'false' && s.logoData ? `<div><img src="${s.logoData}" style="max-height:66px;max-width:135px;object-fit:contain;display:block;background:#fff;" alt="Logo"></div>` : ''}
    </div>

    <div style="text-align:center;font-size:18px;font-weight:800;color:${col};margin:11px 0 10px;letter-spacing:0.3px;">${title}</div>

    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:12px;">
      <div style="flex:1;">
        <div style="font-weight:800;color:#475569;font-size:11px;text-transform:uppercase;margin-bottom:2px;">Bill To</div>
        <div style="font-size:14px;font-weight:800;color:#000;">${esc(j.customerName)}</div>
        ${j.customerPhone ? `<div>Phone: ${esc(j.customerPhone)}</div>` : ''}
        ${s.showCarBox !== 'false' && (j.carNo || j.model) ? `
          <div style="margin-top:5px;padding-top:5px;border-top:1px dashed #cbd5e1;font-size:11.5px;">
            <b>Vehicle:</b> ${esc(j.carNo || '')} ${j.make || j.model ? `(${esc(((j.make || '') + ' ' + (j.model || '')).trim())})` : ''}
            ${j.odometer ? ` &nbsp;|&nbsp; <b>KM:</b> ${Number(j.odometer).toLocaleString('en-IN')}` : ''}
            ${j.fuelType ? ` &nbsp;|&nbsp; ${esc(j.fuelType)}` : ''}
          </div>` : ''}
      </div>
      <div style="text-align:right;min-width:185px;">
        <div><b>${isEst ? 'Estimate No.:' : 'Invoice No.:'}</b> ${esc(j.jobNo)}</div>
        <div><b>Date:</b> ${esc(fmtDateIN(j.date))}</div>
      </div>
    </div>

    ${j.parts && j.parts.length ? `
      <div style="font-size:11px;font-weight:800;color:${col};text-transform:uppercase;letter-spacing:0.4px;margin:8px 0 4px;">Spare Parts &amp; Oils</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px;font-size:${fz};">
        <thead><tr>
          <th style="${thStyle}width:28px;">#</th>
          <th style="${thStyle}">Item Name</th>
          <th style="${thR}width:48px;">Qty</th>
          <th style="${thStyle}width:44px;">Unit</th>
          <th style="${thR}width:84px;">Rate</th>
          ${showDisc ? `<th style="${thR}width:90px;">Discount</th>` : ''}
          <th style="${thR}width:92px;">Amount</th>
        </tr></thead>
        <tbody>
          ${pRows}
          <tr>
            <td style="${subRowTd}"></td>
            <td style="${subRowTd}">Parts Subtotal</td>
            <td style="${subRowTd}text-align:right;">${totalQty}</td>
            <td style="${subRowTd}"></td>
            <td style="${subRowTd}"></td>
            ${showDisc ? `<td style="${subRowTd}text-align:right;">${fmt2(lineDiscTotal)}</td>` : ''}
            <td style="${subRowTd}text-align:right;">${fmt2(j.partsSub)}</td>
          </tr>
        </tbody>
      </table>` : ''}

    ${j.labour && j.labour.length ? `
      <div style="font-size:11px;font-weight:800;color:${col};text-transform:uppercase;letter-spacing:0.4px;margin:8px 0 4px;">Labour &amp; Services</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px;font-size:${fz};">
        <thead><tr>
          <th style="${thStyle}width:28px;">#</th>
          <th style="${thStyle}">Service Description</th>
          <th style="${thR}width:90px;">Charge</th>
          ${showDisc ? `<th style="${thR}width:90px;">Discount</th>` : ''}
          <th style="${thR}width:92px;">Amount</th>
        </tr></thead>
        <tbody>
          ${lRows}
          <tr>
            <td style="${subRowTd}"></td>
            <td style="${subRowTd}">Labour Subtotal</td>
            <td style="${subRowTd}"></td>
            ${showDisc ? `<td style="${subRowTd}"></td>` : ''}
            <td style="${subRowTd}text-align:right;">${fmt2(j.labourSub)}</td>
          </tr>
        </tbody>
      </table>` : ''}

    <div class="inv-keep-together">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-top:14px;">
      <div style="flex:1.15;font-size:11px;color:#111827;">
        <div style="font-weight:800;margin-bottom:2px;">Amount In Words</div>
        <div style="font-weight:600;margin-bottom:9px;">${esc(numToIndianWords(j.grandTotal))}</div>
        ${s.showNextServ !== 'false' && (j.nextServKm || j.nextServDate) ? `
          <div style="border:1px solid ${col};border-radius:5px;padding:5px 8px;margin-bottom:8px;display:inline-block;">
            <b>Next Service Due:</b> ${j.nextServKm ? esc(j.nextServKm) + ' km' : ''} ${j.nextServDate ? ' / ' + fmtDateIN(j.nextServDate) : ''}
          </div>` : ''}
        ${s.showTerms !== 'false' && s.terms ? `
          <div style="font-weight:800;margin-top:4px;margin-bottom:2px;">Terms &amp; Conditions</div>
          <div style="white-space:pre-line;color:#334155;font-size:10.5px;line-height:1.45;">${esc(s.terms)}</div>` : ''}
      </div>

      <div style="width:240px;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <tr><td style="padding:4.5px 7px;border:none;">Sub Total</td><td style="padding:4.5px 7px;border:none;text-align:right;">${fmt2(subAfterLine)}</td></tr>
          ${comDisc > 0 ? `<tr><td style="padding:4.5px 7px;border:none;">Extra Discount</td><td style="padding:4.5px 7px;border:none;text-align:right;">- ${fmt2(comDisc)}</td></tr>` : ''}
          <tr><td style="background:${col};color:#ffffff;font-weight:800;font-size:13.5px;padding:7px 8px;border:none;">Total</td><td style="background:${col};color:#ffffff;font-weight:800;font-size:13.5px;padding:7px 8px;border:none;text-align:right;">${fmt2(j.grandTotal)}</td></tr>
          ${!isEst ? `
            <tr><td style="padding:4.5px 7px;border:none;">Received</td><td style="padding:4.5px 7px;border:none;text-align:right;">${fmt2(j.paidTotal)}</td></tr>
            <tr><td style="padding:4.5px 7px;border-top:1px solid #cbd5e1;"><b>Balance</b></td><td style="padding:4.5px 7px;border-top:1px solid #cbd5e1;text-align:right;"><b>${fmt2(j.balance)}</b></td></tr>
            <tr><td style="padding:4.5px 7px;border:none;">Payment Mode</td><td style="padding:4.5px 7px;border:none;text-align:right;">${esc(payModes)}</td></tr>` : ''}
          ${totalSaved > 0 ? `<tr><td style="padding:4.5px 7px;border-top:1px solid #cbd5e1;color:#15803d;font-weight:700;">You Saved</td><td style="padding:4.5px 7px;border-top:1px solid #cbd5e1;color:#15803d;font-weight:700;text-align:right;">${fmt2(totalSaved)}</td></tr>` : ''}
        </table>
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:22px;gap:16px;">
      <div>
        ${s.showUpi !== 'false' && s.upiId ? `
          <div style="display:flex;align-items:center;gap:10px;">
            <img src="${qrUrl}" crossorigin="anonymous" class="qr-ext-img" style="width:74px;height:74px;border:1px solid #cbd5e1;padding:2px;background:#fff;display:block;" onerror="this.style.display='none'">
            <div style="font-size:10.5px;">
              <div style="font-weight:800;color:${col};">UPI SCAN TO PAY</div>
              <div style="font-weight:700;">${esc(s.upiId)}</div>
            </div>
          </div>` : ''}
      </div>
      ${s.showSign !== 'false' ? `
        <div style="text-align:center;min-width:175px;">
          <div style="font-size:11.5px;font-weight:700;color:#1e293b;">For, ${esc(s.companyName || 'Workshop')}</div>
          <div style="height:48px;display:flex;align-items:center;justify-content:center;">
            ${s.showSignImg !== 'false' && s.signData ? `<img src="${s.signData}" style="max-height:46px;max-width:140px;object-fit:contain;display:block;margin:0 auto;" alt="Signature">` : ''}
          </div>
          <div style="border-top:1px solid #64748b;padding-top:3px;font-size:11px;font-weight:700;">Authorized Signatory</div>
        </div>` : ''}
    </div>
    </div>
  </div>`;
}

// ========== MECHANIC COPY (CUSTOMER PRIVACY PROTECTED) ==========
function buildMechanicHTML(j) {
  const s = DB.settings || {};
  return `<div class="inv-root" style="font-size:12.5px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:12px;">
      <div>
        <div style="font-size:19px;font-weight:800;">${esc(s.companyName || 'Workshop')}</div>
        <div style="font-size:11px;font-weight:700;color:#475569;">MECHANIC WORK SHEET — CUSTOMER DETAILS HIDDEN</div>
      </div>
      <div style="text-align:right;">
        <div><b>Job No:</b> ${esc(j.jobNo)}</div>
        <div><b>Date:</b> ${esc(fmtDateIN(j.date))}</div>
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:12px;">
      <tr>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Car No:</b> ${esc(j.carNo)}</td>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Vehicle:</b> ${esc(j.make)} ${esc(j.model)}</td>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Fuel / Colour:</b> ${esc(j.fuelType)} / ${esc(j.colour || '-')}</td>
      </tr>
      <tr>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Odometer:</b> ${j.odometer ? Number(j.odometer).toLocaleString('en-IN') + ' km' : '-'}</td>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Fuel Level:</b> ${esc(j.fuelLevel || '-')}</td>
        <td style="border:1px solid #94a3b8;padding:7px;"><b>Technician:</b> ${esc(j.mechanics || '-')}</td>
      </tr>
      <tr><td colspan="3" style="border:1px solid #94a3b8;padding:7px;"><b>Inventory Check:</b> ${esc(j.checkItems || 'None')}</td></tr>
    </table>

    <div style="border:1.5px solid #0f172a;border-radius:6px;padding:10px 12px;margin-bottom:14px;">
      <div style="font-weight:800;margin-bottom:4px;">CUSTOMER COMPLAINTS</div>
      <ol style="margin:0 0 0 18px;padding:0;">${(j.complaints || []).map(c => `<li style="margin:3px 0;">${esc(c)}</li>`).join('') || '<li>General Inspection</li>'}</ol>
      ${j.note ? `<div style="margin-top:8px;"><b>Remarks:</b> ${esc(j.note)}</div>` : ''}
    </div>

    <div style="font-weight:800;margin-bottom:6px;">PARTS USED &amp; WORK DONE</div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr>
        <th style="background:#0f172a;color:#fff;padding:6px;width:36px;border:1px solid #0f172a;">#</th>
        <th style="background:#0f172a;color:#fff;padding:6px;border:1px solid #0f172a;">Part / Oil / Work Description</th>
        <th style="background:#0f172a;color:#fff;padding:6px;width:72px;border:1px solid #0f172a;">Qty</th>
        <th style="background:#0f172a;color:#fff;padding:6px;width:150px;border:1px solid #0f172a;">Notes</th>
      </tr></thead>
      <tbody>
        ${Array.from({ length: 12 }).map((_, i) => `<tr style="height:26px;"><td style="border:1px solid #94a3b8;padding:5px;">${i + 1}</td><td style="border:1px solid #94a3b8;"></td><td style="border:1px solid #94a3b8;"></td><td style="border:1px solid #94a3b8;"></td></tr>`).join('')}
      </tbody>
    </table>

    <div style="display:flex;justify-content:space-between;margin-top:34px;font-weight:700;">
      <div>Mechanic Sign: ______________________</div>
      <div>Supervisor Sign: ______________________</div>
    </div>
  </div>`;
}

// ========== PREVIEW, DIRECT PRINT & HD WHATSAPP IMAGE SHARE ==========
function ensurePreviewPdfBtn() {
  const imgBtn = document.getElementById('btnShareImg');
  if (!imgBtn || document.getElementById('btnSharePdf')) return;
  const pdfBtn = document.createElement('button');
  pdfBtn.id = 'btnSharePdf';
  pdfBtn.className = 'btn btn-warn btn-sm';
  pdfBtn.textContent = 'Share PDF (WA)';
  pdfBtn.onclick = shareBillPdf;
  imgBtn.insertAdjacentElement('afterend', pdfBtn);
}

function openPreviewModal(html, title, meta) {
  lastPrintHTML = html;
  lastPrintMeta = meta || { jobNo: 'Invoice', carNo: '', custPhone: '', custName: '' };
  document.getElementById('prevTitle').textContent = title || 'Invoice Preview';
  document.getElementById('previewBody').innerHTML = html;
  document.getElementById('printArea').innerHTML = html;
  ensurePreviewPdfBtn();
  openModal('previewModal');
}

function printCustomerDoc(id, forceEst) {
  const j = DB.jobs.find(x => x.id === id);
  if (!j) return;
  const isEst = !!(forceEst || j.status === 'ESTIMATE' || j.docType === 'EST');
  const html = buildInvoiceHTML(j, isEst);
  openPreviewModal(html, (isEst ? 'Estimate: ' : 'Invoice: ') + j.jobNo, {
    jobNo: j.jobNo, carNo: j.carNo, custPhone: j.customerPhone, custName: j.customerName
  });
}

function printMechanicCopy(id) {
  const j = DB.jobs.find(x => x.id === id);
  if (!j) return;
  const html = buildMechanicHTML(j);
  openPreviewModal(html, 'Mechanic Sheet: ' + j.jobNo, {
    jobNo: 'Mech_' + j.jobNo, carNo: j.carNo, custPhone: '', custName: ''
  });
}

function testPrintLayout() {
  const sample = {
    id: 'SAMPLE', jobNo: '531', docType: 'JOB', date: todayStr(),
    customerName: 'Sample Customer', customerPhone: '9876543210',
    carNo: 'GJ05AB1234', make: 'Hyundai', model: 'i20', fuelType: 'Diesel',
    odometer: 52400, mechanics: 'Technician 1',
    parts: [
      { name: 'Engine Oil 5W-30 Synthetic', qty: 3.5, unit: 'Ltr', rate: 638, discVal: 0, discType: 'RS' },
      { name: 'Oil Filter - Hyundai i20 Diesel', qty: 1, unit: 'Pcs', rate: 380, discVal: 30, discType: 'RS' },
      { name: 'Red Coolant', qty: 1, unit: 'Ltr', rate: 340, discVal: 5, discType: 'PCT' }
    ],
    labour: [{ name: 'General Service', rate: 1450, discVal: 0, discType: 'RS' }],
    partsSub: 2906, labourSub: 1450, commonDiscAmt: 56, grandTotal: 4300,
    paidTotal: 4300, balance: 0, nextServKm: '62400', nextServDate: ''
  };
  openPreviewModal(buildInvoiceHTML(sample, false), 'Sample Invoice Preview', {
    jobNo: 'Sample531', carNo: 'GJ05AB1234', custPhone: '', custName: 'Sample Customer'
  });
}

function doDirectPrint() {
  const area = document.getElementById('printArea');
  area.innerHTML = lastPrintHTML;
  const hadModalOpen = document.body.classList.contains('modal-open');
  document.body.classList.remove('modal-open');

  const restore = () => {
    if (hadModalOpen && anyModalOpen()) document.body.classList.add('modal-open');
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);

  const imgs = Array.from(area.querySelectorAll('img'));
  Promise.all(imgs.map(im => im.complete ? Promise.resolve() : new Promise(r => { im.onload = r; im.onerror = r; setTimeout(r, 1000); })))
    .then(() => setTimeout(() => { window.print(); setTimeout(restore, 1500); }, 150));
}

function ensureHtml2Canvas() {
  if (typeof window.html2canvas !== 'undefined') return Promise.resolve();
  if (_h2cPromise) return _h2cPromise;
  _h2cPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    sc.crossOrigin = 'anonymous';
    sc.onload = () => resolve();
    sc.onerror = () => { _h2cPromise = null; reject(new Error('Failed to load image library. Check internet connection.')); };
    document.head.appendChild(sc);
  });
  return _h2cPromise;
}

function ensureJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
  if (_jspdfPromise) return _jspdfPromise;
  _jspdfPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    sc.crossOrigin = 'anonymous';
    sc.onload = () => resolve();
    sc.onerror = () => { _jspdfPromise = null; reject(new Error('Failed to load PDF library. Check internet connection.')); };
    document.head.appendChild(sc);
  });
  return _jspdfPromise;
}

async function renderHTMLToCanvasData(htmlStr) {
  await ensureHtml2Canvas();
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#ffffff;z-index:-1;';
  stage.innerHTML = htmlStr;
  document.body.appendChild(stage);

  const root = stage.querySelector('.inv-root') || stage.firstElementChild;
  if (root) {
    root.style.width = '794px';
    root.style.maxWidth = 'none';
    root.style.padding = '26px 28px';
    root.style.border = 'none';
    root.style.boxShadow = 'none';
    root.style.margin = '0';
  }
  const imgs = Array.from(stage.querySelectorAll('img'));
  await Promise.all(imgs.map(im => im.complete ? Promise.resolve() : new Promise(r => { im.onload = r; im.onerror = r; setTimeout(r, 2500); })));

  // Collect clean row/section break Y-coordinates (at scale 2) so multi-page A4 PDF never cuts text mid-line
  const targetEl = root || stage;
  const rootRect = targetEl.getBoundingClientRect();
  const scale = 2;
  const breakSet = new Set();
  targetEl.querySelectorAll('tr, .inv-keep-together').forEach(el => {
    const r = el.getBoundingClientRect();
    const topY = Math.round((r.top - rootRect.top) * scale);
    const botY = Math.round((r.bottom - rootRect.top) * scale);
    if (topY > 0) breakSet.add(topY);
    if (botY > 0) breakSet.add(botY);
  });
  const breakYs = Array.from(breakSet).sort((a, b) => a - b);

  async function capture(hideQr) {
    if (hideQr) stage.querySelectorAll('.qr-ext-img').forEach(x => { x.style.display = 'none'; });
    const canvas = await window.html2canvas(targetEl, {
      scale, useCORS: true, allowTaint: false, backgroundColor: '#ffffff', logging: false
    });
    // Test CORS cleanliness
    canvas.toDataURL('image/jpeg', 0.5);
    return canvas;
  }

  let canvas;
  try { canvas = await capture(false); }
  catch (e) { canvas = await capture(true); }
  finally { document.body.removeChild(stage); }

  return { canvas, breakYs };
}

async function renderHTMLToPngBlob(htmlStr) {
  const { canvas } = await renderHTMLToCanvasData(htmlStr);
  return await new Promise((resolve, reject) => {
    try { canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image export failed')), 'image/png', 0.95); }
    catch (e) { reject(e); }
  });
}

async function renderHTMLToPdfBlob(htmlStr) {
  await Promise.all([ensureHtml2Canvas(), ensureJsPDF()]);
  const { canvas, breakYs } = await renderHTMLToCanvasData(htmlStr);
  const { jsPDF } = window.jspdf;

  const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
  const marginX = 10;
  const marginY = 10;
  const usableW = 210 - marginX * 2; // 190mm full A4 width
  const usableH = 297 - marginY * 2; // 277mm full A4 height
  const pxPerMm = canvas.width / usableW;
  const maxPagePx = Math.floor(usableH * pxPerMm);

  let curY = 0;
  let pageNum = 0;

  while (curY < canvas.height - 2) {
    let nextY = Math.min(curY + maxPagePx, canvas.height);

    // Snap page break to a clean row boundary if more pages remain
    if (nextY < canvas.height) {
      const minBreakY = curY + Math.floor(maxPagePx * 0.45);
      let bestBreak = -1;
      for (let i = 0; i < breakYs.length; i++) {
        const y = breakYs[i];
        if (y >= minBreakY && y <= nextY) bestBreak = y;
      }
      if (bestBreak > curY) nextY = bestBreak;
    }

    const sliceH = Math.max(1, nextY - curY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceH;
    const sctx = sliceCanvas.getContext('2d');
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    sctx.drawImage(canvas, 0, curY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);

    if (pageNum > 0) pdf.addPage('a4', 'p');
    const sliceMmH = sliceH / pxPerMm;
    pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', marginX, marginY, usableW, sliceMmH, undefined, 'FAST');

    curY = nextY;
    pageNum++;
  }

  return pdf.output('blob');
}

function getSafeShareName(meta, ext) {
  const safeNo = String((meta && meta.jobNo) || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeCar = String((meta && meta.carNo) || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    safeNo,
    safeCar,
    fileName: 'Bill_' + safeNo + (safeCar ? '_' + safeCar : '') + '.' + ext
  };
}

async function shareBillImageCore(htmlStr, meta) {
  toast('Generating HD invoice image...');
  try {
    const blob = await renderHTMLToPngBlob(htmlStr);
    const { safeNo, safeCar, fileName } = getSafeShareName(meta, 'png');
    const file = new File([blob], fileName, { type: 'image/png' });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: (DB.settings.companyName || 'Workshop') + ' - ' + safeNo,
          text: (DB.settings.companyName || 'Workshop') + ' Invoice ' + safeNo + (safeCar ? ' (' + safeCar + ')' : '')
        });
        toast('Invoice image shared.');
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    let copied = false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        copied = true;
      } catch (e) {}
    }
    toast(copied ? 'Image downloaded & copied! Paste directly in WhatsApp.' : 'HD Invoice image saved to Downloads.');
  } catch (err) {
    alert('Image share error: ' + (err && err.message ? err.message : err));
  }
}

async function shareBillPdfCore(htmlStr, meta) {
  toast('Generating A4 PDF...');
  try {
    const blob = await renderHTMLToPdfBlob(htmlStr);
    const { safeNo, safeCar, fileName } = getSafeShareName(meta, 'pdf');
    const file = new File([blob], fileName, { type: 'application/pdf' });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: (DB.settings.companyName || 'Workshop') + ' - ' + safeNo,
          text: (DB.settings.companyName || 'Workshop') + ' Invoice ' + safeNo + (safeCar ? ' (' + safeCar + ')' : '')
        });
        toast('Invoice PDF shared.');
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('A4 PDF downloaded! Ready to send on WhatsApp.');
  } catch (err) {
    alert('PDF share error: ' + (err && err.message ? err.message : err));
  }
}

function shareBillImage() {
  if (!lastPrintHTML) return;
  shareBillImageCore(lastPrintHTML, lastPrintMeta);
}

function shareBillPdf() {
  if (!lastPrintHTML) return;
  shareBillPdfCore(lastPrintHTML, lastPrintMeta);
}

function shareJobBillImage(jobId) {
  const j = DB.jobs.find(x => x.id === jobId);
  if (!j) return;
  const isEst = j.status === 'ESTIMATE' || j.docType === 'EST';
  const html = buildInvoiceHTML(j, isEst);
  lastPrintHTML = html;
  lastPrintMeta = { jobNo: j.jobNo, carNo: j.carNo, custPhone: j.customerPhone, custName: j.customerName };
  shareBillImageCore(html, lastPrintMeta);
}

function shareJobBillPdf(jobId) {
  const j = DB.jobs.find(x => x.id === jobId);
  if (!j) return;
  const isEst = j.status === 'ESTIMATE' || j.docType === 'EST';
  const html = buildInvoiceHTML(j, isEst);
  lastPrintHTML = html;
  lastPrintMeta = { jobNo: j.jobNo, carNo: j.carNo, custPhone: j.customerPhone, custName: j.customerName };
  shareBillPdfCore(html, lastPrintMeta);
}

// ========== WHATSAPP TEXT SHARE / REMINDER ==========
function waReminder(jobId, mode) {
  const j = DB.jobs.find(x => x.id === jobId);
  if (!j) return;
  const s = DB.settings || {};
  let ph = String(j.customerPhone || '').replace(/\D/g, '');
  if (ph.length === 10) ph = '91' + ph;

  const lines = ['*' + (s.companyName || 'Auto Workshop') + '*'];
  if (mode === 'BAL') {
    lines.push(`Hello ${j.customerName},`);
    lines.push(`Your pending balance for *${j.carNo || 'Bill'}* (${j.jobNo}) is *${fmt(j.balance)}*.`);
    if (s.upiId) lines.push('UPI ID: ' + s.upiId);
  } else if (mode === 'DUE') {
    lines.push(`Hello ${j.customerName},`);
    lines.push(`Your vehicle *${j.carNo} (${j.model})* is due for its next service (${fmtDateIN(j.nextServDate) || j.nextServKm + ' km'}). Reply to book a slot.`);
  } else {
    const isEst = j.status === 'ESTIMATE' || j.docType === 'EST';
    lines.push(`${isEst ? 'ESTIMATE' : 'INVOICE'}: ${j.jobNo} | Date: ${fmtDateIN(j.date)}`);
    if (j.carNo || j.model) lines.push(`Vehicle: ${j.carNo} ${j.model} (${j.odometer || '-'} km)`);
    lines.push('------------------');
    if (j.partsSub) lines.push('Parts & Oils: ' + fmt(j.partsSub));
    if (j.labourSub) lines.push('Labour: ' + fmt(j.labourSub));
    if (j.commonDiscAmt) lines.push('Discount: -' + fmt(j.commonDiscAmt));
    lines.push('*Total: ' + fmt(j.grandTotal) + '*');
    if (!isEst) lines.push(`Paid: ${fmt(j.paidTotal)} | *Balance: ${fmt(j.balance)}*`);
    if (j.status === 'READY') lines.push('\nYour vehicle is ready for delivery.');
    if (s.upiId && j.balance > 0) lines.push('UPI: ' + s.upiId);
  }
  window.open('https://wa.me/' + ph + '?text=' + encodeURIComponent(lines.join('\n')), '_blank');
}
