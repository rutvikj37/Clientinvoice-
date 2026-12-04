const router = require('express').Router();
const path = require('path');
const multer = require('multer');
const { db, DATA_DIR } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { stateCodeFor, STATES, HttpError } = require('../services/util');
const { DEFAULT_SUBJECT, DEFAULT_BODY, DEFAULT_WA, waConfigured } = require('../services/messaging');
const { nextDocNo, resetDocSequence, KINDS } = require('../services/documents');

const FIELDS = ['name', 'legal_name', 'gstin', 'pan', 'address', 'city', 'state', 'pincode', 'country', 'phone', 'email', 'website', 'tagline',
  'bank_name', 'bank_account', 'bank_ifsc', 'bank_branch', 'upi_id', 'currency',
  'invoice_prefix', 'quote_prefix', 'po_prefix', 'number_padding', 'default_due_days', 'quote_validity_days',
  'default_payment_terms', 'default_transport', 'default_place_of_supply', 'invoice_terms', 'quote_terms', 'po_terms', 'po_approval_required',
  'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_pass', 'smtp_from', 'wa_phone_number_id', 'wa_access_token',
  'email_subject_template', 'email_body_template', 'whatsapp_template'];

const fs = require('fs');
const uploadDir = path.join(DATA_DIR, 'uploads');
const imageUpload = (prefix) => multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `${prefix}-${req.companyId}-${Date.now()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /image\/(png|jpe?g)/.test(file.mimetype)),
});
const uploadLogo = imageUpload('logo');
const uploadSignature = imageUpload('signature');

function unlinkUpload(filename) {
  if (!filename) return;
  const p = path.join(uploadDir, path.basename(filename));
  try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch { /* ignore */ }
}

async function present(c) {
  return {
    ...c,
    smtp_pass: c.smtp_pass ? '********' : '',
    wa_access_token: c.wa_access_token ? '********' : '',
    whatsapp_api_enabled: waConfigured(c),
    next_numbers: {
      invoice: await nextDocNo(c.id, 'invoice'),
      quotation: await nextDocNo(c.id, 'quotation'),
      po: await nextDocNo(c.id, 'po'),
    },
    defaults: { email_subject_template: DEFAULT_SUBJECT, email_body_template: DEFAULT_BODY, whatsapp_template: DEFAULT_WA },
  };
}

router.get('/', async (req, res) => {
  res.json(await present(await db.prepare('SELECT * FROM companies WHERE id = ?').get(req.companyId)));
});

router.get('/states', (req, res) => res.json(Object.entries(STATES).map(([code, name]) => ({ code, name }))));

router.put('/', requireAdmin, async (req, res) => {
  const data = req.body || {};
  const sets = [], vals = [];
  for (const f of FIELDS) {
    if (!(f in data)) continue;
    if ((f === 'smtp_pass' || f === 'wa_access_token') && data[f] === '********') continue; // unchanged secret
    sets.push(`${f} = ?`);
    vals.push(data[f] === '' ? null : data[f]);
  }
  if (!data.name && 'name' in data) return res.status(400).json({ error: 'Company name is required' });
  if (sets.length) await db.prepare(`UPDATE companies SET ${sets.join(', ')} WHERE id = ?`).run(...vals, req.companyId);
  const c = await db.prepare('SELECT * FROM companies WHERE id = ?').get(req.companyId);
  await db.prepare('UPDATE companies SET state_code = ? WHERE id = ?').run(stateCodeFor(c.state, c.gstin), req.companyId);
  res.json(await present(await db.prepare('SELECT * FROM companies WHERE id = ?').get(req.companyId)));
});

router.post('/logo', requireAdmin, uploadLogo.single('logo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a PNG or JPG image under 2MB' });
  const prev = await db.prepare('SELECT logo_path FROM companies WHERE id = ?').get(req.companyId);
  await db.prepare('UPDATE companies SET logo_path = ? WHERE id = ?').run(req.file.filename, req.companyId);
  if (prev?.logo_path && prev.logo_path !== req.file.filename) unlinkUpload(prev.logo_path);
  res.json({ logo_path: req.file.filename });
});

/** Authorised-signatory image shown in the signature box on invoices, quotations and POs. */
router.post('/signature', requireAdmin, uploadSignature.single('signature'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a PNG or JPG signature under 2MB (transparent PNG works best)' });
  const prev = await db.prepare('SELECT signature_path FROM companies WHERE id = ?').get(req.companyId);
  await db.prepare('UPDATE companies SET signature_path = ? WHERE id = ?').run(req.file.filename, req.companyId);
  if (prev?.signature_path && prev.signature_path !== req.file.filename) unlinkUpload(prev.signature_path);
  res.json({ signature_path: req.file.filename });
});

router.delete('/signature', requireAdmin, async (req, res) => {
  const prev = await db.prepare('SELECT signature_path FROM companies WHERE id = ?').get(req.companyId);
  await db.prepare('UPDATE companies SET signature_path = NULL WHERE id = ?').run(req.companyId);
  unlinkUpload(prev?.signature_path);
  res.json({ ok: true, signature_path: null });
});

/** Reset invoice / quotation / PO number sequence so the next auto number starts from 001. */
router.post('/reset-sequence', requireAdmin, async (req, res) => {
  const kind = String(req.body?.kind || '');
  if (!KINDS[kind]) throw new HttpError(400, 'kind must be invoice, quotation, or po');
  const { next, free, blocking } = await resetDocSequence(req.companyId, kind);
  const company = await present(await db.prepare('SELECT * FROM companies WHERE id = ?').get(req.companyId));
  // Prefer the reset result for this kind so UI cannot show a stale next_numbers value.
  if (company.next_numbers) company.next_numbers[kind] = next;
  res.json({ ok: true, kind, next, free, blocking, company });
});

module.exports = router;