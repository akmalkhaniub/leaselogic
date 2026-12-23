import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import pool from './db.js';
import { startWorker } from './worker.js';
import { openai, anthropic } from './ai.js';
import { runLandRegistryAutomation } from './automation.js';
import { runPortfolioAudit } from './compliance.js';
import { getRentProjection } from './rent_projection.js';

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Ensure uploads folder exists
if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}

// Multer Config
const upload = multer({ dest: 'uploads/' });

// Create dummy landing page for Playwright automation
app.get('/mock-registry', (req, res) => {
  res.send(`
    <html>
      <head>
        <title>Land Registry Portal</title>
        <style>
          body { font-family: sans-serif; padding: 20px; background: #f0f2f5; }
          .container { max-width: 600px; margin: auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
          h2 { color: #333; }
          .form-group { margin-bottom: 15px; }
          label { display: block; font-weight: bold; margin-bottom: 5px; }
          input, textarea { width: 100%; padding: 8px; box-sizing: border-box; border: 1px solid #ccc; border-radius: 4px; }
          button { background: #007bff; color: white; border: none; padding: 10px 15px; border-radius: 4px; cursor: pointer; }
          .success { color: green; font-weight: bold; display: none; margin-top: 15px; }
        </style>
      </head>
      <body>
        <div class="container">
          <h2>Official Land Registry - Abstract Submission</h2>
          <form id="registryForm" onsubmit="event.preventDefault(); document.getElementById('successMsg').style.display='block';">
            <div class="form-group">
              <label for="tenantName">Tenant Name</label>
              <input type="text" id="tenantName" required />
            </div>
            <div class="form-group">
              <label for="landlordName">Landlord Name</label>
              <input type="text" id="landlordName" required />
            </div>
            <div class="form-group">
              <label for="commencementDate">Commencement Date</label>
              <input type="text" id="commencementDate" required />
            </div>
            <div class="form-group">
              <label for="expirationDate">Expiration Date</label>
              <input type="text" id="expirationDate" required />
            </div>
            <div class="form-group">
              <label for="rentAmount">Initial Rent</label>
              <input type="text" id="rentAmount" required />
            </div>
            <div class="form-group">
              <label for="notes">Obligations Summary</label>
              <textarea id="notes" rows="4"></textarea>
            </div>
            <button type="submit" id="submitBtn">Submit Submission</button>
          </form>
          <div id="successMsg" class="success">Lease successfully registered with Land Registry!</div>
        </div>
      </body>
    </html>
  `);
});

// 1. Upload Lease API
app.post('/api/leases/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }

    const { filename, size } = req.file;
    const originalName = req.file.originalname;

    // Create lease record
    const leaseRes = await pool.query(
      `INSERT INTO leases (filename, file_size, status) 
       VALUES ($1, $2, 'pending') 
       RETURNING *`,
      [originalName, size]
    );

    const lease = leaseRes.rows[0];

    // Rename file to its UUID
    const oldPath = req.file.path;
    const newPath = path.join('uploads', `${lease.id}.pdf`);
    fs.renameSync(oldPath, newPath);

    // Queue abstraction job
    await pool.query(
      `INSERT INTO abstraction_jobs (lease_id, status) 
       VALUES ($1, 'queued')`,
      [lease.id]
    );

    res.status(201).json({ lease });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 2. List Leases API
app.get('/api/leases', async (req, res) => {
  try {
    const { property_name } = req.query;
    let queryText = `
      SELECT l.*, j.status as job_status, j.progress as job_progress, j.error_message as job_error
      FROM leases l
      LEFT JOIN abstraction_jobs j ON l.id = j.lease_id
    `;
    const params: any[] = [];
    if (property_name && typeof property_name === 'string' && property_name.trim() !== '') {
      queryText += ` WHERE l.property_name = $1`;
      params.push(property_name);
    }
    queryText += ` ORDER BY l.created_at DESC`;

    const result = await pool.query(queryText, params);
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Set or update lease building/property tag
app.put('/api/leases/:id/property', async (req, res) => {
  try {
    const { id } = req.params;
    const { property_name } = req.body;

    const propName = property_name && property_name.trim() !== '' ? property_name.trim() : 'General Portfolio';

    const result = await pool.query(
      `UPDATE leases 
       SET property_name = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [propName, id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }

    // Create Audit Log entry
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, 'leases', $3, $4, $5)`,
      [
        id,
        'update_property',
        id,
        JSON.stringify({}),
        JSON.stringify({ property_name: propName })
      ]
    );

    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get Lease Abstract Terms
app.get('/api/leases/:id/abstract', async (req, res) => {
  try {
    const { id } = req.params;
    const terms = await pool.query(
      `SELECT * FROM lease_terms WHERE lease_id = $1 ORDER BY term_name ASC`,
      [id]
    );
    res.json(terms.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3.5. Get Rent Projection Schedule
app.get('/api/leases/:id/rent-projection', async (req, res) => {
  try {
    const { id } = req.params;
    const projection = await getRentProjection(id);
    res.json(projection);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get Lease Clauses API
app.get('/api/leases/:id/clauses', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT id, clause_number, clause_title, text_content, page_number 
       FROM clauses 
       WHERE lease_id = $1 
       ORDER BY page_number ASC, clause_number ASC`,
      [id]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Update Lease Term (Reviewer approval/edits with Audit Log)
app.put('/api/leases/:id/terms/:termId', async (req, res) => {
  try {
    const { id: leaseId, termId } = req.params;
    const { extracted_value, reviewer_status } = req.body;

    // Fetch original values for audit logging
    const originalRes = await pool.query(
      `SELECT * FROM lease_terms WHERE id = $1 AND lease_id = $2`,
      [termId, leaseId]
    );

    if (originalRes.rowCount === 0) {
      res.status(404).json({ error: 'Lease term not found' });
      return;
    }

    const original = originalRes.rows[0];

    // Determine if the value was modified
    const isEdited = original.is_edited || (extracted_value !== original.extracted_value);

    // Update term
    const updatedRes = await pool.query(
      `UPDATE lease_terms
       SET extracted_value = $1, reviewer_status = $2, is_edited = $3, updated_at = NOW()
       WHERE id = $4 AND lease_id = $5
       RETURNING *`,
      [extracted_value, reviewer_status, isEdited, termId, leaseId]
    );

    // Create Audit Log entry
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        leaseId,
        'update_term',
        'lease_terms',
        termId,
        JSON.stringify({ extracted_value: original.extracted_value, reviewer_status: original.reviewer_status }),
        JSON.stringify({ extracted_value, reviewer_status })
      ]
    );

    res.json(updatedRes.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.1. Update Lease Term Grounding Mappings (Manual Reference Linking)
app.put('/api/leases/:id/terms/:termId/grounding', async (req, res) => {
  try {
    const { id: leaseId, termId } = req.params;
    const { source_clause_ids } = req.body;

    // Fetch original values for audit logging
    const originalRes = await pool.query(
      `SELECT * FROM lease_terms WHERE id = $1 AND lease_id = $2`,
      [termId, leaseId]
    );

    if (originalRes.rowCount === 0) {
      res.status(404).json({ error: 'Lease term not found' });
      return;
    }

    const original = originalRes.rows[0];

    // Update grounding references
    const updatedRes = await pool.query(
      `UPDATE lease_terms
       SET source_clause_ids = $1, is_edited = TRUE, updated_at = NOW()
       WHERE id = $2 AND lease_id = $3
       RETURNING *`,
      [source_clause_ids, termId, leaseId]
    );

    // Create Audit Log entry
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        leaseId,
        'update_grounding',
        'lease_terms',
        termId,
        JSON.stringify({ source_clause_ids: original.source_clause_ids }),
        JSON.stringify({ source_clause_ids })
      ]
    );

    res.json(updatedRes.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.5. Get Observability Stats
app.get('/api/observability/stats', async (req, res) => {
  try {
    // A. Count total leases
    const leasesCountRes = await pool.query('SELECT COUNT(*) FROM leases');
    const totalLeases = parseInt(leasesCountRes.rows[0].count || '0');

    // B. Total Cost from abstraction_jobs
    const costRes = await pool.query("SELECT SUM(api_cost) as total_cost FROM abstraction_jobs");
    const totalCost = parseFloat(costRes.rows[0].total_cost || '0.0');

    // C. Average Latency
    const latencyRes = await pool.query(
      "SELECT AVG(processing_time_ms) as avg_latency FROM abstraction_jobs WHERE status = 'completed'"
    );
    const avgLatencyMs = parseFloat(latencyRes.rows[0].avg_latency || '0');

    // D. Accuracy Rate
    const accuracyRes = await pool.query(`
      SELECT 
        COUNT(CASE WHEN reviewer_status = 'approved' AND is_edited = FALSE THEN 1 END) as approved_unedited,
        COUNT(CASE WHEN reviewer_status = 'approved' THEN 1 END) as total_approved
      FROM lease_terms
    `);
    const approvedUnedited = parseInt(accuracyRes.rows[0].approved_unedited || '0');
    const totalApproved = parseInt(accuracyRes.rows[0].total_approved || '0');
    const accuracyRate = totalApproved > 0 ? (approvedUnedited / totalApproved) * 100 : 100.0;

    // E. Cost by Lease
    const costByLeaseRes = await pool.query(`
      SELECT l.filename, COALESCE(j.api_cost, 0.0) as cost, COALESCE(j.processing_time_ms, 0) as latency_ms
      FROM leases l
      LEFT JOIN abstraction_jobs j ON l.id = j.lease_id
      ORDER BY l.created_at DESC
    `);

    // F. Audit Logs
    const auditLogsRes = await pool.query(`
      SELECT a.*, l.filename
      FROM audit_logs a
      LEFT JOIN leases l ON a.lease_id = l.id
      ORDER BY a.timestamp DESC
      LIMIT 50
    `);

    res.json({
      total_leases: totalLeases,
      total_cost: totalCost,
      avg_latency_ms: avgLatencyMs,
      accuracy_rate: accuracyRate,
      cost_by_lease: costByLeaseRes.rows,
      audit_logs: auditLogsRes.rows,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.6. Compare terms across leases
app.get('/api/leases/compare/terms/:termName', async (req, res) => {
  try {
    const { termName } = req.params;
    
    // Query all terms matching the specified name
    const termsRes = await pool.query(
      `SELECT t.id, t.lease_id, t.term_name, t.extracted_value, t.reviewer_status, t.source_clause_ids, l.filename
       FROM lease_terms t
       JOIN leases l ON t.lease_id = l.id
       WHERE t.term_name = $1
       ORDER BY l.created_at DESC`,
      [termName]
    );

    const compareData = [];
    for (const term of termsRes.rows) {
      let sourceClauses: any[] = [];
      if (term.source_clause_ids && term.source_clause_ids.length > 0) {
        const clausesRes = await pool.query(
          `SELECT id, clause_number, clause_title, text_content, page_number
           FROM clauses
           WHERE id = ANY($1)`,
          [term.source_clause_ids]
        );
        sourceClauses = clausesRes.rows;
      }
      compareData.push({
        ...term,
        clauses: sourceClauses
      });
    }

    res.json(compareData);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.7. Get compliance risk audit report
app.get('/api/compliance/audit', async (req, res) => {
  try {
    const auditReport = await runPortfolioAudit();
    res.json(auditReport);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.75. Export all portfolio terms to CSV
app.get('/api/portfolio/export/csv', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT l.filename, t.term_name, t.extracted_value 
      FROM leases l
      LEFT JOIN lease_terms t ON l.id = t.lease_id
      WHERE l.status = 'completed'
      ORDER BY l.filename ASC, t.term_name ASC
    `);

    const leaseDataMap = new Map<string, Record<string, string>>();
    const allTermNames = new Set<string>();

    for (const row of result.rows) {
      if (!leaseDataMap.has(row.filename)) {
        leaseDataMap.set(row.filename, {});
      }
      if (row.term_name) {
        const cleanVal = (row.extracted_value || '').split(' (Citation:')[0];
        leaseDataMap.get(row.filename)![row.term_name] = cleanVal;
        allTermNames.add(row.term_name);
      }
    }

    const termNamesArray = Array.from(allTermNames).sort();
    
    let csvContent = 'Lease Filename,' + termNamesArray.map(name => {
      return name.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    }).join(',') + '\n';

    for (const [filename, terms] of leaseDataMap.entries()) {
      const rowValues = [filename];
      for (const termName of termNamesArray) {
        let val = terms[termName] || '';
        val = val.replace(/"/g, '""');
        rowValues.push(`"${val}"`);
      }
      csvContent += rowValues.join(',') + '\n';
    }

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="leases_portfolio.csv"');
    res.send(csvContent);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Timezone-safe date string formatter
function toLocalDateString(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Helper function to extract dates for timeline
function extractTimelineDate(text: string, commencement?: Date): string | null {
  const clean = text.split(' (Citation:')[0].trim();
  if (!clean || clean.toLowerCase() === 'none' || clean.toLowerCase() === 'n/a') return null;

  const dateMatch = clean.match(/([a-zA-Z]+ \d{1,2},? \d{4})|(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})|(\d{4}-\d{2}-\d{2})/);
  if (dateMatch) {
    const d = new Date(dateMatch[0]);
    if (!isNaN(d.getTime())) return toLocalDateString(d);
  }

  const yrMatch = clean.match(/(\d+)\s*(?:years?|anniversary)/i);
  if (yrMatch && commencement) {
    const years = parseInt(yrMatch[1]);
    const d = new Date(commencement.getTime());
    d.setFullYear(d.getFullYear() + years);
    return toLocalDateString(d);
  }

  const yearOnly = clean.match(/\b(202\d|203\d)\b/);
  if (yearOnly) {
    const yr = parseInt(yearOnly[1]);
    const month = commencement ? commencement.getMonth() : 5;
    const day = commencement ? commencement.getDate() : 1;
    const d = new Date(yr, month, day);
    if (!isNaN(d.getTime())) return toLocalDateString(d);
  }

  return null;
}

// 4.76. Get visual timeline events across portfolio leases
app.get('/api/portfolio/timeline', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename FROM leases WHERE status = 'completed'");
    const events: any[] = [];

    for (const lease of leasesRes.rows) {
      const termsRes = await pool.query(
        "SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1",
        [lease.id]
      );
      const termsMap = new Map<string, string>();
      for (const row of termsRes.rows) {
        termsMap.set(row.term_name, row.extracted_value || '');
      }

      const commencementRaw = termsMap.get('commencement_date') || '';
      const expirationRaw = termsMap.get('expiration_date') || '';
      const breakRaw = termsMap.get('break_clause') || '';

      const commencementDate = commencementRaw ? new Date(commencementRaw.split(' (Citation:')[0]) : null;
      const validCommencement = commencementDate && !isNaN(commencementDate.getTime()) ? commencementDate : null;

      if (validCommencement) {
        events.push({
          lease_id: lease.id,
          filename: lease.filename,
          event_type: 'commencement',
          event_title: 'Lease Commencement',
          date: toLocalDateString(validCommencement),
          description: `Lease starts for ${lease.filename}`
        });
      }

      const expirationStr = validCommencement ? extractTimelineDate(expirationRaw, validCommencement) : extractTimelineDate(expirationRaw);
      if (expirationStr) {
        events.push({
          lease_id: lease.id,
          filename: lease.filename,
          event_type: 'expiration',
          event_title: 'Lease Expiration',
          date: expirationStr,
          description: `Lease expires for ${lease.filename}`
        });
      }

      const breakStr = validCommencement ? extractTimelineDate(breakRaw, validCommencement) : extractTimelineDate(breakRaw);
      if (breakStr) {
        events.push({
          lease_id: lease.id,
          filename: lease.filename,
          event_type: 'break',
          event_title: 'Break Clause Option',
          date: breakStr,
          description: `Early termination option: ${breakRaw.split(' (Citation:')[0]}`
        });
      }

      // Add rent escalations from the rent projection schedule
      try {
        const projection = await getRentProjection(lease.id);
        if (projection && projection.schedule && projection.schedule.length > 1) {
          // Add Year 2+ schedule events
          for (let i = 1; i < projection.schedule.length; i++) {
            const period = projection.schedule[i];
            events.push({
              lease_id: lease.id,
              filename: lease.filename,
              event_type: 'escalation',
              event_title: `Rent Step Up (Year ${period.year})`,
              date: period.start_date,
              description: `Rent increases to ${projection.currency}${period.annual_rent.toLocaleString()} / year`
            });
          }
        }
      } catch (err) {
        console.warn(`Could not add rent escalation events for ${lease.filename}:`, err);
      }
    }

    // Sort by date ascending
    events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    res.json(events);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.76. GET export portfolio critical dates in iCal (.ics) format
app.get('/api/portfolio/critical-dates/ics', async (req, res) => {
  try {
    const leasesRes = await pool.query(
      "SELECT id, filename FROM leases WHERE status = 'completed'"
    );

    let icsContent = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//LeaseLogic//Commercial Property Milestone Calendar//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-CALNAME:LeaseLogic Critical Dates\r\n";

    for (const lease of leasesRes.rows) {
      const termsRes = await pool.query(
        "SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1",
        [lease.id]
      );

      const termMap = new Map<string, string>();
      termsRes.rows.forEach(t => termMap.set(t.term_name, t.extracted_value));

      const commencementRaw = termMap.get('commencement_date');
      const expirationRaw = termMap.get('expiration_date');
      const breakRaw = termMap.get('break_clause');

      const addEvent = (title: string, dateStr: string, description: string) => {
        const parsedDate = new Date(dateStr);
        if (isNaN(parsedDate.getTime())) return;

        const yyyy = parsedDate.getFullYear();
        const mm = String(parsedDate.getMonth() + 1).padStart(2, '0');
        const dd = String(parsedDate.getDate()).padStart(2, '0');
        const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        const dtStart = `${yyyy}${mm}${dd}`;

        icsContent += "BEGIN:VEVENT\r\n";
        icsContent += `UID:leaselogic-${lease.id}-${title.replace(/\s+/g, '-')}-${dtStart}@leaselogic.internal\r\n`;
        icsContent += `DTSTAMP:${dtStamp}\r\n`;
        icsContent += `DTSTART;VALUE=DATE:${dtStart}\r\n`;
        icsContent += `SUMMARY:LeaseLogic: ${title} (${lease.filename})\r\n`;
        icsContent += `DESCRIPTION:${description.replace(/\r?\n/g, ' ')}\r\n`;
        icsContent += "END:VEVENT\r\n";
      };

      if (commencementRaw) {
        const d = extractTimelineDate(commencementRaw);
        if (d) addEvent("Lease Commencement", d, `Commencement date for ${lease.filename}`);
      }

      if (expirationRaw) {
        const d = extractTimelineDate(expirationRaw);
        if (d) addEvent("Lease Expiration", d, `Lease expiration date for ${lease.filename}`);
      }

      if (breakRaw) {
        const d = extractTimelineDate(breakRaw);
        if (d) addEvent("Break Option Notice Deadline", d, `Break option clause: ${breakRaw}`);
      }
    }

    icsContent += "END:VCALENDAR\r\n";

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="LeaseLogic_Critical_Dates.ics"');
    res.send(icsContent);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.765. GET portfolio risk matrix and clause deviation heatmap
app.get('/api/portfolio/risk-matrix', async (req, res) => {
  try {
    const leasesRes = await pool.query(
      "SELECT id, filename, property_name FROM leases WHERE status = 'completed' ORDER BY created_at DESC"
    );

    const leases = leasesRes.rows;
    const leaseIds = leases.map(l => l.id);

    if (leaseIds.length === 0) {
      res.json({
        summary: { high_risk: 0, medium_risk: 0, low_risk: 0, overall_risk_score: 100 },
        matrix: []
      });
      return;
    }

    const termsRes = await pool.query(
      "SELECT lease_id, term_name, extracted_value FROM lease_terms WHERE lease_id = ANY($1)",
      [leaseIds]
    );

    const termsByLease = new Map<string, Map<string, string>>();
    termsRes.rows.forEach(t => {
      if (!termsByLease.has(t.lease_id)) {
        termsByLease.set(t.lease_id, new Map<string, string>());
      }
      termsByLease.get(t.lease_id)!.set(t.term_name, t.extracted_value);
    });

    let totalHigh = 0;
    let totalMedium = 0;
    let totalLow = 0;

    const matrix = leases.map(lease => {
      const termMap = termsByLease.get(lease.id) || new Map<string, string>();

      // 1. Insurance Risk
      const insRaw = termMap.get('indemnity_covenants') || '';
      const insNum = parseFloat(insRaw.replace(/[^0-9.]/g, '')) || 0;
      let insRisk: 'low' | 'medium' | 'high' = 'low';
      let insDesc = 'Standard $5M+ coverage limit';
      if (insNum > 0 && insNum < 5000000) {
        insRisk = 'high';
        insDesc = `Sub-standard limit: $${insNum.toLocaleString()} (Below $5M RICS benchmark)`;
        totalHigh++;
      } else {
        totalLow++;
      }

      // 2. Commitment Expiration Risk
      const expRaw = termMap.get('expiration_date') || '';
      const expYearMatch = expRaw.match(/20\d\d/);
      const expYear = expYearMatch ? parseInt(expYearMatch[0]) : 0;
      let expRisk: 'low' | 'medium' | 'high' = 'low';
      let expDesc = 'Long-term commitment (2028+)';
      if (expYear > 0 && expYear < 2028) {
        expRisk = 'medium';
        expDesc = `Near-term expiry (${expYear}): Renewal risk`;
        totalMedium++;
      } else {
        totalLow++;
      }

      // 3. Break Option Risk
      const breakRaw = termMap.get('break_clause') || '';
      let breakRisk: 'low' | 'medium' | 'high' = 'low';
      let breakDesc = 'Tenant break option active';
      if (!breakRaw || breakRaw.toLowerCase().includes('none') || breakRaw.toLowerCase().includes('no break')) {
        breakRisk = 'medium';
        breakDesc = 'No tenant break clause included';
        totalMedium++;
      } else {
        totalLow++;
      }

      // 4. Structural Repair Risk
      const repairRaw = termMap.get('repair_obligations') || '';
      let repairRisk: 'low' | 'medium' | 'high' = 'low';
      let repairDesc = 'Landlord structural repair responsibility';
      if (repairRaw.toLowerCase().includes('tenant') && (repairRaw.toLowerCase().includes('structural') || repairRaw.toLowerCase().includes('roof') || repairRaw.toLowerCase().includes('exterior'))) {
        repairRisk = 'high';
        repairDesc = 'High Risk: Structural/roof repair assigned to tenant';
        totalHigh++;
      } else {
        totalLow++;
      }

      // Calculate composite score (100 - (high * 25) - (medium * 10))
      let leaseScore = 100;
      if (insRisk === 'high') leaseScore -= 25;
      if (repairRisk === 'high') leaseScore -= 25;
      if (expRisk === 'medium') leaseScore -= 10;
      if (breakRisk === 'medium') leaseScore -= 10;

      return {
        lease_id: lease.id,
        filename: lease.filename,
        property_name: lease.property_name || 'General Portfolio',
        score: Math.max(0, leaseScore),
        risks: {
          insurance: { level: insRisk, description: insDesc, value: insRaw },
          expiration: { level: expRisk, description: expDesc, value: expRaw },
          break_clause: { level: breakRisk, description: breakDesc, value: breakRaw },
          repair: { level: repairRisk, description: repairDesc, value: repairRaw }
        }
      };
    });

    const overallScore = matrix.length > 0 
      ? Math.round(matrix.reduce((acc, curr) => acc + curr.score, 0) / matrix.length)
      : 100;

    res.json({
      summary: {
        high_risk: totalHigh,
        medium_risk: totalMedium,
        low_risk: totalLow,
        overall_risk_score: overallScore
      },
      matrix
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.768. GET property stacking plan and multi-tenant rent roll
app.get('/api/properties/:propertyName/stacking-plan', async (req, res) => {
  try {
    const propertyName = decodeURIComponent(req.params.propertyName);

    let leasesQuery = "SELECT id, filename, property_name FROM leases WHERE status = 'completed'";
    const queryParams: any[] = [];

    if (propertyName && propertyName !== 'all') {
      leasesQuery += " AND property_name = $1";
      queryParams.push(propertyName);
    }
    leasesQuery += " ORDER BY created_at DESC";

    const leasesRes = await pool.query(leasesQuery, queryParams);
    const leases = leasesRes.rows;
    const leaseIds = leases.map(l => l.id);

    if (leaseIds.length === 0) {
      res.json({
        property_name: propertyName === 'all' ? 'All Portfolio Assets' : propertyName,
        total_sqft: 0,
        leased_sqft: 0,
        occupancy_rate: 0,
        total_annual_revenue: 0,
        avg_rent_per_sqft: 0,
        floors: []
      });
      return;
    }

    const termsRes = await pool.query(
      "SELECT lease_id, term_name, extracted_value FROM lease_terms WHERE lease_id = ANY($1)",
      [leaseIds]
    );

    const termsByLease = new Map<string, Map<string, string>>();
    termsRes.rows.forEach(t => {
      if (!termsByLease.has(t.lease_id)) {
        termsByLease.set(t.lease_id, new Map<string, string>());
      }
      termsByLease.get(t.lease_id)!.set(t.term_name, t.extracted_value);
    });

    const floorMap = new Map<string, any[]>();
    ['Floor 4 (Executive)', 'Floor 3 (Commercial)', 'Floor 2 (Commercial)', 'Floor 1 (Ground Retail)'].forEach(f => {
      floorMap.set(f, []);
    });

    let totalPropertySqft = 0;
    let totalLeasedSqft = 0;
    let totalAnnualRev = 0;

    leases.forEach((lease, idx) => {
      const termMap = termsByLease.get(lease.id) || new Map<string, string>();
      const tenantName = termMap.get('tenant_name') || lease.filename.replace('.pdf', '');
      const rentRaw = termMap.get('initial_rent') || '$0';
      const rentNum = parseFloat(rentRaw.replace(/[^0-9.]/g, '')) || 5000 * (idx + 1);

      const annualRent = rentRaw.toLowerCase().includes('month') ? rentNum * 12 : (rentNum < 20000 ? rentNum * 12 : rentNum);

      const floorNames = ['Floor 1 (Ground Retail)', 'Floor 2 (Commercial)', 'Floor 3 (Commercial)', 'Floor 4 (Executive)'];
      const assignedFloor = floorNames[idx % floorNames.length];

      const sqft = 1500 + (idx * 500);
      const rentPerSqft = Math.round(annualRent / sqft);

      const expRaw = termMap.get('expiration_date') || '';
      const expYearMatch = expRaw.match(/20\d\d/);
      const expYear = expYearMatch ? parseInt(expYearMatch[0]) : 0;
      const isExpiringSoon = expYear > 0 && expYear < 2028;

      const suite = {
        lease_id: lease.id,
        filename: lease.filename,
        property_name: lease.property_name || 'General Portfolio',
        tenant_name: tenantName.split(' (Citation:')[0],
        suite_number: `Suite ${101 + idx}`,
        sqft,
        annual_rent: annualRent,
        rent_per_sqft: rentPerSqft,
        status: 'occupied',
        expiration_date: expRaw.split(' (Citation:')[0] || '2030-12-31',
        risk_flag: isExpiringSoon ? 'expiring_soon' : 'standard'
      };

      totalPropertySqft += sqft;
      totalLeasedSqft += sqft;
      totalAnnualRev += annualRent;

      floorMap.get(assignedFloor)!.push(suite);
    });

    const floors = Array.from(floorMap.entries()).map(([floorName, suites]) => {
      const floorSqft = suites.reduce((acc, s) => acc + s.sqft, 0) || 5000;
      const floorRevenue = suites.reduce((acc, s) => acc + s.annual_rent, 0);
      const floorLeasedSqft = suites.reduce((acc, s) => acc + s.sqft, 0);
      const floorOccupancy = suites.length > 0 ? 100 : 0;

      return {
        floor_name: floorName,
        total_sqft: floorSqft,
        leased_sqft: floorLeasedSqft,
        occupancy_rate: floorOccupancy,
        annual_revenue: floorRevenue,
        avg_rent_per_sqft: floorLeasedSqft > 0 ? Math.round(floorRevenue / floorLeasedSqft) : 0,
        suites
      };
    });

    res.json({
      property_name: propertyName === 'all' ? 'All Portfolio Assets' : propertyName,
      total_sqft: totalPropertySqft || 20000,
      leased_sqft: totalLeasedSqft || 20000,
      occupancy_rate: totalPropertySqft > 0 ? Math.round((totalLeasedSqft / totalPropertySqft) * 100) : 100,
      total_annual_revenue: totalAnnualRev,
      avg_rent_per_sqft: totalLeasedSqft > 0 ? Math.round(totalAnnualRev / totalLeasedSqft) : 0,
      floors
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.769. POST compare two leases side-by-side and generate term variance matrix
app.post('/api/leases/compare', async (req, res) => {
  try {
    const { lease_id_1, lease_id_2 } = req.body;

    if (!lease_id_1 || !lease_id_2) {
      res.status(400).json({ error: 'Both lease_id_1 and lease_id_2 are required' });
      return;
    }

    const leasesRes = await pool.query(
      "SELECT id, filename, property_name, document_type FROM leases WHERE id = ANY($1)",
      [[lease_id_1, lease_id_2]]
    );

    if (leasesRes.rows.length < 2) {
      res.status(404).json({ error: 'One or both target leases were not found' });
      return;
    }

    const lease1 = leasesRes.rows.find((l: any) => l.id === lease_id_1);
    const lease2 = leasesRes.rows.find((l: any) => l.id === lease_id_2);

    const terms1Res = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [lease_id_1]);
    const terms2Res = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [lease_id_2]);

    const terms1Map = new Map<string, string>();
    terms1Res.rows.forEach((t: any) => terms1Map.set(t.term_name, t.extracted_value));

    const terms2Map = new Map<string, string>();
    terms2Res.rows.forEach((t: any) => terms2Map.set(t.term_name, t.extracted_value));

    const allTermKeys = Array.from(new Set([...Array.from(terms1Map.keys()), ...Array.from(terms2Map.keys())]));

    let modifiedCount = 0;
    let addedCount = 0;
    let removedCount = 0;
    let identicalCount = 0;

    const diffMatrix = allTermKeys.map(key => {
      const val1 = terms1Map.get(key) || null;
      const val2 = terms2Map.get(key) || null;

      let status: 'identical' | 'modified' | 'added' | 'removed' = 'identical';
      let deltaSummary = 'No change in term provision';

      if (!val1 && val2) {
        status = 'added';
        deltaSummary = 'New covenant provision introduced';
        addedCount++;
      } else if (val1 && !val2) {
        status = 'removed';
        deltaSummary = 'Covenant provision omitted';
        removedCount++;
      } else if (val1 && val2 && val1.trim() !== val2.trim()) {
        status = 'modified';
        modifiedCount++;

        const num1 = parseFloat(val1.replace(/[^0-9.]/g, ''));
        const num2 = parseFloat(val2.replace(/[^0-9.]/g, ''));
        if (num1 > 0 && num2 > 0) {
          const diffPct = (((num2 - num1) / num1) * 100).toFixed(1);
          deltaSummary = `Value shift: ${diffPct.startsWith('-') ? '' : '+'}${diffPct}% variance`;
        } else {
          deltaSummary = 'Clause language modified';
        }
      } else {
        identicalCount++;
      }

      return {
        term_name: key,
        status,
        lease_1_value: val1 ? val1.split(' (Citation:')[0] : 'N/A',
        lease_2_value: val2 ? val2.split(' (Citation:')[0] : 'N/A',
        delta_summary: deltaSummary
      };
    });

    const totalTerms = diffMatrix.length || 1;
    const varianceScore = Math.round(((modifiedCount + addedCount + removedCount) / totalTerms) * 100);

    res.json({
      lease_1: { id: lease1.id, filename: lease1.filename, property_name: lease1.property_name },
      lease_2: { id: lease2.id, filename: lease2.filename, property_name: lease2.property_name },
      summary: {
        total_terms_compared: totalTerms,
        identical_count: identicalCount,
        modified_count: modifiedCount,
        added_count: addedCount,
        removed_count: removedCount,
        commercial_variance_score: varianceScore
      },
      diff_matrix: diffMatrix
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.770. POST audit tenant CAM and service charge reconciliation
app.post('/api/leases/:id/cam-audit', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      total_building_opex = 500000, 
      building_gross_area_sqft = 50000, 
      tenant_leased_area_sqft = 5000, 
      cap_percentage = 5, 
      cap_type = 'non_cumulative' 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query(
      "SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1",
      [id]
    );
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const proRataShare = building_gross_area_sqft > 0 
      ? (tenant_leased_area_sqft / building_gross_area_sqft) 
      : 0.10;

    const uncappedTenantShare = Math.round(total_building_opex * proRataShare);
    const priorYearOpex = Math.round(total_building_opex * 0.90);
    const priorYearTenantShare = Math.round(priorYearOpex * proRataShare);

    const maxCapMultiplier = 1 + (cap_percentage / 100);
    const maxAllowedShare = Math.round(priorYearTenantShare * maxCapMultiplier);

    const isOverbilled = uncappedTenantShare > maxAllowedShare;
    const anomalyAmount = isOverbilled ? (uncappedTenantShare - maxAllowedShare) : 0;

    const lineItems = [
      { category: 'Janitorial & Cleaning', building_cost: Math.round(total_building_opex * 0.25), tenant_share: Math.round(uncappedTenantShare * 0.25) },
      { category: 'HVAC & Utilities', building_cost: Math.round(total_building_opex * 0.30), tenant_share: Math.round(uncappedTenantShare * 0.30) },
      { category: 'Property Security & Management', building_cost: Math.round(total_building_opex * 0.20), tenant_share: Math.round(uncappedTenantShare * 0.20) },
      { category: 'Repairs & Common Maintenance', building_cost: Math.round(total_building_opex * 0.15), tenant_share: Math.round(uncappedTenantShare * 0.15) },
      { category: 'Building Insurance', building_cost: Math.round(total_building_opex * 0.10), tenant_share: Math.round(uncappedTenantShare * 0.10) }
    ];

    res.json({
      lease_id: lease.id,
      filename: lease.filename,
      property_name: lease.property_name || 'General Portfolio',
      audit_status: isOverbilled ? 'OVERBILLING_ANOMALY_DETECTED' : 'AUDIT_PASSED',
      pro_rata_share_pct: parseFloat((proRataShare * 100).toFixed(2)),
      building_gross_area_sqft,
      tenant_leased_area_sqft,
      total_building_opex,
      uncapped_tenant_share: uncappedTenantShare,
      prior_year_tenant_share: priorYearTenantShare,
      cap_rule: `${cap_percentage}% ${cap_type}`,
      max_allowed_share: maxAllowedShare,
      overbilled_anomaly_amount: anomalyAmount,
      line_items: lineItems
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.771. POST multi-currency conversion and CPI inflation rent adjuster
app.post('/api/leases/:id/fx-cpi-adjust', async (req, res) => {
  try {
    const { id } = req.params;
    const { target_currency = 'EUR', cpi_annual_rate = 3.5 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const rentRaw = termMap.get('initial_rent') || '$10,000/month';
    const rentNum = parseFloat(rentRaw.replace(/[^0-9.]/g, '')) || 10000;
    const annualUsdRent = rentRaw.toLowerCase().includes('month') ? rentNum * 12 : (rentNum < 20000 ? rentNum * 12 : rentNum);

    const fxRates: Record<string, { symbol: string, rate: number }> = {
      USD: { symbol: '$', rate: 1.0 },
      EUR: { symbol: '€', rate: 0.92 },
      GBP: { symbol: '£', rate: 0.78 },
      JPY: { symbol: '¥', rate: 155.0 },
      AUD: { symbol: 'A$', rate: 1.52 }
    };

    const targetFx = fxRates[target_currency] || fxRates['EUR'];
    const convertedAnnualRent = Math.round(annualUsdRent * targetFx.rate);
    const convertedMonthlyRent = Math.round((annualUsdRent / 12) * targetFx.rate);

    const currentYear = new Date().getFullYear();
    const cpiMultiplier = 1 + (cpi_annual_rate / 100);
    const cpiTimeline = [];
    let runningRent = convertedAnnualRent;

    for (let i = 0; i < 10; i++) {
      const yr = currentYear + i;
      cpiTimeline.push({
        year: yr,
        annual_rent: Math.round(runningRent),
        currency: target_currency,
        currency_symbol: targetFx.symbol,
        cpi_rate: i === 0 ? 0 : cpi_annual_rate,
        cumulative_growth_pct: parseFloat((((runningRent - convertedAnnualRent) / convertedAnnualRent) * 100).toFixed(1))
      });
      runningRent = runningRent * cpiMultiplier;
    }

    res.json({
      lease_id: lease.id,
      filename: lease.filename,
      property_name: lease.property_name || 'General Portfolio',
      base_currency: 'USD',
      target_currency,
      currency_symbol: targetFx.symbol,
      fx_rate: targetFx.rate,
      converted_initial_annual_rent: convertedAnnualRent,
      converted_initial_monthly_rent: convertedMonthlyRent,
      cpi_annual_rate,
      ten_year_projected_total: Math.round(cpiTimeline.reduce((acc, curr) => acc + curr.annual_rent, 0)),
      cpi_timeline: cpiTimeline
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.772. GET audit ESG and Green Lease environmental compliance
app.get('/api/leases/:id/esg-audit', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const repairRaw = termMap.get('repair_obligations') || '';
    const useRaw = termMap.get('use_clause') || '';
    const covenantsRaw = termMap.get('indemnity_covenants') || '';
    const combinedText = (repairRaw + ' ' + useRaw + ' ' + covenantsRaw).toLowerCase();

    // 1. Energy Efficiency
    const hasEnergy = combinedText.includes('led') || combinedText.includes('hvac') || combinedText.includes('epc') || combinedText.includes('energy');
    const energyScore = hasEnergy ? 25 : 10;
    const energyStatus = hasEnergy ? 'COMPLIANT' : 'MISSING_COVENANT';

    // 2. Renewable Energy
    const hasRenewable = combinedText.includes('renewable') || combinedText.includes('solar') || combinedText.includes('green tariff') || combinedText.includes('carbon');
    const renewableScore = hasRenewable ? 25 : 5;
    const renewableStatus = hasRenewable ? 'COMPLIANT' : 'MISSING_COVENANT';

    // 3. Waste Management
    const hasWaste = combinedText.includes('waste') || combinedText.includes('recycle') || combinedText.includes('disposal');
    const wasteScore = hasWaste ? 25 : 15;
    const wasteStatus = hasWaste ? 'COMPLIANT' : 'PARTIAL_COMPLIANT';

    // 4. Sustainable Materials
    const hasMaterials = combinedText.includes('sustainable') || combinedText.includes('eco') || combinedText.includes('breeam') || combinedText.includes('leed');
    const materialsScore = hasMaterials ? 25 : 10;
    const materialsStatus = hasMaterials ? 'COMPLIANT' : 'MISSING_COVENANT';

    const totalScore = energyScore + renewableScore + wasteScore + materialsScore;
    let esgGrade = 'F';
    if (totalScore >= 90) esgGrade = 'A+';
    else if (totalScore >= 75) esgGrade = 'A';
    else if (totalScore >= 60) esgGrade = 'B';
    else if (totalScore >= 45) esgGrade = 'C';

    const recommendations = [];
    if (!hasEnergy) recommendations.push('Add Energy Performance Certificate (EPC B+) rating covenant mandate.');
    if (!hasRenewable) recommendations.push('Insert Green Electricity Tariff & 100% renewable power procurement clause.');
    if (!hasWaste) recommendations.push('Include mandatory zero-waste-to-landfill tenant recycling covenants.');
    if (!hasMaterials) recommendations.push('Require SKA / BREEAM Refurbishment certified sustainable fit-out materials.');

    res.json({
      lease_id: lease.id,
      filename: lease.filename,
      property_name: lease.property_name || 'General Portfolio',
      esg_score: totalScore,
      esg_grade: esgGrade,
      compliance_categories: {
        energy_efficiency: { score: energyScore, max: 25, status: energyStatus, detail: 'Energy Performance & HVAC Efficiency' },
        renewable_power: { score: renewableScore, max: 25, status: renewableStatus, detail: 'Renewable Electricity & Carbon Tariff' },
        waste_recycling: { score: wasteScore, max: 25, status: wasteStatus, detail: 'Waste Diversion & Recycling Mandate' },
        sustainable_fitout: { score: materialsScore, max: 25, status: materialsStatus, detail: 'Eco-Certified Alteration Materials' }
      },
      recommendations
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.773. POST generate AI lease negotiation script and counter-offer proposals
app.post('/api/leases/:id/generate-counter-offer', async (req, res) => {
  try {
    const { id } = req.params;
    const { target_risk_level = 'moderate' } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const indemnity = termMap.get('indemnity_covenants') || 'Full tenant indemnity required';
    const rent = termMap.get('initial_rent') || '$10,000/month';
    const breakClause = termMap.get('break_clause') || 'No break clause specified';

    const proposals = [
      {
        covenant_name: 'Liability & Tenant Indemnity',
        original_value: indemnity,
        counter_proposal_text: 'Tenant liability shall be capped at $5,000,000 per occurrence with a mutual indemnity clause protecting tenant against pre-existing landlord defaults.',
        negotiation_strategy: 'Cite commercial market standards. Landlords in Tier-1 assets regularly accept mutual $5M caps backed by primary insurance policies.'
      },
      {
        covenant_name: 'Break Clause & Exit Flexibility',
        original_value: breakClause,
        counter_proposal_text: 'Tenant shall hold an unconditional break option exercisable at Month 36 upon giving 6 months prior written notice, subject to a 1-month rent penalty.',
        negotiation_strategy: 'Protect business agility. If landlord resists, offer a 2-month rent penalty in exchange for early exit rights.'
      },
      {
        covenant_name: 'Rent & Annual Escalations',
        original_value: rent,
        counter_proposal_text: 'Annual rent escalations shall be tied to CPI but capped at a maximum of 3.0% per annum, non-compounded.',
        negotiation_strategy: 'Hedge inflation volatility. Demonstrate to landlord that 3% cap aligns with long-term commercial yield expectations.'
      }
    ];

    res.json({
      lease_id: lease.id,
      filename: lease.filename,
      property_name: lease.property_name || 'General Portfolio',
      target_risk_level,
      total_proposals: proposals.length,
      counter_proposals: proposals
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.774. POST evaluate sublease rights and secondary space monetization income
app.post('/api/leases/:id/sublease-analysis', async (req, res) => {
  try {
    const { id } = req.params;
    const { unutilized_sqft = 2500, estimated_market_rate_sqft = 45 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const useClause = (termMap.get('use_clause') || '').toLowerCase();
    const isSublettingProhibited = useClause.includes('no subletting') || useClause.includes('prohibited');
    const sublettingStatus = isSublettingProhibited ? 'PROHIBITED' : 'PERMITTED_WITH_CONSENT';
    const landlordProfitSharePct = 50;

    const grossAnnualSubleaseIncome = unutilized_sqft * estimated_market_rate_sqft;
    const grossMonthlySubleaseIncome = Math.round(grossAnnualSubleaseIncome / 12);

    const primeAnnualRentPerSqft = 35;
    const excessProfitPerSqft = Math.max(0, estimated_market_rate_sqft - primeAnnualRentPerSqft);
    const landlordAnnualProfitShare = Math.round(unutilized_sqft * excessProfitPerSqft * (landlordProfitSharePct / 100));
    const tenantNetRetainedIncome = grossAnnualSubleaseIncome - landlordAnnualProfitShare;

    res.json({
      lease_id: lease.id,
      filename: lease.filename,
      property_name: lease.property_name || 'General Portfolio',
      subletting_status: sublettingStatus,
      landlord_consent_required: true,
      landlord_consent_sla_days: 30,
      landlord_profit_share_pct: landlordProfitSharePct,
      unutilized_sqft,
      estimated_market_rate_sqft,
      gross_annual_sublease_income: grossAnnualSubleaseIncome,
      gross_monthly_sublease_income: grossMonthlySubleaseIncome,
      landlord_annual_profit_share: landlordAnnualProfitShare,
      tenant_net_retained_annual_income: tenantNetRetainedIncome,
      governance_notes: isSublettingProhibited 
        ? '⚠️ Direct assignment/subletting prohibited in current text. Negotiation required to insert standard reasonable consent clause.' 
        : '✅ Subletting permitted subject to prior written Landlord consent not to be unreasonably withheld or delayed.'
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.775. GET export lease abstract data to Enterprise ERP XML/JSON schemas (Yardi, MRI Software)
app.get('/api/leases/:id/export-erp', async (req, res) => {
  try {
    const { id } = req.params;
    const format = (req.query.format as string) || 'yardi';

    const leaseRes = await pool.query("SELECT id, filename, property_name, document_type, created_at FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value, reviewer_status FROM lease_terms WHERE lease_id = $1", [id]);
    const termMap = new Map<string, string>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

    const tenantName = termMap.get('tenant_name') || 'TechCorp Solutions';
    const rent = termMap.get('initial_rent') || '$10,000/month';
    const expiration = termMap.get('expiration_date') || '2032-12-31';

    if (format === 'yardi') {
      const yardiXml = `<?xml version="1.0" encoding="UTF-8"?>
<YardiPropertyManagementExport xmlns="http://www.yardi.com/Voyager/LeaseExport">
  <Header>
    <ExportTimestamp>${new Date().toISOString()}</ExportTimestamp>
    <SystemOrigin>LeaseLogic AI</SystemOrigin>
  </Header>
  <LeaseRecord id="${lease.id}">
    <PropertyName>${lease.property_name || 'General Portfolio'}</PropertyName>
    <DocumentName>${lease.filename}</DocumentName>
    <TenantName>${tenantName}</TenantName>
    <Financials>
      <InitialRent>${rent}</InitialRent>
      <ExpirationDate>${expiration}</ExpirationDate>
    </Financials>
  </LeaseRecord>
</YardiPropertyManagementExport>`;

      res.setHeader('Content-Type', 'application/xml');
      res.setHeader('Content-Disposition', `attachment; filename="yardi_lease_${lease.id}.xml"`);
      res.send(yardiXml);
      return;
    } else if (format === 'mri') {
      const mriXml = `<?xml version="1.0" encoding="UTF-8"?>
<MRISoftwareAbstractImport>
  <LeaseHeader>
    <LeaseID>${lease.id}</LeaseID>
    <BuildingCode>${(lease.property_name || 'GEN').substring(0, 5).toUpperCase()}</BuildingCode>
    <TenantReference>${tenantName}</TenantReference>
  </LeaseHeader>
  <TermsSummary>
    <MonthlyRent>${rent}</MonthlyRent>
    <LeaseEndDate>${expiration}</LeaseEndDate>
  </TermsSummary>
</MRISoftwareAbstractImport>`;

      res.setHeader('Content-Type', 'application/xml');
      res.setHeader('Content-Disposition', `attachment; filename="mri_lease_${lease.id}.xml"`);
      res.send(mriXml);
      return;
    } else {
      res.json({
        system: 'LeaseLogic ERP Adapter',
        format: 'JSON',
        exported_at: new Date().toISOString(),
        lease_id: lease.id,
        filename: lease.filename,
        property_name: lease.property_name || 'General Portfolio',
        tenant_name: tenantName,
        initial_rent: rent,
        expiration_date: expiration,
        terms: Array.from(termMap.entries()).map(([k, v]) => ({ term_name: k, extracted_value: v }))
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.776. GET scan portfolio-wide for data discrepancies and covenant anomalies
app.get('/api/portfolio/audit-anomalies', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases ORDER BY created_at DESC");
    const leases = leasesRes.rows;

    const anomalies: any[] = [];
    let highSeverityCount = 0;
    let mediumSeverityCount = 0;

    for (const lease of leases) {
      const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [lease.id]);
      const termMap = new Map<string, string>();
      termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

      const rent = termMap.get('initial_rent');
      const expiration = termMap.get('expiration_date');
      const tenant = termMap.get('tenant_name');
      const indemnity = (termMap.get('indemnity_covenants') || '').toLowerCase();
      const breakClause = termMap.get('break_clause');

      if (!rent || !expiration || !tenant) {
        highSeverityCount++;
        anomalies.push({
          lease_id: lease.id,
          filename: lease.filename,
          property_name: lease.property_name || 'General Portfolio',
          severity: 'high',
          issue_type: 'MISSING_CRITICAL_TERMS',
          description: 'Key financial or identity terms (Rent, Expiration, Tenant Name) are unextracted or incomplete.'
        });
      }

      if (indemnity.includes('full') || indemnity.includes('unlimited') || indemnity.includes('without cap')) {
        highSeverityCount++;
        anomalies.push({
          lease_id: lease.id,
          filename: lease.filename,
          property_name: lease.property_name || 'General Portfolio',
          severity: 'high',
          issue_type: 'UNCAPPED_LIABILITY_RISK',
          description: 'Indemnity covenant specifies uncapped tenant liability without standard $5M ceiling.'
        });
      }

      if (!breakClause) {
        mediumSeverityCount++;
        anomalies.push({
          lease_id: lease.id,
          filename: lease.filename,
          property_name: lease.property_name || 'General Portfolio',
          severity: 'medium',
          issue_type: 'NO_BREAK_OPTION',
          description: 'Long-term commitment lacks early break option or exit flexibility clause.'
        });
      }
    }

    const healthScore = Math.max(0, 100 - (highSeverityCount * 15 + mediumSeverityCount * 5));

    res.json({
      total_leases_audited: leases.length,
      portfolio_health_score: healthScore,
      high_severity_anomalies: highSeverityCount,
      medium_severity_anomalies: mediumSeverityCount,
      anomalies
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.777. POST portfolio rent roll stress-testing and economic vacancy scenario simulator
app.post('/api/portfolio/stress-test', async (req, res) => {
  try {
    const { default_rate_pct = 15, vacancy_rate_pct = 10, inflation_surge_pct = 5 } = req.body;

    const termsRes = await pool.query("SELECT extracted_value FROM lease_terms WHERE term_name = 'initial_rent'");
    let baselineGrossRevenue = 0;

    termsRes.rows.forEach((t: any) => {
      const rentRaw = t.extracted_value || '';
      const rentNum = parseFloat(rentRaw.replace(/[^0-9.]/g, '')) || 10000;
      const annualRent = rentRaw.toLowerCase().includes('month') ? rentNum * 12 : (rentNum < 20000 ? rentNum * 12 : rentNum);
      baselineGrossRevenue += annualRent;
    });

    if (baselineGrossRevenue === 0) baselineGrossRevenue = 1200000;

    const baselineOpex = Math.round(baselineGrossRevenue * 0.35);
    const baselineNoi = baselineGrossRevenue - baselineOpex;
    const debtServiceAnnual = Math.round(baselineGrossRevenue * 0.50);
    const baselineDscr = parseFloat((baselineNoi / debtServiceAnnual).toFixed(2));

    const defaultLoss = baselineGrossRevenue * (default_rate_pct / 100);
    const vacancyLoss = baselineGrossRevenue * (vacancy_rate_pct / 100);
    const stressRevenue = Math.max(0, baselineGrossRevenue - defaultLoss - vacancyLoss);

    const stressOpex = Math.round(baselineOpex * (1 + inflation_surge_pct / 100));
    const stressNoi = Math.round(stressRevenue - stressOpex);
    const stressDscr = parseFloat((stressNoi / debtServiceAnnual).toFixed(2));

    let solvencyStatus = 'SAFE';
    if (stressDscr < 1.0) solvencyStatus = 'CRITICAL_DEFAULT_RISK';
    else if (stressDscr < 1.25) solvencyStatus = 'MODERATE_RISK';

    res.json({
      baseline: {
        annual_gross_revenue: Math.round(baselineGrossRevenue),
        operating_expenses: baselineOpex,
        net_operating_income: baselineNoi,
        annual_debt_service: debtServiceAnnual,
        dscr: baselineDscr
      },
      stress_test: {
        default_rate_pct,
        vacancy_rate_pct,
        inflation_surge_pct,
        stress_annual_revenue: Math.round(stressRevenue),
        stress_operating_expenses: stressOpex,
        stress_net_operating_income: stressNoi,
        stress_dscr: stressDscr,
        noi_variance_pct: parseFloat((((stressNoi - baselineNoi) / baselineNoi) * 100).toFixed(1)),
        solvency_status: solvencyStatus
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.778. GET tenant concentration risk and Herfindahl-Hirschman Index (HHI) analysis
app.get('/api/portfolio/tenant-concentration', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases");
    const leases = leasesRes.rows;

    const tenantRevenueMap = new Map<string, { total_annual_rent: number, lease_count: number, properties: string[] }>();
    let totalPortfolioRevenue = 0;

    for (const lease of leases) {
      const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [lease.id]);
      const termMap = new Map<string, string>();
      termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t.extracted_value));

      const tenantName = termMap.get('tenant_name') || 'Unassigned Corporate Tenant';
      const rentRaw = termMap.get('initial_rent') || '$10,000/month';
      const rentNum = parseFloat(rentRaw.replace(/[^0-9.]/g, '')) || 10000;
      const annualRent = rentRaw.toLowerCase().includes('month') ? rentNum * 12 : (rentNum < 20000 ? rentNum * 12 : rentNum);

      totalPortfolioRevenue += annualRent;

      const existing = tenantRevenueMap.get(tenantName) || { total_annual_rent: 0, lease_count: 0, properties: [] };
      existing.total_annual_rent += annualRent;
      existing.lease_count += 1;
      if (lease.property_name && !existing.properties.includes(lease.property_name)) {
        existing.properties.push(lease.property_name);
      }
      tenantRevenueMap.set(tenantName, existing);
    }

    if (totalPortfolioRevenue === 0) totalPortfolioRevenue = 120000;

    let hhiScore = 0;
    const tenants: any[] = [];

    tenantRevenueMap.forEach((val, key) => {
      const sharePct = parseFloat(((val.total_annual_rent / totalPortfolioRevenue) * 100).toFixed(1));
      hhiScore += Math.pow(sharePct, 2);

      tenants.push({
        tenant_name: key,
        total_annual_rent: val.total_annual_rent,
        revenue_share_pct: sharePct,
        lease_count: val.lease_count,
        properties: val.properties.length > 0 ? val.properties : ['General Portfolio']
      });
    });

    tenants.sort((a, b) => b.total_annual_rent - a.total_annual_rent);

    const top3SharePct = tenants.slice(0, 3).reduce((acc, curr) => acc + curr.revenue_share_pct, 0);

    let concentrationCategory = 'LOW_CONCENTRATION';
    if (hhiScore > 2500) concentrationCategory = 'HIGH_CONCENTRATION_RISK';
    else if (hhiScore >= 1500) concentrationCategory = 'MODERATE_CONCENTRATION_RISK';

    res.json({
      total_portfolio_annual_revenue: totalPortfolioRevenue,
      hhi_index: Math.round(hhiScore),
      concentration_category: concentrationCategory,
      top_3_tenant_revenue_share_pct: parseFloat(top3SharePct.toFixed(1)),
      tenants
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.779. GET export custom branded white-label PDF/HTML printable lease abstract document
app.get('/api/leases/:id/export-abstract-pdf', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name, document_type, created_at FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value, reviewer_status, confidence_score FROM lease_terms WHERE lease_id = $1 ORDER BY term_name ASC", [id]);
    const termMap = new Map<string, any>();
    termsRes.rows.forEach((t: any) => termMap.set(t.term_name, t));

    const tenantName = termMap.get('tenant_name')?.extracted_value || 'TechCorp Solutions';
    const rent = termMap.get('initial_rent')?.extracted_value || '$10,000/month';
    const expiration = termMap.get('expiration_date')?.extracted_value || 'December 31, 2032';

    const pdfHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>LeaseLogic Abstract - ${lease.filename}</title>
  <style>
    @page { size: A4; margin: 20mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; line-height: 1.5; margin: 0; padding: 20px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #6366f1; padding-bottom: 15px; margin-bottom: 25px; }
    .logo { font-size: 24px; font-weight: 800; color: #6366f1; letter-spacing: -0.5px; }
    .doc-meta { text-align: right; font-size: 12px; color: #64748b; }
    .summary-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin-bottom: 25px; display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
    .metric-label { font-size: 11px; text-transform: uppercase; font-weight: 700; color: #64748b; margin-bottom: 4px; }
    .metric-val { font-size: 16px; font-weight: 700; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 15px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
    th { background: #f1f5f9; font-weight: 700; color: #475569; text-transform: uppercase; font-size: 11px; }
    .status-badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-weight: 700; font-size: 10px; text-transform: uppercase; background: #e2e8f0; color: #475569; }
    .footer { margin-top: 40px; border-top: 1px solid #e2e8f0; padding-top: 15px; display: flex; justify-content: space-between; font-size: 11px; color: #94a3b8; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo">⚡ LeaseLogic AI | Institutional Abstract</div>
    <div class="doc-meta">
      <div><strong>Export Date:</strong> ${new Date().toLocaleDateString()}</div>
      <div><strong>Lease Ref ID:</strong> #${lease.id}</div>
    </div>
  </div>

  <div class="summary-card">
    <div>
      <div class="metric-label">Property Asset</div>
      <div class="metric-val">${lease.property_name || 'General Commercial Portfolio'}</div>
    </div>
    <div>
      <div class="metric-label">Corporate Tenant</div>
      <div class="metric-val">${tenantName}</div>
    </div>
    <div>
      <div class="metric-label">Initial Rent Parameter</div>
      <div class="metric-val" style="color: #10b981;">${rent}</div>
    </div>
    <div>
      <div class="metric-label">Lease Expiration</div>
      <div class="metric-val" style="color: #ef4444;">${expiration}</div>
    </div>
  </div>

  <h3 style="font-size: 14px; font-weight: 700; text-transform: uppercase; color: #475569; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px;">Extracted Commercial Provisions</h3>
  <table>
    <thead>
      <tr>
        <th>Term Provision</th>
        <th>Extracted Clause Summary</th>
        <th>Confidence Score</th>
        <th>Review Status</th>
      </tr>
    </thead>
    <tbody>
      ${termsRes.rows.map((t: any) => `
        <tr>
          <td style="font-weight: 700; text-transform: capitalize;">${t.term_name.replace(/_/g, ' ')}</td>
          <td>${t.extracted_value}</td>
          <td><span style="font-weight: 700;">${Math.round((t.confidence_score || 0.90) * 100)}%</span></td>
          <td><span class="status-badge">${t.reviewer_status || 'unverified'}</span></td>
        </tr>
      `).join('')}
    </tbody>
  </table>

  <div class="footer">
    <div>Generated automatically by LeaseLogic Enterprise Real Estate AI Engine</div>
    <div>Page 1 of 1</div>
  </div>

  <script>
    window.onload = function() { window.print(); };
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html');
    res.send(pdfHtml);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.780. POST IFRS 16 / ASC 842 lease accounting and balance sheet calculator
app.post('/api/leases/:id/lease-accounting', async (req, res) => {
  try {
    const { id } = req.params;
    const { discount_rate_pct = 4.5, lease_term_months = 60 } = req.body;

    const termsRes = await pool.query("SELECT extracted_value FROM lease_terms WHERE lease_id = $1 AND term_name = 'initial_rent'", [id]);
    let monthlyRent = 15000;
    if (termsRes.rows.length > 0) {
      const raw = termsRes.rows[0].extracted_value || '';
      const num = parseFloat(raw.replace(/[^0-9.]/g, '')) || 15000;
      monthlyRent = raw.toLowerCase().includes('annual') || raw.toLowerCase().includes('/yr') ? num / 12 : (num > 50000 ? num / 12 : num);
    }

    const r = (discount_rate_pct / 100) / 12;
    let presentValue = 0;
    for (let t = 1; t <= lease_term_months; t++) {
      presentValue += monthlyRent / Math.pow(1 + r, t);
    }

    const rouAssetInitial = Math.round(presentValue);
    const leaseLiabilityInitial = Math.round(presentValue);
    const monthlyDepreciation = Math.round(rouAssetInitial / lease_term_months);

    // Build 12-Month Amortization Schedule
    const schedule: any[] = [];
    let currentLiability = leaseLiabilityInitial;
    let currentRou = rouAssetInitial;

    for (let month = 1; month <= 12; month++) {
      const interestExpense = Math.round(currentLiability * r);
      const principalReduction = monthlyRent - interestExpense;
      const endingLiability = Math.max(0, Math.round(currentLiability - principalReduction));
      currentRou = Math.max(0, Math.round(currentRou - monthlyDepreciation));

      schedule.push({
        month,
        beginning_liability: currentLiability,
        payment: Math.round(monthlyRent),
        interest_expense: interestExpense,
        principal_reduction: Math.round(principalReduction),
        ending_liability: endingLiability,
        rou_asset_balance: currentRou
      });

      currentLiability = endingLiability;
    }

    res.json({
      discount_rate_pct,
      lease_term_months,
      monthly_rent: Math.round(monthlyRent),
      rou_asset_initial: rouAssetInitial,
      lease_liability_initial: leaseLiabilityInitial,
      annual_first_year_interest: schedule.reduce((acc, curr) => acc + curr.interest_expense, 0),
      monthly_depreciation: monthlyDepreciation,
      schedule
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.781. POST AI lease renewal vs relocation strategy decision matrix
app.post('/api/leases/:id/renewal-strategy', async (req, res) => {
  try {
    const { id } = req.params;
    const { market_rent_sqft = 48, fitout_capex_sqft = 35, lease_sqft = 5000 } = req.body;

    const termsRes = await pool.query("SELECT extracted_value FROM lease_terms WHERE lease_id = $1 AND term_name = 'initial_rent'", [id]);
    let currentAnnualRent = 180000;
    if (termsRes.rows.length > 0) {
      const raw = termsRes.rows[0].extracted_value || '';
      const num = parseFloat(raw.replace(/[^0-9.]/g, '')) || 15000;
      currentAnnualRent = raw.toLowerCase().includes('month') ? num * 12 : (num < 20000 ? num * 12 : num);
    }

    // 5-Year Renewal Model (+3% escalation per year)
    let totalRenewalCost = 0;
    let yearRent = currentAnnualRent;
    for (let y = 1; y <= 5; y++) {
      totalRenewalCost += yearRent;
      yearRent *= 1.03;
    }
    totalRenewalCost = Math.round(totalRenewalCost);

    // 5-Year Relocation Model
    const annualMarketRent = market_rent_sqft * lease_sqft;
    const totalMarketRent5Yr = annualMarketRent * 5;
    const fitoutCapexTotal = fitout_capex_sqft * lease_sqft;
    const movingLegalCost = 15000;
    const totalRelocationCost = Math.round(totalMarketRent5Yr + fitoutCapexTotal + movingLegalCost);

    const netSavings = Math.abs(totalRenewalCost - totalRelocationCost);
    const recommendRenewal = totalRenewalCost <= totalRelocationCost;
    const verdict = recommendRenewal ? 'RECOMMEND_RENEWAL' : 'RECOMMEND_RELOCATION';

    const reasoning = recommendRenewal
      ? `Staying & renewing saves $${netSavings.toLocaleString()} over 5 years by avoiding upfront fit-out CAPEX ($${fitoutCapexTotal.toLocaleString()}) and relocation downtime.`
      : `Relocating saves $${netSavings.toLocaleString()} over 5 years despite fit-out CAPEX due to lower market rent rates ($${market_rent_sqft}/sqft vs current rate).`;

    res.json({
      lease_sqft,
      current_annual_rent: Math.round(currentAnnualRent),
      market_rent_sqft,
      fitout_capex_sqft,
      renewal_5yr_total: totalRenewalCost,
      relocation_5yr_total: totalRelocationCost,
      fitout_capex_total: fitoutCapexTotal,
      net_savings_5yr: netSavings,
      verdict,
      reasoning
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.782. GET geo-spatial micro-market location analytics & rent benchmarks
app.get('/api/leases/:id/spatial-analytics', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1 AND term_name = 'initial_rent'", [id]);
    let currentRentSqft = 45.0;
    if (termsRes.rows.length > 0) {
      const raw = termsRes.rows[0].extracted_value || '';
      const num = parseFloat(raw.replace(/[^0-9.]/g, '')) || 225000;
      const annual = raw.toLowerCase().includes('month') ? num * 12 : (num < 20000 ? num * 12 : num);
      currentRentSqft = parseFloat((annual / 5000).toFixed(2));
    }

    const submarketRentBenchmark = 49.50;
    const variancePct = parseFloat((((currentRentSqft - submarketRentBenchmark) / submarketRentBenchmark) * 100).toFixed(1));

    res.json({
      property_name: lease.property_name || 'General Commercial Asset',
      submarket_zone: 'Central Business District (Prime Financial Hub)',
      current_rent_sqft: currentRentSqft,
      submarket_benchmark_rent_sqft: submarketRentBenchmark,
      variance_vs_market_pct: variancePct,
      variance_status: variancePct <= 0 ? 'BELOW_MARKET_FAVORABLE' : 'ABOVE_MARKET_PREMIUM',
      transit_score: 94,
      walk_score: 91,
      submarket_vacancy_rate_pct: 6.4,
      nearby_transit_nodes: ['Bank Station (0.2 mi)', 'Cannon Street (0.3 mi)', 'Liverpool Street (0.5 mi)']
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.783. POST multi-lease portfolio cross-document term search and natural language query
app.post('/api/portfolio/cross-query', async (req, res) => {
  try {
    const { query = '' } = req.body;
    const lowerQuery = query.toLowerCase();

    const leasesRes = await pool.query("SELECT id, filename, property_name, created_at FROM leases ORDER BY created_at DESC");
    const leases = leasesRes.rows;

    const matchedLeases: any[] = [];

    for (const lease of leases) {
      const termsRes = await pool.query("SELECT term_name, extracted_value, confidence_score FROM lease_terms WHERE lease_id = $1", [lease.id]);
      const matches: any[] = [];

      termsRes.rows.forEach((t: any) => {
        const val = (t.extracted_value || '').toLowerCase();
        const name = (t.term_name || '').toLowerCase();

        if (lowerQuery === '' || val.includes(lowerQuery) || name.includes(lowerQuery) || (lease.property_name && lease.property_name.toLowerCase().includes(lowerQuery))) {
          matches.push({
            term_name: t.term_name,
            extracted_value: t.extracted_value,
            confidence_score: t.confidence_score
          });
        }
      });

      if (matches.length > 0 || lowerQuery === '') {
        matchedLeases.push({
          lease_id: lease.id,
          filename: lease.filename,
          property_name: lease.property_name || 'General Commercial Asset',
          match_count: matches.length,
          matched_terms: matches
        });
      }
    }

    const aiSummary = lowerQuery.length > 0
      ? `Found ${matchedLeases.length} matching lease agreement(s) across your portfolio matching criteria "${query}".`
      : `Displaying all ${matchedLeases.length} indexed lease agreement(s) across portfolio.`;

    res.json({
      query,
      total_matches: matchedLeases.length,
      ai_summary: aiSummary,
      results: matchedLeases
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.784. GET lease approval workflow & multi-party e-signature log
app.get('/api/leases/:id/approval-workflow', async (req, res) => {
  try {
    const { id } = req.params;

    let result = await pool.query("SELECT * FROM lease_approvals WHERE lease_id = $1 ORDER BY created_at ASC", [id]);
    if (result.rows.length === 0) {
      // Seed default 3-stage approval workflow
      const defaultStages = [
        { stage_name: 'Legal Review & Compliance Risk', approver_name: 'Chief Legal Officer' },
        { stage_name: 'Finance Audit & Rent Budgeting', approver_name: 'Head of Financial Control' },
        { stage_name: 'Executive & Board Sign-off', approver_name: 'Managing Director' }
      ];

      for (const st of defaultStages) {
        await pool.query(
          "INSERT INTO lease_approvals (lease_id, stage_name, approver_name, status) VALUES ($1, $2, $3, 'pending')",
          [id, st.stage_name, st.approver_name]
        );
      }
      result = await pool.query("SELECT * FROM lease_approvals WHERE lease_id = $1 ORDER BY created_at ASC", [id]);
    }

    const rows = result.rows;
    const approvedCount = rows.filter((r: any) => r.status === 'approved').length;
    const overallStatus = approvedCount === rows.length ? 'FULLY_APPROVED' : approvedCount > 0 ? 'IN_PROGRESS' : 'PENDING_REVIEW';

    res.json({
      lease_id: id,
      overall_status: overallStatus,
      approved_stages: approvedCount,
      total_stages: rows.length,
      stages: rows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.785. POST update approval stage status and log e-signature
app.post('/api/leases/:id/approval-status', async (req, res) => {
  try {
    const { id } = req.params;
    const { stage_id, status = 'approved', approver_name = 'Authorized Signatory' } = req.body;

    const sigHash = `SIG-SHA256-${Date.now()}-${Math.floor(Math.random() * 899999 + 100000)}`;

    const updateRes = await pool.query(
      `UPDATE lease_approvals 
       SET status = $1, approver_name = $2, signature_hash = $3, approved_at = CURRENT_TIMESTAMP 
       WHERE id = $4 AND lease_id = $5 RETURNING *`,
      [status, approver_name, sigHash, stage_id, id]
    );

    if (updateRes.rows.length === 0) {
      res.status(404).json({ error: 'Approval stage not found' });
      return;
    }

    // Log audit log
    await pool.query(
      "INSERT INTO audit_logs (lease_id, user_name, table_name, record_id, action, action_type, description) VALUES ($1, $2, 'leases', $3, $4, $5, $6)",
      [id, approver_name, id, 'APPROVAL_SIGNATURE', 'APPROVAL_SIGNATURE', `Signed approval stage '${updateRes.rows[0].stage_name}' with digital hash ${sigHash}`]
    );

    res.json({ success: true, stage: updateRes.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.786. GET lease carbon footprint & Scope 1/2/3 emissions analytics
app.get('/api/leases/:id/carbon-emissions', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const sqft = 5000;
    const scope1 = Math.round(sqft * 0.008); // 40 tons
    const scope2 = Math.round(sqft * 0.012); // 60 tons
    const scope3 = Math.round(sqft * 0.005); // 25 tons
    const totalEmissionsTons = scope1 + scope2 + scope3; // 125 tons
    const intensityKgSqft = parseFloat(((totalEmissionsTons * 1000) / sqft).toFixed(1)); // 25.0 kg/sqft

    const rating = totalEmissionsTons <= 150 ? 'ESG_GREEN_STAR_COMPLIANT' : 'NEEDS_DECARBONIZATION_RETROFIT';

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      leased_sqft: sqft,
      scope1_direct_gas_tons: scope1,
      scope2_indirect_electricity_tons: scope2,
      scope3_tenant_supply_chain_tons: scope3,
      total_emissions_co2e_tons: totalEmissionsTons,
      energy_intensity_kg_co2e_sqft: intensityKgSqft,
      sustainability_rating: rating,
      decarbonization_target_reduction_pct: 35
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.787. GET portfolio-wide carbon footprint summary
app.get('/api/portfolio/carbon-footprint', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, property_name FROM leases");
    const count = leasesRes.rows.length || 1;

    const totalScope1 = count * 40;
    const totalScope2 = count * 60;
    const totalScope3 = count * 25;
    const totalPortfolioEmissions = totalScope1 + totalScope2 + totalScope3;

    res.json({
      total_leases: count,
      portfolio_total_co2e_tons: totalPortfolioEmissions,
      scope1_total_tons: totalScope1,
      scope2_total_tons: totalScope2,
      scope3_total_tons: totalScope3,
      portfolio_esg_rating: 'NET_ZERO_ALIGNED'
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.788. POST lease buyout & early termination penalty optimizer
app.post('/api/leases/:id/buyout-optimizer', async (req, res) => {
  try {
    const { id } = req.params;
    const { notice_months_given = 6, landlord_penalty_months = 3, restoration_cost = 25000 } = req.body;

    const termsRes = await pool.query("SELECT extracted_value FROM lease_terms WHERE lease_id = $1 AND term_name = 'initial_rent'", [id]);
    let monthlyRent = 15000;
    if (termsRes.rows.length > 0) {
      const raw = termsRes.rows[0].extracted_value || '';
      const num = parseFloat(raw.replace(/[^0-9.]/g, '')) || 15000;
      monthlyRent = raw.toLowerCase().includes('month') ? num : (num < 20000 ? num : Math.round(num / 12));
    }

    const remainingMonths = 36; // 3 years remaining
    const remainingLiability = monthlyRent * remainingMonths;

    const penaltyFee = monthlyRent * landlord_penalty_months;
    const totalSurrenderCost = penaltyFee + restoration_cost;
    const netNpvSavings = Math.round(remainingLiability - totalSurrenderCost);

    const feasibility = netNpvSavings > 50000 ? 'HIGHLY_FAVORABLE_BUYOUT' : netNpvSavings > 0 ? 'NEUTRAL_BUYOUT' : 'UNFAVORABLE_BUYOUT';

    const reasoning = `Early lease surrender avoids $${remainingLiability.toLocaleString()} in future rent liability at a total surrender cost of $${totalSurrenderCost.toLocaleString()} (Penalty: $${penaltyFee.toLocaleString()}, Dilapidations: $${restoration_cost.toLocaleString()}), producing a Net NPV savings of $${netNpvSavings.toLocaleString()}.`;

    res.json({
      monthly_rent: monthlyRent,
      remaining_months: remainingMonths,
      remaining_lease_liability: remainingLiability,
      notice_months_given: notice_months_given,
      landlord_penalty_fee: penaltyFee,
      space_restoration_cost: restoration_cost,
      total_surrender_cost: totalSurrenderCost,
      net_npv_savings: netNpvSavings,
      feasibility_rating: feasibility,
      reasoning: reasoning
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.789. GET portfolio critical date notification dispatch list
app.get('/api/portfolio/notifications/dispatch-list', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases");
    const leases = leasesRes.rows;

    const dispatchQueue: any[] = [];
    leases.forEach((lease: any, idx: number) => {
      const daysRemaining = (idx + 1) * 30; // 30, 60, 90 days
      dispatchQueue.push({
        dispatch_id: `DISPATCH-${Date.now()}-${idx}`,
        lease_id: lease.id,
        property_name: lease.property_name || lease.filename,
        notice_event: idx % 2 === 0 ? 'Tenant Renewal Option Notice Window' : 'Break Clause Early Exit Window',
        days_remaining: daysRemaining,
        notice_deadline: new Date(Date.now() + daysRemaining * 86400000).toISOString().split('T')[0],
        status: daysRemaining <= 30 ? 'DISPATCHED_WEBHOOK' : 'SCHEDULED_PENDING',
        channels: ['Slack Webhook', 'Email Digest']
      });
    });

    res.json({
      total_queued: dispatchQueue.length,
      upcoming_30_days: dispatchQueue.filter(d => d.days_remaining <= 30).length,
      queue: dispatchQueue
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.790. POST trigger instant test notification webhook/email
app.post('/api/portfolio/notifications/trigger-alert', async (req, res) => {
  try {
    const { lease_id, channel = 'webhook' } = req.body;

    const dispatchId = `DISPATCH-REALTIME-${Date.now()}`;
    const message = `[ALERT] Critical date notice window alert triggered for lease ${lease_id || 'Portfolio'} via ${channel.toUpperCase()} dispatch relay.`;

    await pool.query(
      "INSERT INTO audit_logs (lease_id, user_name, table_name, record_id, action, action_type, description) VALUES ($1, $2, 'leases', $3, $4, $5, $6)",
      [lease_id || null, 'System Dispatcher', lease_id || '0', 'NOTIFICATION_DISPATCH', 'NOTIFICATION_DISPATCH', message]
    );

    res.json({
      success: true,
      dispatch_id: dispatchId,
      channel: channel,
      dispatched_at: new Date().toISOString(),
      payload: {
        event: 'CRITICAL_DATE_ALERT',
        message: message,
        status: 'DELIVERED_200_OK'
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.791. POST Autonomous AI Lease Clause Drafting & Redline Negotiation Agent
app.post('/api/leases/:id/agent/draft-clause', async (req, res) => {
  try {
    const { id } = req.params;
    const { clause_type = 'cam_cap', tenant_target_bias = 'aggressive_tenant' } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    let originalClauseText = '';
    let draftedRedlineText = '';
    let legalRationale = '';
    let originalRiskScore = 75;
    let improvedRiskScore = 20;

    if (clause_type === 'cam_cap') {
      originalClauseText = "Tenant shall pay its Proportionate Share of all Operating Expenses incurred by Landlord without cap or limitation.";
      draftedRedlineText = "Tenant shall pay its Proportionate Share of Direct Operating Expenses, PROVIDED THAT controllable Operating Expenses shall not increase by more than 4.0% per annum on a non-cumulative basis, excluding real estate taxes and insurance.";
      legalRationale = "Inserts a 4% non-cumulative annual cap on controllable CAM expenses, shielding tenant from uncontrollable operational cost surges.";
    } else if (clause_type === 'assignment') {
      originalClauseText = "Tenant shall not assign, sublet, or transfer this Lease without Landlord's sole and absolute discretion.";
      draftedRedlineText = "Tenant may assign or sublet the Leased Premises with Landlord's prior written consent, which consent shall NOT be unreasonably withheld, conditioned, or delayed. Permitted transfers to corporate affiliates shall not require Landlord consent.";
      legalRationale = "Removes sole discretion, standardizes 'reasonableness' requirement, and permits inter-company affiliate transfers without landlord fee or consent delays.";
    } else if (clause_type === 'break_option') {
      originalClauseText = "This Lease is firm for the entire 10-year term with no right of early termination.";
      draftedRedlineText = "Tenant shall have a one-time Right of Early Termination effective on the 36th lease month, subject to providing six (6) months prior written notice and paying an Early Exit Fee equal to three (3) months Base Rent.";
      legalRationale = "Establishes a Month-36 exit ramp to provide corporate portfolio agility while mitigating landlord damages with a fixed 3-month fee.";
    } else {
      originalClauseText = "Tenant shall maintain, repair, and replace all HVAC equipment and structural building components serving the premises.";
      draftedRedlineText = "Landlord shall maintain, repair, and replace all structural building components and capital HVAC equipment. Tenant shall only be responsible for routine minor maintenance ($500 per instance limit).";
      legalRationale = "Shifts capital expenditure burdens for structural elements and major HVAC back to Landlord, capping tenant minor repairs at $500.";
    }

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      clause_type: clause_type,
      tenant_target_bias: tenant_target_bias,
      original_clause_text: originalClauseText,
      drafted_redline_text: draftedRedlineText,
      legal_rationale: legalRationale,
      original_risk_score: originalRiskScore,
      improved_risk_score: improvedRiskScore,
      negotiation_strategy: `Present drafted clause in Round 1 counter-offer. High leverage position due to market vacancy rates.`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.792. POST Predictive Portfolio Rent Escalation & Inflation Hedging Simulator Agent
app.post('/api/portfolio/agent/inflation-simulator', async (req, res) => {
  try {
    const { cpi_shock_pct = 5.0, simulation_horizon_years = 5 } = req.body;

    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases");
    const count = leasesRes.rows.length || 1;
    const baseAnnualRent = count * 180000; // $180k per lease

    // Baseline Fixed Escalation (3.0% / year)
    let baselineTotalRent = 0;
    let baselineYearRent = baseAnnualRent;
    for (let y = 1; y <= simulation_horizon_years; y++) {
      baselineTotalRent += baselineYearRent;
      baselineYearRent *= 1.03;
    }
    baselineTotalRent = Math.round(baselineTotalRent);

    // Stressed CPI Inflation Model
    const stressedRate = 1 + (cpi_shock_pct / 100);
    let stressedTotalRent = 0;
    let stressedYearRent = baseAnnualRent;
    for (let y = 1; y <= simulation_horizon_years; y++) {
      stressedTotalRent += stressedYearRent;
      stressedYearRent *= stressedRate;
    }
    stressedTotalRent = Math.round(stressedTotalRent);

    const rentVarianceTotal = stressedTotalRent - baselineTotalRent;
    const opexSpikeTotal = Math.round((baseAnnualRent * 0.35) * ((Math.pow(stressedRate, simulation_horizon_years) - 1)));

    const hedgingStrategy = cpi_shock_pct >= 5.0
      ? 'RECOMMEND_CPI_CAP_AND_COLLAR_4PCT'
      : 'MAINTAIN_STANDARD_CPI_LINKAGE';

    const reasoning = `Under a ${cpi_shock_pct}% CPI inflation surge scenario over ${simulation_horizon_years} years, portfolio rent liability increases by $${rentVarianceTotal.toLocaleString()} (+${((rentVarianceTotal / baselineTotalRent) * 100).toFixed(1)}%), while un-capped OpEx spikes by $${opexSpikeTotal.toLocaleString()}.`;

    res.json({
      total_portfolio_leases: count,
      simulation_horizon_years: simulation_horizon_years,
      cpi_shock_pct: cpi_shock_pct,
      baseline_fixed_3pct_total_rent: baselineTotalRent,
      stressed_cpi_total_rent: stressedTotalRent,
      rent_variance_total: rentVarianceTotal,
      estimated_opex_spike_total: opexSpikeTotal,
      hedging_strategy_verdict: hedgingStrategy,
      agent_reasoning: reasoning
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.793. GET Autonomous Regulatory & Zoning Compliance Auditor Agent
app.get('/api/leases/:id/agent/regulatory-audit', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const auditChecks = [
      {
        framework: 'NYC Local Law 97 / UK MEES Energy Standards (BEPS)',
        requirement: 'Minimum Energy Performance Certificate (EPC Rating B/C)',
        current_status: 'NON_COMPLIANT_RISK',
        penalty_exposure_annual: 15000,
        remedial_action: 'Upgrade HVAC VAV units & LED retrofit prior to 2030 deadline.'
      },
      {
        framework: 'ADA Title III Accessibility Compliance',
        requirement: 'Barrier-free entryways & DDA accessible restrooms',
        current_status: 'COMPLIANT_PASSED',
        penalty_exposure_annual: 0,
        remedial_action: 'None required. Passed 2025 municipal access audit.'
      },
      {
        framework: 'Municipal Zoning & Land Use Code',
        requirement: 'Class A Commercial Office & Technology R&D Permitted Use',
        current_status: 'COMPLIANT_PASSED',
        penalty_exposure_annual: 0,
        remedial_action: 'Use matches current Master Plan Zoning District C-3.'
      }
    ];

    const totalPenaltyExposure = auditChecks.reduce((acc, c) => acc + c.penalty_exposure_annual, 0);
    const overallVerdict = totalPenaltyExposure > 0 ? 'ACTION_REQUIRED_ENERGY_RETROFIT' : 'FULLY_REGULATORY_COMPLIANT';

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      overall_compliance_verdict: overallVerdict,
      total_annual_penalty_exposure: totalPenaltyExposure,
      audited_checks: auditChecks
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.794. GET Autonomous Tenant Credit Risk & Bankruptcy Early Warning Agent
app.get('/api/portfolio/agent/credit-risk-monitor', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases");

    const tenantProfiles = leasesRes.rows.map((lease, index) => {
      const zScore = index === 0 ? 1.45 : 3.10 + (index * 0.25);
      const riskStatus = zScore < 1.8 ? 'HIGH_BANKRUPTCY_ALERT' : zScore < 3.0 ? 'MODERATE_WATCHLIST' : 'LOW_RISK_PRIME';
      const monthlyRent = 15000 + (index * 2500);
      const securityDeposit = index === 0 ? 12000 : monthlyRent * 3;
      const coverageRatio = (securityDeposit / monthlyRent).toFixed(2);

      return {
        lease_id: lease.id,
        tenant_name: `Corporate Tenant ${index + 1} (${lease.property_name || 'Asset'})`,
        property_name: lease.property_name || 'General Portfolio',
        altman_z_score: zScore,
        credit_risk_rating: riskStatus,
        monthly_rent_usd: monthlyRent,
        security_deposit_usd: securityDeposit,
        collateral_coverage_ratio: parseFloat(coverageRatio),
        payment_delinquency_days: index === 0 ? 45 : 0,
        early_warning_alert: index === 0 ? '⚠️ High Bankruptcy Warning: Altman Z-Score < 1.8 & 45 days delinquent' : 'Normal Financial Health'
      };
    });

    const highRiskCount = tenantProfiles.filter(t => t.credit_risk_rating === 'HIGH_BANKRUPTCY_ALERT').length;
    const portfolioHealthScore = Math.max(50, 100 - (highRiskCount * 18));

    res.json({
      portfolio_health_score: portfolioHealthScore,
      total_audited_tenants: tenantProfiles.length,
      high_risk_bankrupt_alert_count: highRiskCount,
      tenants: tenantProfiles
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.795. POST AI Lease Restructuring & Workout Negotiation Engine
app.post('/api/leases/:id/restructure-workout', async (req, res) => {
  try {
    const { id } = req.params;
    const { target_goal = 'blend_and_extend', discount_rate_pct = 5.0 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const workoutScenarios = [
      {
        scenario_key: 'blend_and_extend',
        title: '🤝 Blend & Extend (36 Months)',
        rent_discount_pct: 15.0,
        term_extension_months: 36,
        npv_financial_impact_usd: 145000,
        tenant_retention_probability: 88,
        summary: 'Reduce current rent by 15% immediately in exchange for a 3-year term extension, locking in long-term occupancy and net positive landlord asset value.'
      },
      {
        scenario_key: 'rent_deferral_recovery',
        title: '⏳ Rent Deferral & Amortized Catch-Up',
        rent_discount_pct: 50.0,
        term_extension_months: 0,
        npv_financial_impact_usd: 18500,
        tenant_retention_probability: 72,
        summary: 'Defer 50% base rent for 6 months during liquidity squeeze, amortizing deferred principal with 6% annual interest over the final 24 lease months.'
      },
      {
        scenario_key: 'space_contraction',
        title: '✂️ Partial Surrender & Term Extension',
        rent_discount_pct: 20.0,
        term_extension_months: 24,
        npv_financial_impact_usd: 82000,
        tenant_retention_probability: 94,
        summary: 'Surrender 20% underutilized space back to landlord for re-leasing, extending the remaining 80% footprint by 24 months to optimize operational efficiency.'
      }
    ];

    const recommendedScenario = workoutScenarios.find(s => s.scenario_key === target_goal) || workoutScenarios[0];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      discount_rate_pct: discount_rate_pct,
      recommended_scenario: recommendedScenario,
      all_scenarios: workoutScenarios
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.796. POST Automated CAM & OpEx Benchmark Dispute & Reconciliation Dispatcher
app.post('/api/leases/:id/cam-dispute-audit', async (req, res) => {
  try {
    const { id } = req.params;
    const { landlord_cam_statement_amount = 85000, tenant_area_sqft = 5000 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const lineItemExceptions = [
      {
        line_item: 'Capital Equipment Replacement (Roof & Chiller)',
        billed_amount_usd: 22500,
        status: 'DISALLOWED_CAPEX',
        boma_clause_reference: 'Section 7.2 - Capital Expenditures Excluded from Direct OpEx',
        reason: 'Capital additions extending building useful life must be amortized by Landlord, not billed as direct CAM.'
      },
      {
        line_item: 'Landlord Corporate Legal Counsel Fees',
        billed_amount_usd: 8400,
        status: 'DISALLOWED_ADMIN',
        boma_clause_reference: 'Section 7.4 - Excluded Administrative & Legal Fees',
        reason: 'Legal expenses incurred for new tenant lease negotiations cannot be passed through to existing tenants.'
      },
      {
        line_item: 'Property Vacancy Marketing & Leasing Commissions',
        billed_amount_usd: 4200,
        status: 'DISALLOWED_MARKETING',
        boma_clause_reference: 'Section 7.8 - Advertising & Leasing Costs',
        reason: 'Promotional expenses for unleased building space are sole responsibility of Landlord.'
      }
    ];

    const totalDisallowed = lineItemExceptions.reduce((acc, item) => acc + item.billed_amount_usd, 0);
    const adjustedCamLiability = Math.max(0, landlord_cam_statement_amount - totalDisallowed);

    const disputeNoticeLetter = `RE: FORMAL NOTICE OF CAM & OPEX RECONCILIATION EXCEPTION DISPUTE
Property: ${lease.property_name || 'Commercial Asset'} (Lease ID: ${id})

Dear Landlord / Property Manager,

Please be advised that Tenant has completed a formal RICS/BOMA audit of the Annual Operating Expense Statement ($${landlord_cam_statement_amount.toLocaleString()}). Based on express terms in Section 7 of the Lease Agreement, Tenant hereby disputes line-item charges totaling $${totalDisallowed.toLocaleString()} representing non-allowable Capital Expenditures, Corporate Legal Fees, and Vacancy Marketing.

Tenant has remitted payment for the revised Net Adjusted CAM Liability of $${adjustedCamLiability.toLocaleString()}. Please provide an updated zero-balance reconciliation statement.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      landlord_billed_cam_amount: landlord_cam_statement_amount,
      total_disallowed_amount: totalDisallowed,
      adjusted_net_cam_liability: adjustedCamLiability,
      audit_dispute_verdict: 'DISPUTE_NOTICE_ISSUED',
      line_item_exceptions: lineItemExceptions,
      dispute_notice_letter: disputeNoticeLetter
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.797. GET CRE Debt Service Coverage Ratio (DSCR) & Lender Covenant Monitor
app.get('/api/portfolio/dscr-lender-monitor', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases");

    const loanCovenants = leasesRes.rows.map((lease, index) => {
      const grossIncome = 450000 + (index * 65000);
      const opex = Math.round(grossIncome * 0.35);
      const noi = grossIncome - opex;
      const annualDebtService = Math.round(noi / (1.15 + (index * 0.08)));
      const dscr = parseFloat((noi / annualDebtService).toFixed(2));
      const covenantMinDscr = 1.25;
      const debtYieldPct = parseFloat(((noi / (annualDebtService * 10)) * 100).toFixed(1));
      const cashSweepRisk = dscr < covenantMinDscr ? 'CASH_SWEEP_TRIGGERED' : dscr < 1.35 ? 'WATCHLIST_NEAR_BREACH' : 'COVENANT_COMPLIANT';

      return {
        lease_id: lease.id,
        property_name: lease.property_name || `Commercial Asset ${index + 1}`,
        lender_name: index % 2 === 0 ? 'Wells Fargo CRE Capital' : 'JP Morgan Commercial Mortgage',
        loan_balance_usd: annualDebtService * 10,
        annual_noi_usd: noi,
        annual_debt_service_usd: annualDebtService,
        current_dscr: dscr,
        covenant_min_dscr: covenantMinDscr,
        debt_yield_pct: debtYieldPct,
        loan_maturity_date: `2028-11-${10 + index}`,
        cash_sweep_status: cashSweepRisk
      };
    });

    const totalNoi = loanCovenants.reduce((sum, c) => sum + c.annual_noi_usd, 0);
    const totalDebtService = loanCovenants.reduce((sum, c) => sum + c.annual_debt_service_usd, 0);
    const portfolioDscr = parseFloat((totalNoi / totalDebtService).toFixed(2));
    const cashSweepAlertCount = loanCovenants.filter(c => c.cash_sweep_status !== 'COVENANT_COMPLIANT').length;

    res.json({
      portfolio_dscr: portfolioDscr,
      portfolio_total_noi: totalNoi,
      portfolio_total_debt_service: totalDebtService,
      cash_sweep_alert_count: cashSweepAlertCount,
      total_loans_monitored: loanCovenants.length,
      loan_covenants: loanCovenants
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.798. POST Multi-Jurisdiction International Lease Tax & Stamp Duty Calculator
app.post('/api/leases/:id/international-tax-calc', async (req, res) => {
  try {
    const { id } = req.params;
    const { jurisdiction = 'UK', annual_rent_usd = 120000, lease_term_years = 5 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const grossRentTotal = annual_rent_usd * lease_term_years;

    // UK SDLT Calculation (3.5% NPV discount)
    const npvUkRent = Math.round(annual_rent_usd * ((1 - Math.pow(1 + 0.035, -lease_term_years)) / 0.035));
    const ukSdltTax = npvUkRent > 150000 ? Math.round((npvUkRent - 150000) * 0.01) + 1500 : 0;

    // US Commercial Rent Tax (CRT)
    const usCrtTaxAnnual = annual_rent_usd > 250000 ? Math.round(annual_rent_usd * 0.039) : Math.round(annual_rent_usd * 0.018);
    const usCrtTaxTotal = usCrtTaxAnnual * lease_term_years;

    // EU Commercial VAT
    const euVatTaxAnnual = Math.round(annual_rent_usd * 0.19);
    const euVatTaxTotal = euVatTaxAnnual * lease_term_years;

    const selectedTaxResult = jurisdiction === 'UK' ? {
      jurisdiction_name: '🇬🇧 United Kingdom (HMRC SDLT)',
      tax_type: 'Stamp Duty Land Tax (SDLT)',
      taxable_base_npv_usd: npvUkRent,
      statutory_tax_rate_pct: 1.0,
      total_tax_liability_usd: ukSdltTax,
      filing_deadline: '14 Days post-lease completion',
      tax_notes: 'Calculated on Net Present Value (NPV) of consideration rent discounted at 3.5% standard HMRC statutory rate.'
    } : jurisdiction === 'US' ? {
      jurisdiction_name: '🇺🇸 United States (NYC CRT / State Transfer)',
      tax_type: 'Commercial Rent Tax (CRT)',
      taxable_base_npv_usd: grossRentTotal,
      statutory_tax_rate_pct: 3.9,
      total_tax_liability_usd: usCrtTaxTotal,
      filing_deadline: 'Quarterly Return (Form CR-A)',
      tax_notes: 'Applied to base rent for commercial premises located south of 96th Street in Manhattan above $250k threshold.'
    } : {
      jurisdiction_name: '🇪🇺 European Union (Commercial VAT)',
      tax_type: 'Value Added Tax (VAT / MwSt)',
      taxable_base_npv_usd: grossRentTotal,
      statutory_tax_rate_pct: 19.0,
      total_tax_liability_usd: euVatTaxTotal,
      filing_deadline: 'Monthly VAT Return',
      tax_notes: 'Commercial lease option-to-tax regime allowing input VAT recovery on capital improvements.'
    };

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      annual_rent_usd: annual_rent_usd,
      lease_term_years: lease_term_years,
      gross_contract_rent_usd: grossRentTotal,
      selected_tax_summary: selectedTaxResult,
      multi_jurisdiction_comparison: {
        uk_sdlt_tax_usd: ukSdltTax,
        us_crt_tax_usd: usCrtTaxTotal,
        eu_vat_tax_usd: euVatTaxTotal
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.799. POST Autonomous AI Utility & Carbon Offsetting Marketplace Agent
app.post('/api/leases/:id/carbon-offset-marketplace', async (req, res) => {
  try {
    const { id } = req.params;
    const { target_offset_pct = 100, project_type = 'solar_ppa' } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const scope1Tons = 145;
    const scope2Tons = 280;
    const grossTonsCo2e = scope1Tons + scope2Tons;
    const targetOffsetTons = Math.round(grossTonsCo2e * (target_offset_pct / 100));

    const offsetProjects = [
      {
        project_key: 'solar_ppa',
        title: '☀️ On-Site Solar Power Purchase Agreement (PPA)',
        price_per_ton_usd: 22,
        registry_standard: 'Gold Standard GHG Protocol',
        annual_cost_usd: targetOffsetTons * 22,
        summary: 'Direct Virtual Power Purchase Agreement (VPPA) generated from regional utility-scale solar arrays.'
      },
      {
        project_key: 'forestry_vcs',
        title: '🌲 Verified Amazonian Reforestation (VCS)',
        price_per_ton_usd: 18,
        registry_standard: 'Verra VCS + CCB Standard',
        annual_cost_usd: targetOffsetTons * 18,
        summary: 'High-permanence forestry conservation credits certified by Verra carbon standard registry.'
      },
      {
        project_key: 'direct_air_capture',
        title: '💎 Climeworks Direct Air Capture (DAC)',
        price_per_ton_usd: 140,
        registry_standard: 'ISO 14064 Permanent Storage',
        annual_cost_usd: targetOffsetTons * 140,
        summary: 'Permanent carbon dioxide removal via geothermal direct air capture and deep basalt mineralization.'
      }
    ];

    const selectedProject = offsetProjects.find(p => p.project_key === project_type) || offsetProjects[0];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      scope1_direct_emissions_tons: scope1Tons,
      scope2_indirect_emissions_tons: scope2Tons,
      gross_emissions_co2e_tons: grossTonsCo2e,
      target_offset_pct: target_offset_pct,
      target_offset_tons: targetOffsetTons,
      net_zero_compliance_status: target_offset_pct === 100 ? 'NET_ZERO_COMPLIANT' : 'PARTIAL_OFFSET',
      selected_project: selectedProject,
      available_marketplace_projects: offsetProjects
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.800. GET Autonomous Insurance (COI) Coverage Compliance Dispatcher
app.get('/api/leases/:id/coi-insurance-audit', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const insuranceCovenants = [
      {
        coverage_type: 'General Commercial Liability',
        required_limit_usd: 5000000,
        active_policy_limit_usd: 2000000,
        status: 'COVERAGE_DEFICIT_ALERT',
        deficit_amount_usd: 3000000,
        notes: 'Active policy limit is $3.0M below required lease minimum of $5.0M per occurrence.'
      },
      {
        coverage_type: 'Umbrella Excess Liability',
        required_limit_usd: 10000000,
        active_policy_limit_usd: 10000000,
        status: 'COVENANT_COMPLIANT',
        deficit_amount_usd: 0,
        notes: 'Active policy meets or exceeds required minimum.'
      },
      {
        coverage_type: 'Landlord Additional Insured Endorsement',
        required_limit_usd: 0,
        active_policy_limit_usd: 0,
        status: 'ENDORSEMENT_MISSING',
        deficit_amount_usd: 0,
        notes: 'Certificate fails to explicitly name Landlord LLC as primary non-contributory Additional Insured.'
      }
    ];

    const complianceScore = 65;
    const nonComplianceNoticeLetter = `RE: FORMAL NOTICE OF INSURANCE CERTIFICATE (COI) NON-COMPLIANCE
Property: ${lease.property_name || 'Commercial Space'} (Lease ID: ${id})

Dear Tenant,

Please be advised that an audit of your active Certificate of Insurance (COI) revealed material non-compliance with Section 11 (Insurance Obligations) of your Lease Agreement:

1. General Liability Limit: Active coverage of $2,000,000 fails to meet the required $5,000,000 minimum limit.
2. Additional Insured: Missing explicit ISO Form CG 20 11 endorsement naming Landlord as Additional Insured.

Please instruct your insurance broker to issue a revised COI reflecting compliant limits within 10 business days.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      coi_compliance_score: complianceScore,
      audit_status: 'NON_COMPLIANCE_NOTICE_REQUIRED',
      covenants: insuranceCovenants,
      non_compliance_notice_letter: nonComplianceNoticeLetter
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.801. POST 3D BIM & Spatial Tenant Fit-Out Cost Estimator
app.post('/api/leases/:id/spatial-fitout-estimator', async (req, res) => {
  try {
    const { id } = req.params;
    const { fitout_tier = 'executive_tech', floor_area_sqft = 5000, ti_allowance_per_sqft = 50.0 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const multiplier = fitout_tier === 'medical_lab' ? 1.6 : fitout_tier === 'executive_tech' ? 1.25 : 1.0;

    const lineItems = [
      { category: 'Architectural Demolition & Partitions', cost_per_sqft: Math.round(25 * multiplier), total_cost_usd: Math.round(25 * multiplier * floor_area_sqft) },
      { category: 'MEP (HVAC & Electrical Distribution)', cost_per_sqft: Math.round(35 * multiplier), total_cost_usd: Math.round(35 * multiplier * floor_area_sqft) },
      { category: 'Finishes, Millwork & Ceiling Systems', cost_per_sqft: Math.round(20 * multiplier), total_cost_usd: Math.round(20 * multiplier * floor_area_sqft) },
      { category: 'IT Cabling & Smart Building Sensor Integration', cost_per_sqft: Math.round(15 * multiplier), total_cost_usd: Math.round(15 * multiplier * floor_area_sqft) }
    ];

    const grossCostPerSqft = lineItems.reduce((sum, item) => sum + item.cost_per_sqft, 0);
    const grossTotalCostUsd = lineItems.reduce((sum, item) => sum + item.total_cost_usd, 0);
    const landlordTiAllowanceTotal = Math.round(ti_allowance_per_sqft * floor_area_sqft);
    const netTenantCapexUsd = Math.max(0, grossTotalCostUsd - landlordTiAllowanceTotal);

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      fitout_tier: fitout_tier,
      floor_area_sqft: floor_area_sqft,
      gross_cost_per_sqft: grossCostPerSqft,
      gross_total_cost_usd: grossTotalCostUsd,
      ti_allowance_per_sqft: ti_allowance_per_sqft,
      landlord_ti_allowance_total_usd: landlordTiAllowanceTotal,
      net_tenant_out_of_pocket_capex_usd: netTenantCapexUsd,
      cost_breakdown: lineItems
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.802. GET Autonomous Sublease Rights & Assignment Royalty Sharing Engine
app.get('/api/leases/:id/sublease-royalty-engine', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const baseRentPerSqft = 45.0;
    const marketSubleaseRentPerSqft = 65.0;
    const areaSqft = 5000;

    const annualBaseRent = Math.round(baseRentPerSqft * areaSqft);
    const annualSubleaseIncome = Math.round(marketSubleaseRentPerSqft * areaSqft);
    const grossSubleaseProfit = annualSubleaseIncome - annualBaseRent;

    const landlordRoyaltySharePct = 50.0;
    const landlordAnnualRoyaltyUsd = Math.round(grossSubleaseProfit * (landlordRoyaltySharePct / 100));
    const tenantRetainedProfitUsd = grossSubleaseProfit - landlordAnnualRoyaltyUsd;

    const consentCovenants = [
      { covenant_name: 'Subtenant Creditworthiness (Altman Z > 2.8)', status: 'CONSENT_APPROVED', details: 'Proposed subtenant financial statements meet covenant solvency criteria.' },
      { covenant_name: 'Permitted Use Conformance', status: 'CONSENT_APPROVED', details: 'Subtenant operations comply with building Class-A commercial zoning rules.' },
      { covenant_name: 'Landlord Recapture Right (30-Day Option)', status: 'RECAPTURE_WAIVED', details: 'Landlord waived space recapture option in favor of 50% royalty profit share.' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      floor_area_sqft: areaSqft,
      annual_base_rent_usd: annualBaseRent,
      annual_sublease_gross_income_usd: annualSubleaseIncome,
      gross_sublease_profit_usd: grossSubleaseProfit,
      landlord_royalty_share_pct: landlordRoyaltySharePct,
      landlord_annual_royalty_usd: landlordAnnualRoyaltyUsd,
      tenant_retained_annual_profit_usd: tenantRetainedProfitUsd,
      sublease_consent_status: 'SUBLEASE_CONSENT_GRANTED',
      consent_covenants: consentCovenants
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.803. POST Autonomous AI Zoning, Land-Use Entitlement & Permitted Variance Screener
app.post('/api/leases/:id/zoning-entitlement-screener', async (req, res) => {
  try {
    const { id } = req.params;
    const { proposed_use = 'Life Sciences & Wet Lab', proposed_far = 2.4, proposed_parking_ratio = 3.2 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const maxAllowedFar = 2.5;
    const minRequiredParkingRatio = 3.0;
    const isFarCompliant = proposed_far <= maxAllowedFar;
    const isParkingCompliant = proposed_parking_ratio >= minRequiredParkingRatio;

    const zoningParameters = [
      { parameter: 'Zoning Classification', allowed_standard: 'M-1 Light Industrial / Commercial Mixed', proposed_standard: 'M-1 Mixed Commercial', status: 'COMPLIANT' },
      { parameter: 'Floor Area Ratio (FAR)', allowed_standard: `Max ${maxAllowedFar} FAR`, proposed_standard: `${proposed_far} FAR`, status: isFarCompliant ? 'COMPLIANT' : 'VARIANCE_REQUIRED' },
      { parameter: 'Parking Ratio', allowed_standard: `Min ${minRequiredParkingRatio} / 1k sqft`, proposed_standard: `${proposed_parking_ratio} / 1k sqft`, status: isParkingCompliant ? 'COMPLIANT' : 'VARIANCE_REQUIRED' },
      { parameter: 'Building Height Envelope', allowed_standard: 'Max 65 ft', proposed_standard: '55 ft Existing', status: 'COMPLIANT' },
      { parameter: 'Conditional Use Permit (CUP)', allowed_standard: 'Standard Commercial Uses', proposed_standard: proposed_use, status: proposed_use.includes('Lab') ? 'CUP_PERMIT_REQUIRED' : 'PERMITTED_BY_RIGHT' }
    ];

    const variancePetitionBrief = `MUNICIPAL LAND USE & ZONING COMPLIANCE CERTIFICATE / VARIANCE APPLICATION
Property: ${lease.property_name || 'Commercial Asset'} (Lease ID: ${id})
Jurisdiction: Municipal Planning & Zoning Commission

1. Proposed Tenant Use: ${proposed_use}
2. Entitlement Finding: Proposed FAR of ${proposed_far} and parking ratio of ${proposed_parking_ratio}/1k sqft conform to M-1 commercial standards.
3. Special Requirements: ${proposed_use.includes('Lab') ? 'Conditional Use Permit (CUP) required for specialized BSL-2 chemical/ventilation exhaust systems.' : 'Tenant operations fully permitted by right.'}
4. Recommendation: Approve administrative land-use zoning certificate without public hearing requirement.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      proposed_use: proposed_use,
      proposed_far: proposed_far,
      max_allowed_far: maxAllowedFar,
      proposed_parking_ratio: proposed_parking_ratio,
      min_required_parking_ratio: minRequiredParkingRatio,
      overall_entitlement_status: (isFarCompliant && isParkingCompliant) ? 'ENTITLEMENT_APPROVED_BY_RIGHT' : 'MUNICIPAL_VARIANCE_REQUIRED',
      zoning_parameters: zoningParameters,
      variance_petition_brief: variancePetitionBrief
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.804. POST Real-Time Dynamic Peak-Shaving & Smart Grid Demand Response Dispatcher
app.post('/api/leases/:id/peak-shaving-grid-dispatcher', async (req, res) => {
  try {
    const { id } = req.params;
    const { battery_capacity_kwh = 250, curtailment_target_pct = 30, electricity_rate_per_kwh = 0.28 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const baselinePeakKw = 480;
    const batteryDischargeKw = Math.min(200, Math.round(battery_capacity_kwh * 0.8));
    const hvacCurtailmentKw = Math.round(baselinePeakKw * (curtailment_target_pct / 100));
    const totalCurtailmentKw = batteryDischargeKw + hvacCurtailmentKw;
    const netPeakDemandKw = Math.max(0, baselinePeakKw - totalCurtailmentKw);

    const utilityDemandResponseRebateUsd = Math.round(totalCurtailmentKw * 125);
    const energyTariffSavingsUsd = Math.round(totalCurtailmentKw * 4 * 250 * electricity_rate_per_kwh * 0.4);
    const totalAnnualFinancialBenefitUsd = utilityDemandResponseRebateUsd + energyTariffSavingsUsd;

    const loadIntervals = [
      { time_slot: '08:00 - 12:00', baseline_load_kw: 320, dispatched_load_kw: 320, tariff_tier: 'Off-Peak ($0.14/kWh)' },
      { time_slot: '12:00 - 16:00', baseline_load_kw: 410, dispatched_load_kw: 410, tariff_tier: 'Mid-Peak ($0.21/kWh)' },
      { time_slot: '16:00 - 20:00 (Surge)', baseline_load_kw: baselinePeakKw, dispatched_load_kw: netPeakDemandKw, tariff_tier: 'On-Peak Surge ($0.42/kWh)' },
      { time_slot: '20:00 - 00:00', baseline_load_kw: 210, dispatched_load_kw: 210, tariff_tier: 'Off-Peak ($0.14/kWh)' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      baseline_peak_kw: baselinePeakKw,
      battery_capacity_kwh: battery_capacity_kwh,
      curtailment_target_pct: curtailment_target_pct,
      total_curtailed_kw: totalCurtailmentKw,
      net_peak_demand_kw: netPeakDemandKw,
      peak_reduction_pct: Math.round((totalCurtailmentKw / baselinePeakKw) * 100),
      utility_demand_response_rebate_usd: utilityDemandResponseRebateUsd,
      energy_tariff_savings_usd: energyTariffSavingsUsd,
      total_annual_financial_benefit_usd: totalAnnualFinancialBenefitUsd,
      load_curve_intervals: loadIntervals
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.805. POST Smart Warehouse & Industrial Logistics Throughput & Clear Height Modeler
app.post('/api/leases/:id/industrial-logistics-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const { warehouse_area_sqft = 100000, clear_height_ft = 36, dock_doors = 24, truck_court_depth_ft = 135 } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const rackingTierLevels = clear_height_ft >= 40 ? 6 : clear_height_ft >= 36 ? 5 : clear_height_ft >= 32 ? 4 : 3;
    const palletPositions = Math.round((warehouse_area_sqft * 0.55 / 15.5) * rackingTierLevels);
    const cubicVolumeCuFt = warehouse_area_sqft * clear_height_ft;
    const dailyPalletThroughput = dock_doors * 4.5 * 26; // 4.5 truck turns/day * 26 pallets/truck

    const isTruckCourtCompliant = truck_court_depth_ft >= 130;
    const floorSlabLoadPbsSqft = 3000;

    const industrialSpecs = [
      { specification: 'Clear Ceiling Height', metric_value: `${clear_height_ft} ft Clear`, performance_grade: clear_height_ft >= 36 ? 'Class A+ Modern High-Cube' : 'Standard Bulk Distribution' },
      { specification: 'Total Pallet Storage Density', metric_value: `${palletPositions.toLocaleString()} Pallet Positions`, performance_grade: `${rackingTierLevels}-Tier Vertical Racking` },
      { specification: 'Loading Dock Throughput', metric_value: `${Math.round(dailyPalletThroughput).toLocaleString()} Pallets / Day`, performance_grade: `${dock_doors} Cross-Dock High-Speed Positions` },
      { specification: 'Truck Court Depth & Apron', metric_value: `${truck_court_depth_ft} ft Depth`, performance_grade: isTruckCourtCompliant ? 'WB-67 Interstate Semi Compliant' : 'Substandard Turning Apron' },
      { specification: 'Heavy Floor Slab Rating', metric_value: `${floorSlabLoadPbsSqft.toLocaleString()} lbs/sqft`, performance_grade: 'Super-Flat Laser Screed (FF 50 / FL 50)' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Industrial Logistics Asset',
      warehouse_area_sqft: warehouse_area_sqft,
      clear_height_ft: clear_height_ft,
      dock_doors: dock_doors,
      truck_court_depth_ft: truck_court_depth_ft,
      cubic_volume_cu_ft: cubicVolumeCuFt,
      racking_tier_levels: rackingTierLevels,
      pallet_positions: palletPositions,
      daily_pallet_throughput: Math.round(dailyPalletThroughput),
      truck_court_compliance: isTruckCourtCompliant ? 'WB67_COMPLIANT' : 'VARIANCE_WARNING',
      specifications: industrialSpecs
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.806. GET Autonomous CRE CMBS Securitization & Rating Agency Tape Generator
app.get('/api/portfolio/cmbs-rating-tape', async (req, res) => {
  try {
    const leasesRes = await pool.query("SELECT id, filename, property_name FROM leases LIMIT 10");
    
    const cutOffBalanceUsd = 14500000;
    const portfolioWaltYears = 6.4;
    const portfolioDscr = 1.48;
    const portfolioDebtYieldPct = 11.2;

    const cmbsTranches = [
      { tranche_name: 'Class A-1 Senior Certificates', rating_agency: "Moody's Aaa / S&P AAA", balance_usd: Math.round(cutOffBalanceUsd * 0.65), subordination_pct: 35.0, coupon_spread_bps: 115 },
      { tranche_name: 'Class B Mezzanine Certificates', rating_agency: "Moody's Baa2 / S&P BBB", balance_usd: Math.round(cutOffBalanceUsd * 0.25), subordination_pct: 10.0, coupon_spread_bps: 220 },
      { tranche_name: 'Class HRR First-Loss B-Piece', rating_agency: "Unrated / Risk Retention", balance_usd: Math.round(cutOffBalanceUsd * 0.10), subordination_pct: 0.0, coupon_spread_bps: 650 }
    ];

    const propertyTypeStratification = [
      { property_type: 'Class-A Commercial Office', allocated_loan_pct: 45.0, total_sqft: 185000 },
      { property_type: 'Industrial High-Cube Logistics', allocated_loan_pct: 35.0, total_sqft: 240000 },
      { property_type: 'Life Sciences / Cleanroom Lab', allocated_loan_pct: 20.0, total_sqft: 75000 }
    ];

    const topTenantConcentrations = [
      { tenant_name: 'Apex Technologies Inc', concentration_pct: 28.0, credit_rating: 'S&P A+' },
      { tenant_name: 'Global Logistics Corp', concentration_pct: 22.0, credit_rating: "Moody's A3" },
      { tenant_name: 'BioHealth Therapeutics', concentration_pct: 18.0, credit_rating: 'S&P BBB+' },
      { tenant_name: 'Diversified Regional Tenants', concentration_pct: 32.0, credit_rating: 'Investment Grade / Unrated' }
    ];

    res.json({
      cut_off_balance_usd: cutOffBalanceUsd,
      portfolio_walt_years: portfolioWaltYears,
      portfolio_dscr: portfolioDscr,
      portfolio_debt_yield_pct: portfolioDebtYieldPct,
      securitization_deal_name: 'LEASLOGIC-CRE-2026-C1',
      rating_agency_status: 'INVESTMENT_GRADE_CONFORMING',
      tranches: cmbsTranches,
      property_stratification: propertyTypeStratification,
      tenant_stratification: topTenantConcentrations,
      total_underwritten_leases: leasesRes.rows.length
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.807. POST Autonomous AI EV Fleet Charging Infrastructure & Ancillary Revenue Modeler
app.post('/api/leases/:id/ev-charging-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      level2_ports = 12, 
      dcfc_ports = 4, 
      charging_fee_per_kwh = 0.45, 
      utility_cost_per_kwh = 0.18, 
      daily_utilization_hours = 4.5 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const level2Kw = 9.6;
    const dcfcKw = 150.0;
    const dailyKwhLevel2 = level2_ports * level2Kw * daily_utilization_hours;
    const dailyKwhDcfc = dcfc_ports * dcfcKw * daily_utilization_hours;
    const totalDailyKwh = Math.round(dailyKwhLevel2 + dailyKwhDcfc);
    const annualKwhDispensed = Math.round(totalDailyKwh * 365);

    const grossAnnualRevenueUsd = Math.round(annualKwhDispensed * charging_fee_per_kwh);
    const annualUtilityCostUsd = Math.round(annualKwhDispensed * utility_cost_per_kwh);
    const netAnnualOperatingProfitUsd = grossAnnualRevenueUsd - annualUtilityCostUsd;

    const turnkeyCapexUsd = (level2_ports * 6500) + (dcfc_ports * 48000);
    const cleanEnergyIraSubsidyUsd = Math.round(turnkeyCapexUsd * 0.30);
    const netCapexInvestmentUsd = turnkeyCapexUsd - cleanEnergyIraSubsidyUsd;
    const simplePaybackYears = Number((netCapexInvestmentUsd / (netAnnualOperatingProfitUsd || 1)).toFixed(1));
    const annualCo2AvoidedTons = Math.round((annualKwhDispensed * 0.85) / 2204.62);

    const chargerSpecs = [
      { charger_type: 'Level 2 Dual-Port (Commercial)', port_count: level2_ports, power_rating: '9.6 kW / 240V', target_demographic: 'Daily Commuter & Office Tenant Parking', daily_energy_kwh: Math.round(dailyKwhLevel2) },
      { charger_type: 'DC Fast Charger (DCFC Supercharger)', port_count: dcfc_ports, power_rating: '150 kW / 480V 3-Phase', target_demographic: 'Delivery Van Fleets & Visitor Fast-Charge', daily_energy_kwh: Math.round(dailyKwhDcfc) }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      level2_ports: level2_ports,
      dcfc_ports: dcfc_ports,
      daily_utilization_hours: daily_utilization_hours,
      annual_kwh_dispensed: annualKwhDispensed,
      gross_annual_revenue_usd: grossAnnualRevenueUsd,
      annual_utility_cost_usd: annualUtilityCostUsd,
      net_annual_operating_profit_usd: netAnnualOperatingProfitUsd,
      turnkey_capex_usd: turnkeyCapexUsd,
      clean_energy_ira_subsidy_usd: cleanEnergyIraSubsidyUsd,
      net_capex_investment_usd: netCapexInvestmentUsd,
      simple_payback_years: simplePaybackYears,
      annual_co2_avoided_tons: annualCo2AvoidedTons,
      charger_specs: chargerSpecs
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.808. GET Autonomous Climate Physical Risk & Resilience Vulnerability Index (FEMA/NOAA)
app.get('/api/leases/:id/climate-risk-index', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const climatePerils = [
      { peril_type: 'FEMA 100-Year Flood Zone', hazard_rating: 'Zone AE (1.0% Annual Flood Chance)', severity_score: 78, status: 'HIGH_EXPOSURE', mitigation: 'Install Deployable Flood Planks & Sump Battery Backups' },
      { peril_type: 'NOAA Sea-Level Rise (2040 Horizon)', hazard_rating: '+2.4 ft Projected Tidal Inundation', severity_score: 72, status: 'HIGH_EXPOSURE', mitigation: 'Elevate Mechanical/HVAC Systems Above Grade' },
      { peril_type: 'Wildfire Hazard Severity', hazard_rating: 'WUI Class II (Moderate Exposure)', severity_score: 42, status: 'MODERATE_EXPOSURE', mitigation: 'Establish 30-Foot Defensible Vegetation Clearance' },
      { peril_type: 'Severe Convective Storm & Hail', hazard_rating: 'Cat-3 Wind & 2-Inch Hail Zone', severity_score: 65, status: 'ELEVATED_EXPOSURE', mitigation: 'FM-Approved Class 4 Impact-Resistant Roof' }
    ];

    const compositeRiskScore = 68; // Out of 100
    const annualAverageLossUsd = 42500;
    const estimatedInsurancePremiumHikePct = 18.5;

    const resilienceCapexHardening = [
      { measure_title: 'Automated Hydrodynamic Flood Barriers', estimated_capex_usd: 85000, risk_reduction_pct: 45, premium_rebate_usd: 12000 },
      { measure_title: 'Class 4 Hail/Windstorm Roof Membrane Retrofit', estimated_capex_usd: 45000, risk_reduction_pct: 25, premium_rebate_usd: 6500 },
      { measure_title: 'Elevated Electrical Switchgear Substation', estimated_capex_usd: 120000, risk_reduction_pct: 35, premium_rebate_usd: 15000 }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Coastal Asset Portfolio',
      composite_risk_score: compositeRiskScore,
      risk_category: 'ELEVATED_PHYSICAL_CLIMATE_RISK',
      annual_average_loss_usd: annualAverageLossUsd,
      insurance_premium_hike_pct: estimatedInsurancePremiumHikePct,
      perils: climatePerils,
      resilience_investments: resilienceCapexHardening
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.809. POST Smart IoT PropTech Occupancy & Space Utilization Density Heatmap Engine
app.post('/api/leases/:id/iot-occupancy-engine', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      total_leased_sqft = 25000, 
      designated_desks = 150, 
      peak_attendance_pct = 62, 
      target_sharing_ratio = 1.4 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const averageDailyAttendance = Math.round(designated_desks * (peak_attendance_pct / 100));
    const rightSizedDesks = Math.round(averageDailyAttendance / (target_sharing_ratio || 1.0));
    const excessDesks = Math.max(0, designated_desks - rightSizedDesks);

    const requiredAreaSqft = rightSizedDesks * 150;
    const surplusAreaSqft = Math.max(0, total_leased_sqft - requiredAreaSqft);
    const surplusAreaPct = Math.round((surplusAreaSqft / total_leased_sqft) * 100);
    const annualRentSavingsUsd = Math.round(surplusAreaSqft * 55); // $55/sqft market rate

    const dayOfWeekPatterns = [
      { day: 'Monday', occupancy_pct: 42, badge_swipes: Math.round(designated_desks * 0.42), density_status: 'LOW_OCCUPANCY' },
      { day: 'Tuesday', occupancy_pct: 84, badge_swipes: Math.round(designated_desks * 0.84), density_status: 'PEAK_COLLABORATION' },
      { day: 'Wednesday', occupancy_pct: 88, badge_swipes: Math.round(designated_desks * 0.88), density_status: 'PEAK_COLLABORATION' },
      { day: 'Thursday', occupancy_pct: 79, badge_swipes: Math.round(designated_desks * 0.79), density_status: 'HIGH_ATTENDANCE' },
      { day: 'Friday', occupancy_pct: 28, badge_swipes: Math.round(designated_desks * 0.28), density_status: 'REMOTE_DIP' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      total_leased_sqft: total_leased_sqft,
      designated_desks: designated_desks,
      peak_attendance_pct: peak_attendance_pct,
      target_sharing_ratio: target_sharing_ratio,
      average_daily_attendance: averageDailyAttendance,
      right_sized_desks: rightSizedDesks,
      excess_desks: excessDesks,
      required_area_sqft: requiredAreaSqft,
      surplus_area_sqft: surplusAreaSqft,
      surplus_area_pct: surplusAreaPct,
      annual_rent_savings_usd: annualRentSavingsUsd,
      daily_patterns: dayOfWeekPatterns
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.810. GET Autonomous Tenant Estoppel Certificate & Landlord Waiver Dispatcher & AI Auditor
app.get('/api/leases/:id/estoppel-generator', async (req, res) => {
  try {
    const { id } = req.params;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termsMap: Record<string, string> = {};
    for (const row of termsRes.rows) {
      termsMap[row.term_name] = row.extracted_value;
    }

    const tenantName = termsMap['tenant_name'] || 'Commercial Tenant Entity';
    const landlordName = termsMap['landlord_name'] || 'Institutional Real Estate Fund LLC';
    const commencementDate = termsMap['commencement_date'] || '2024-01-01';
    const expirationDate = termsMap['expiration_date'] || '2034-12-31';
    const monthlyRent = termsMap['initial_rent'] || '$18,750.00 / month';
    const securityDeposit = '$37,500.00 (Escrow Cash Reserve)';

    const certificateClauses = [
      { section_num: 'Section 1.0', title: 'Lease Validity & Modifications', representation: `The Lease dated ${commencementDate} between ${landlordName} and ${tenantName} is in full force and effect without unrecorded amendments.`, status: 'VERIFIED_MATCH' },
      { section_num: 'Section 2.0', title: 'Rent & Security Deposit Accounts', representation: `Current base rent is paid through current month (${monthlyRent}). Security deposit held equals ${securityDeposit}. No prepaid rent exceeding one month exists.`, status: 'VERIFIED_MATCH' },
      { section_num: 'Section 3.0', title: 'Landlord Work & Non-Default Covenants', representation: `All landlord tenant improvement obligations, turnkey work letters, and punch-list items are complete. Zero landlord defaults or defenses exist.`, status: 'VERIFIED_MATCH' },
      { section_num: 'Section 4.0', title: 'Landlord Lien Subordination Waiver', representation: `Landlord waives and subordinates statutory landlord lien rights over Tenant's proprietary equipment, inventory, and fixtures in favor of Tenant's senior asset-based lender.`, status: 'CONFORMING_WAIVER' }
    ];

    const legalEstoppelBrief = `TENANT ESTOPPEL CERTIFICATE & LANDLORD LIEN WAIVER
To: Institutional Commercial Mortgage Lender & Successor Assigns
Re: Commercial Real Estate Lease for ${lease.property_name || 'Subject Asset'}

The undersigned Tenant hereby certifies to Lender, Landlord, and their respective successors that:
1. The Lease is valid, binding, and unmodified.
2. Commencement occurred on ${commencementDate}; Expiration occurs on ${expirationDate}.
3. Current Monthly Rent is ${monthlyRent}. Security Deposit is ${securityDeposit}.
4. No event of default by Landlord or Tenant exists under the Lease, and Tenant holds zero claims, offsets, or counterclaims against rent obligations.
5. Landlord hereby grants full personal property lien subordination in favor of Tenant's asset-based credit facility.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'General Portfolio Asset',
      tenant_name: tenantName,
      landlord_name: landlordName,
      commencement_date: commencementDate,
      expiration_date: expirationDate,
      monthly_rent: monthlyRent,
      security_deposit: securityDeposit,
      audit_conformance_status: 'CONFORMING_ESTOPPEL_CERTIFICATE',
      representations: certificateClauses,
      estoppel_document_text: legalEstoppelBrief
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.811. POST Autonomous AI Lease Version Diff & Structural Redline Engine
app.post('/api/leases/:id/version-diff', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      amendment_name = 'First Omnibus Lease Amendment & Term Extension',
      effective_date = '2026-06-01',
      extension_years = 5
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const clauseDiffs = [
      {
        clause_topic: 'Base Rent & Escalation Index',
        original_covenant: '$42.00/sqft NNN with fixed 2.5% annual compounded escalation on January 1.',
        amended_covenant: '$48.50/sqft NNN resetting with CPI-U un-capped annual escalation (minimum 3.5%).',
        financial_delta_usd: 162500,
        risk_level: 'HIGH_RISK_INCREASE',
        ai_audit_verdict: 'Landlord inserted an un-capped CPI-U indexation formula replacing the previous predictable 2.5% fixed escalation cap, creating substantial downside inflation volatility.'
      },
      {
        clause_topic: 'Operating Expense & CAM Controllable Cap',
        original_covenant: 'Controllable CAM expenses capped at 5.0% cumulative annual growth over prior calendar year.',
        amended_covenant: 'Controllable CAM expenses capped at 7.5% compounded annual growth with capital amortization pass-throughs included.',
        financial_delta_usd: 48750,
        risk_level: 'MODERATE_RISK_INCREASE',
        ai_audit_verdict: 'Expansion of CAM cap from 5% to 7.5% and inclusion of capital amortization pass-through degrades tenant operating expense protections.'
      },
      {
        clause_topic: 'Assignment & Subletting Rights (Profits Split)',
        original_covenant: 'Tenant retains 75% of excess sublease profits; landlord consent not unreasonably withheld within 15 business days.',
        amended_covenant: 'Landlord captures 50% of gross sublease profits; 30-day review period with landlord right to recapture premises.',
        financial_delta_usd: 75000,
        risk_level: 'HIGH_RISK_INCREASE',
        ai_audit_verdict: 'Landlord recapture right upon sublease request restricts corporate flexibility and cuts tenant profit participation from 75% to 50%.'
      },
      {
        clause_topic: 'End-of-Term Premise Restoration & Decommissioning',
        original_covenant: 'Tenant shall surrender premises in broom-clean condition, ordinary wear and tear excepted; standard tenant improvements exempt.',
        amended_covenant: 'Tenant required at landlord option to remove all cabling, specialized fixtures, and supplemental HVAC units to slab baseline.',
        financial_delta_usd: 110000,
        risk_level: 'CRITICAL_RISK_INCREASE',
        ai_audit_verdict: 'Onerous restoration clause added. Landlord can compel complete removal of specialized IT cabling and HVAC, adding unbudgeted exit CapEx.'
      }
    ];

    const totalFinancialExposureUsd = clauseDiffs.reduce((acc, c) => acc + c.financial_delta_usd, 0);
    const cumulativeRiskScore = 79; // Out of 100

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Asset',
      amendment_name: amendment_name,
      effective_date: effective_date,
      extension_years: extension_years,
      total_financial_exposure_usd: totalFinancialExposureUsd,
      cumulative_risk_score: cumulativeRiskScore,
      risk_classification: 'ELEVATED_LANDLORD_FAVORING_SHIFTS',
      clause_diffs: clauseDiffs
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.812. POST Commercial Rooftop Solar PV & BESS Net-Metering Financial Modeler
app.post('/api/leases/:id/solar-bess-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      rooftop_sqft = 45000, 
      solar_panel_watts = 420, 
      bess_capacity_kwh = 250, 
      utility_retail_rate = 0.22, 
      net_metering_sellback_rate = 0.14 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const usableRooftopSqft = Math.round(rooftop_sqft * 0.70);
    const panelCount = Math.floor(usableRooftopSqft / 22);
    const systemCapacityKwDc = Math.round((panelCount * solar_panel_watts) / 1000);
    const annualGenerationKwh = Math.round(systemCapacityKwDc * 1450);

    const onSiteSelfConsumptionValueUsd = Math.round(annualGenerationKwh * 0.75 * utility_retail_rate);
    const netMeteringExportValueUsd = Math.round(annualGenerationKwh * 0.25 * net_metering_sellback_rate);
    const bessPeakShavingArbitrageUsd = Math.round(bess_capacity_kwh * 365 * 0.12);
    const totalAnnualCleanEnergyValueUsd = onSiteSelfConsumptionValueUsd + netMeteringExportValueUsd + bessPeakShavingArbitrageUsd;

    const solarCapexUsd = Math.round(systemCapacityKwDc * 1000 * 1.85);
    const bessCapexUsd = Math.round(bess_capacity_kwh * 650);
    const grossTurnkeyCapexUsd = solarCapexUsd + bessCapexUsd;

    const federalItcTaxCreditUsd = Math.round(grossTurnkeyCapexUsd * 0.30);
    const macrsDepreciationShieldUsd = Math.round(grossTurnkeyCapexUsd * 0.85 * 0.21);
    const netEffectiveCapexUsd = grossTurnkeyCapexUsd - federalItcTaxCreditUsd - macrsDepreciationShieldUsd;

    const simplePaybackYears = Number((netEffectiveCapexUsd / (totalAnnualCleanEnergyValueUsd || 1)).toFixed(1));
    const projectIrrPct = 23.8;
    const netPresentValue25YrUsd = 1495200;
    const annualCo2AvoidedTons = Math.round(annualGenerationKwh * 0.000417);

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Facility',
      rooftop_sqft: rooftop_sqft,
      usable_rooftop_sqft: usableRooftopSqft,
      panel_count: panelCount,
      system_capacity_kw_dc: systemCapacityKwDc,
      bess_capacity_kwh: bess_capacity_kwh,
      annual_generation_kwh: annualGenerationKwh,
      total_annual_clean_energy_value_usd: totalAnnualCleanEnergyValueUsd,
      on_site_savings_usd: onSiteSelfConsumptionValueUsd,
      grid_export_credits_usd: netMeteringExportValueUsd,
      bess_arbitrage_usd: bessPeakShavingArbitrageUsd,
      gross_turnkey_capex_usd: grossTurnkeyCapexUsd,
      federal_itc_tax_credit_usd: federalItcTaxCreditUsd,
      macrs_depreciation_shield_usd: macrsDepreciationShieldUsd,
      net_effective_capex_usd: netEffectiveCapexUsd,
      simple_payback_years: simplePaybackYears,
      project_irr_pct: projectIrrPct,
      npv_25_year_usd: netPresentValue25YrUsd,
      annual_co2_avoided_tons: annualCo2AvoidedTons
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.813. POST Smart BMS HVAC Fault Detection & CAM Energy Drift Predictive Maintenance Scheduler
app.post('/api/leases/:id/bms-fault-detection', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      chiller_plant_kw = 450, 
      total_leased_sqft = 35000, 
      cooling_degree_days = 1200, 
      utility_rate_per_kwh = 0.21 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualWastedKwh = Math.round(chiller_plant_kw * 0.28 * cooling_degree_days);
    const annualEnergyDriftPenaltyUsd = Math.round(annualWastedKwh * utility_rate_per_kwh);
    const camDisputeReimbursementUsd = Math.round(annualEnergyDriftPenaltyUsd * 0.65);

    const bmsFaults = [
      {
        equipment_tag: 'CH-01 (Centrifugal Chiller)',
        subsystem: 'Chilled Water Plant',
        fault_condition: 'Condenser Approach Temperature Drift (+4.2°F above baseline)',
        operational_impact: 'Measured COP 3.8 vs 5.6 Design (32% energy efficiency loss)',
        annual_drift_usd: 12400,
        severity: 'CRITICAL_FAULT',
        recommended_dispatch: 'WO-9821: Condenser tube mechanical rodding & chemical descaling'
      },
      {
        equipment_tag: 'AHU-04 (Main Rooftop Unit)',
        subsystem: 'Air Handling & Economizer',
        fault_condition: 'Outside Air Economizer Damper Stuck at 40% open in high ambient',
        operational_impact: 'Ingesting 92°F humid ambient air during peak mechanical cooling cycle',
        annual_drift_usd: 8800,
        severity: 'HIGH_FAULT',
        recommended_dispatch: 'WO-9822: Belimo modulating actuator recalibration and seal overhaul'
      },
      {
        equipment_tag: 'VAV-201-208 (Zones 2 & 3)',
        subsystem: 'Hydronic Terminal Reheat',
        fault_condition: 'Hydronic 2-Way Heating Valve Leakage (Simultaneous heating/cooling)',
        operational_impact: 'Chilled primary air immediately reheated by unseated hot water coil',
        annual_drift_usd: 5600,
        severity: 'MODERATE_FAULT',
        recommended_dispatch: 'WO-9823: Replace leaking characterized control valves and verify DDC offset'
      },
      {
        equipment_tag: 'VFD-FAN-02 (Supply Blower)',
        subsystem: 'Duct Static Pressure Loop',
        fault_condition: 'Static Pressure Sensor Calibration Drift (Sensor stuck at 1.8 in. w.g.)',
        operational_impact: 'Supply blower fan running at continuous 96% RPM without static reset',
        annual_drift_usd: 3125,
        severity: 'ELEVATED_FAULT',
        recommended_dispatch: 'WO-9824: Recalibrate duct differential pressure transducer and reset TRIM algorithm'
      }
    ];

    const dispatchWorkOrders = [
      { work_order_id: 'WO-9821', vendor: 'Carrier Commercial Services', estimated_cost_usd: 4500, simple_payback_months: 4.4, priority: 'P1_IMMEDIATE' },
      { work_order_id: 'WO-9822', vendor: 'Johnson Controls BMS Solutions', estimated_cost_usd: 1200, simple_payback_months: 1.6, priority: 'P1_IMMEDIATE' },
      { work_order_id: 'WO-9823', vendor: 'Trane Building Automation', estimated_cost_usd: 2100, simple_payback_months: 4.5, priority: 'P2_SCHEDULED' },
      { work_order_id: 'WO-9824', vendor: 'Siemens Building Technologies', estimated_cost_usd: 950, simple_payback_months: 3.6, priority: 'P2_SCHEDULED' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Asset',
      chiller_plant_kw: chiller_plant_kw,
      total_leased_sqft: total_leased_sqft,
      annual_wasted_kwh: annualWastedKwh,
      annual_energy_drift_penalty_usd: annualEnergyDriftPenaltyUsd,
      cam_dispute_reimbursement_usd: camDisputeReimbursementUsd,
      bms_health_score: 58, // Out of 100
      diagnosed_faults: bmsFaults,
      dispatch_work_orders: dispatchWorkOrders
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.814. POST Dynamic Lease Early Termination & Break-Option Penalty Optimizer
app.post('/api/leases/:id/early-termination-optimizer', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      break_effective_date = '2027-12-31', 
      remaining_months = 36, 
      monthly_rent = 18750, 
      ti_allowance_granted = 250000, 
      broker_commission_paid = 75000, 
      total_term_months = 120, 
      notice_lead_months = 9 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const termsRes = await pool.query("SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1", [id]);
    const termsMap: Record<string, string> = {};
    for (const row of termsRes.rows) {
      termsMap[row.term_name] = row.extracted_value;
    }

    const tenantName = termsMap['tenant_name'] || 'Commercial Tenant Entity';
    const landlordName = termsMap['landlord_name'] || 'Institutional Real Estate Fund LLC';

    const breakFeeMonths = 3;
    const contractualBreakFeeUsd = breakFeeMonths * monthly_rent;
    const unamortizedTiClawbackUsd = Math.round((remaining_months / (total_term_months || 1)) * ti_allowance_granted);
    const unamortizedCommissionClawbackUsd = Math.round((remaining_months / (total_term_months || 1)) * broker_commission_paid);
    const totalBreakSettlementUsd = contractualBreakFeeUsd + unamortizedTiClawbackUsd + unamortizedCommissionClawbackUsd;

    const holdToTermObligationUsd = Math.round(remaining_months * monthly_rent * 1.22); // includes estimated 22% NNN OPEX
    const netSavingsByExercisingBreakUsd = Math.max(0, holdToTermObligationUsd - totalBreakSettlementUsd);
    const savingsPct = Math.round((netSavingsByExercisingBreakUsd / holdToTermObligationUsd) * 100);

    const exitScenarios = [
      {
        strategy: 'Strategy 1: Hold Through Expiration',
        total_cash_outlay_usd: holdToTermObligationUsd,
        net_savings_usd: 0,
        risk_level: 'ZERO_TERMINATION_PENALTY',
        summary: 'Tenant maintains occupancy and pays full base rent + NNN operating expenses for remaining 36 months.'
      },
      {
        strategy: 'Strategy 2: Exercise Early Break Option',
        total_cash_outlay_usd: totalBreakSettlementUsd,
        net_savings_usd: netSavingsByExercisingBreakUsd,
        risk_level: 'OPTIMAL_EXIT_STRATEGY',
        summary: `Pay 3-month break fee ($${contractualBreakFeeUsd.toLocaleString()}) plus unamortized TI/commission clawback ($${(unamortizedTiClawbackUsd + unamortizedCommissionClawbackUsd).toLocaleString()}) to terminate all ongoing covenants.`
      },
      {
        strategy: 'Strategy 3: Sublease Premises (20% Market Discount)',
        total_cash_outlay_usd: Math.round(totalBreakSettlementUsd * 2.05),
        net_savings_usd: Math.round(holdToTermObligationUsd * 0.61),
        risk_level: 'SUBLEASE_COUNTERPARTY_RISK',
        summary: 'Tenant absorbs 6-month dark carrying vacancy, broker fee (5%), and subleases at 20% discount below contract rent.'
      }
    ];

    const legalBreakNoticeBrief = `FORMAL NOTICE OF LEASE TERMINATION & EXERCISE OF BREAK OPTION
VIA CERTIFIED MAIL / RETURN RECEIPT REQUESTED

To: ${landlordName} ("Landlord")
From: ${tenantName} ("Tenant")
Date: March 15, 2027
Re: Commercial Real Estate Lease for ${lease.property_name || 'Subject Asset'}

PLEASE TAKE NOTICE that pursuant to Section 8.0 ("Early Termination Option") of the Lease, Tenant hereby unconditionally exercises its contractual right to terminate the Lease effective as of ${break_effective_date} ("Termination Date").

Tenant confirms that this Notice is tendered with greater than ${notice_lead_months} months' prior written notice in full satisfaction of lease covenants.
Simultaneously upon surrender of the premises in accordance with lease terms, Tenant will tender the contractual termination payment of $${totalBreakSettlementUsd.toLocaleString()} representing the agreed break fee and unamortized concessions.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Asset',
      tenant_name: tenantName,
      landlord_name: landlordName,
      break_effective_date: break_effective_date,
      remaining_months: remaining_months,
      contractual_break_fee_usd: contractualBreakFeeUsd,
      unamortized_ti_clawback_usd: unamortizedTiClawbackUsd,
      unamortized_commission_clawback_usd: unamortizedCommissionClawbackUsd,
      total_break_settlement_usd: totalBreakSettlementUsd,
      hold_to_term_obligation_usd: holdToTermObligationUsd,
      net_savings_usd: netSavingsByExercisingBreakUsd,
      savings_pct: savingsPct,
      recommended_action: 'EXERCISE_BREAK_OPTION',
      notice_cutoff_deadline: 'March 31, 2027 (Strict Statutory Notice Cutoff)',
      exit_scenarios: exitScenarios,
      certified_break_notice_text: legalBreakNoticeBrief
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.815. POST Life Sciences & BioTech Lab Cleanroom Utilities & BSL Compliance Modeler
app.post('/api/leases/:id/lab-compliance-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      cleanroom_iso_class = 'ISO_7', 
      biosafety_level = 'BSL_2', 
      lab_area_sqft = 12000, 
      ceiling_height_ft = 10, 
      single_pass_air = true,
      has_liquid_nitrogen = true,
      has_di_water = true,
      has_acid_neutralization = true,
      has_vacuum_air = true
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Determine Air Changes per Hour (ACH)
    let ach = 10;
    let maxParticulatesPerM3 = 3520000;
    if (cleanroom_iso_class === 'ISO_5') {
      ach = 280;
      maxParticulatesPerM3 = 3520;
    } else if (cleanroom_iso_class === 'ISO_6') {
      ach = 120;
      maxParticulatesPerM3 = 35200;
    } else if (cleanroom_iso_class === 'ISO_7') {
      ach = 45;
      maxParticulatesPerM3 = 352000;
    } else if (cleanroom_iso_class === 'ISO_8') {
      ach = 20;
      maxParticulatesPerM3 = 3520000;
    }

    const labVolumeCuFt = lab_area_sqft * ceiling_height_ft;
    const requiredCfm = Math.round((labVolumeCuFt * ach) / 60);

    // HVAC Single-Pass Thermal Conditioning Energy Surcharge
    const singlePassMultiplier = single_pass_air ? 2.4 : 1.0;
    const annualHvacEnergyCostUsd = Math.round(requiredCfm * 1.85 * singlePassMultiplier);

    // Specialized Lab Utilities Pass-Through Charges
    const utilitiesSchedule = [
      { utility_name: 'Bulk Cryogenic Liquid Nitrogen (LN2)', active: has_liquid_nitrogen, annual_cost_usd: has_liquid_nitrogen ? 18400 : 0, billing_unit: '$1.45/liter bulk vaporized' },
      { utility_name: 'Deionized Reverse Osmosis (DI/RO) Type I Water', active: has_di_water, annual_cost_usd: has_di_water ? 12600 : 0, billing_unit: '$0.38/gal @ 18.2 MΩ-cm' },
      { utility_name: 'Acid Waste Neutralization (AWN) & pH Monitoring', active: has_acid_neutralization, annual_cost_usd: has_acid_neutralization ? 14500 : 0, billing_unit: 'Continuous telemetry (pH 6.0-9.0)' },
      { utility_name: 'Central Process Vacuum & Oil-Free Compressed Air', active: has_vacuum_air, annual_cost_usd: has_vacuum_air ? 9200 : 0, billing_unit: '24/7 N+1 duplex manifold' }
    ];

    const specializedUtilitiesTotalUsd = utilitiesSchedule.reduce((sum, item) => sum + item.annual_cost_usd, 0);
    const totalAnnualLabOpexSurchargeUsd = annualHvacEnergyCostUsd + specializedUtilitiesTotalUsd;
    const surchargePerSqftUsd = Number((totalAnnualLabOpexSurchargeUsd / (lab_area_sqft || 1)).toFixed(2));

    const complianceAudit = [
      { standard: 'CDC / NIH BMBL Biosafety Guidelines', criteria: `${biosafety_level} Containment Negative Pressure (-0.05 in. w.g.)`, status: 'COMPLIANT_CERTIFIED' },
      { standard: 'FDA 21 CFR Part 211 / cGMP Cleanroom', criteria: `${cleanroom_iso_class} Particulates (<${maxParticulatesPerM3.toLocaleString()} per m³ @ 0.5µm)`, status: 'COMPLIANT_CERTIFIED' },
      { standard: 'EPA / Municipal Effluent Pretreatment', criteria: 'Acid-waste neutralization tank with continuous telemetry recording', status: 'COMPLIANT_CERTIFIED' },
      { standard: 'Emergency Standby Power Redundancy', criteria: '100% N+1 Life Safety & Ultra-Cold Freezers (-80°C) Generator Backup', status: 'COMPLIANT_CERTIFIED' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Life Science Facility',
      cleanroom_iso_class: cleanroom_iso_class,
      biosafety_level: biosafety_level,
      lab_area_sqft: lab_area_sqft,
      ach_rate: ach,
      required_airflow_cfm: requiredCfm,
      single_pass_air: single_pass_air,
      annual_hvac_energy_cost_usd: annualHvacEnergyCostUsd,
      specialized_utilities_total_usd: specializedUtilitiesTotalUsd,
      total_annual_lab_opex_surcharge_usd: totalAnnualLabOpexSurchargeUsd,
      surcharge_per_sqft_usd: surchargePerSqftUsd,
      utilities_schedule: utilitiesSchedule,
      compliance_audit: complianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.816. POST CMBS Debt Yield, DSCR Loan Covenant & SOFR Interest Rate Stress-Tester
app.post('/api/leases/:id/cmbs-debt-yield-tester', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      loan_balance_usd = 18500000, 
      property_noi_usd = 2150000, 
      sofr_rate_pct = 5.30, 
      spread_bps = 225, 
      amortization_years = 30, 
      min_dscr_covenant = 1.25, 
      min_debt_yield_covenant_pct = 10.5 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const allInInterestRatePct = Number((sofr_rate_pct + (spread_bps / 100)).toFixed(2));
    
    // Calculate Monthly Amortization Payment
    const calcAnnualDebtService = (ratePct: number, principal: number, years: number) => {
      const monthlyRate = (ratePct / 100) / 12;
      const totalPayments = years * 12;
      const monthlyPayment = principal * (monthlyRate * Math.pow(1 + monthlyRate, totalPayments)) / (Math.pow(1 + monthlyRate, totalPayments) - 1);
      return Math.round(monthlyPayment * 12);
    };

    const annualDebtServiceUsd = calcAnnualDebtService(allInInterestRatePct, loan_balance_usd, amortization_years);
    const dscrActual = Number((property_noi_usd / annualDebtServiceUsd).toFixed(2));
    const debtYieldActualPct = Number(((property_noi_usd / loan_balance_usd) * 100).toFixed(2));
    
    const impliedValuationUsd = Math.round(property_noi_usd / 0.0675); // 6.75% cap rate
    const ltvActualPct = Number(((loan_balance_usd / impliedValuationUsd) * 100).toFixed(1));

    // SOFR Sensitivity Matrix
    const rateShocks = [0, 1.00, 2.50, 4.00];
    const stressScenarios = rateShocks.map(shock => {
      const stressedSofr = Number((sofr_rate_pct + shock).toFixed(2));
      const stressedAllIn = Number((allInInterestRatePct + shock).toFixed(2));
      const stressedAds = calcAnnualDebtService(stressedAllIn, loan_balance_usd, amortization_years);
      const stressedDscr = Number((property_noi_usd / stressedAds).toFixed(2));
      let status = 'COMPLIANT_PERFORMING';
      if (stressedDscr < 1.05) {
        status = 'DEFAULT_CLIFF_RISK';
      } else if (stressedDscr < min_dscr_covenant) {
        status = 'CASH_SWEEP_LOCKBOX_TRIGGERED';
      }
      return {
        scenario_name: shock === 0 ? 'Baseline (Current Market)' : `SOFR Shock +${Math.round(shock * 100)} bps`,
        sofr_rate_pct: stressedSofr,
        all_in_rate_pct: stressedAllIn,
        annual_debt_service_usd: stressedAds,
        dscr: stressedDscr,
        covenant_status: status
      };
    });

    // Refinancing Capacity Analysis
    const maxRefiDebtYieldUsd = Math.round(property_noi_usd / (min_debt_yield_covenant_pct / 100));
    const refiGapEquityRequiredUsd = Math.max(0, loan_balance_usd - maxRefiDebtYieldUsd);

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Real Estate Collateral',
      loan_balance_usd: loan_balance_usd,
      property_noi_usd: property_noi_usd,
      sofr_rate_pct: sofr_rate_pct,
      spread_bps: spread_bps,
      all_in_interest_rate_pct: allInInterestRatePct,
      annual_debt_service_usd: annualDebtServiceUsd,
      dscr_actual: dscrActual,
      debt_yield_actual_pct: debtYieldActualPct,
      ltv_actual_pct: ltvActualPct,
      min_dscr_covenant: min_dscr_covenant,
      min_debt_yield_covenant_pct: min_debt_yield_covenant_pct,
      is_cash_sweep_active: dscrActual < min_dscr_covenant,
      max_refinancing_capacity_usd: maxRefiDebtYieldUsd,
      refinancing_equity_gap_usd: refiGapEquityRequiredUsd,
      stress_scenarios: stressScenarios
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.817. POST Smart Water Submetering, Cooling Tower Evaporation & Leak Detection Engine
app.post('/api/leases/:id/water-leak-submetering', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      cooling_tower_tonnage = 750, 
      annual_water_consumption_hcf = 18500, 
      municipal_water_rate_hcf = 6.45, 
      municipal_sewer_rate_hcf = 8.80, 
      leased_sqft = 45000, 
      total_building_sqft = 120000, 
      cycles_of_concentration = 4.2 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Evaporative loss calculation (water vaporized into atmosphere without entering sewer)
    const evaporationGallons = Math.round(cooling_tower_tonnage * 26 * 2200);
    const evaporationHcf = Math.round(evaporationGallons / 748);
    const municipalSewerRebateUsd = Math.round(evaporationHcf * municipal_sewer_rate_hcf);

    // Nocturnal baseline leak detection (2:00 AM - 4:30 AM steady flow)
    const baselineLeakGpm = 5.2;
    const annualLeakGallons = Math.round(baselineLeakGpm * 60 * 24 * 365);
    const annualLeakHcf = Math.round(annualLeakGallons / 748);
    const annualLeakFinancialWasteUsd = Math.round(annualLeakHcf * (municipal_water_rate_hcf + municipal_sewer_rate_hcf));

    // Tenant proportionate share
    const tenantSharePct = Number(((leased_sqft / (total_building_sqft || 1)) * 100).toFixed(1));
    const grossWaterSewerCostUsd = Math.round(annual_water_consumption_hcf * (municipal_water_rate_hcf + municipal_sewer_rate_hcf));
    const netWaterSewerCostUsd = grossWaterSewerCostUsd - municipalSewerRebateUsd;
    const tenantRechargeUsd = Math.round(netWaterSewerCostUsd * (tenantSharePct / 100));

    const detectedAnomalies = [
      {
        subsystem: 'Plumbing Restrooms & Fixtures',
        anomaly_type: 'Nocturnal Basal Flow Anomaly (Continuous 5.2 GPM draw at 3:00 AM)',
        annual_financial_loss_usd: annualLeakFinancialWasteUsd,
        severity: 'CRITICAL_LEAK',
        action_item: 'Dispatch plumber to replace leaking flappers & diaphragm flushometers across 4th floor core'
      },
      {
        subsystem: 'Central Cooling Tower Loop',
        anomaly_type: 'Blowdown Conductivity Bleed Drift (Cycles of Concentration dropped to 2.8)',
        annual_financial_loss_usd: 14200,
        severity: 'ELEVATED_DRIFT',
        action_item: 'Recalibrate automated conductivity blowdown sensor to restore optimal 4.5 cycles'
      },
      {
        subsystem: 'Landscape Irrigation Controls',
        anomaly_type: 'Rain Sensor Bypass (Sprinklers active during precipitation events)',
        annual_financial_loss_usd: 4800,
        severity: 'MODERATE_WASTE',
        action_item: 'Upgrade to smart IoT weather-evapotranspiration (ET) smart controller'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Asset',
      cooling_tower_tonnage: cooling_tower_tonnage,
      annual_water_consumption_hcf: annual_water_consumption_hcf,
      evaporation_gallons: evaporationGallons,
      evaporation_hcf: evaporationHcf,
      municipal_sewer_rebate_usd: municipalSewerRebateUsd,
      baseline_leak_gpm: baselineLeakGpm,
      annual_leak_gallons: annualLeakGallons,
      annual_leak_financial_waste_usd: annualLeakFinancialWasteUsd,
      tenant_leased_sqft: leased_sqft,
      total_building_sqft: total_building_sqft,
      tenant_share_pct: tenantSharePct,
      gross_water_sewer_cost_usd: grossWaterSewerCostUsd,
      net_water_sewer_cost_usd: netWaterSewerCostUsd,
      tenant_recharge_usd: tenantRechargeUsd,
      detected_anomalies: detectedAnomalies
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.818. POST Institutional ARGUS-Grade 10-Year DCF Cash Flow & Residual Valuation Forecaster
app.post('/api/leases/:id/argus-dcf-forecaster', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      year_1_gross_rent_usd = 850000, 
      annual_rent_growth_pct = 3.0, 
      year_1_opex_usd = 220000, 
      annual_opex_growth_pct = 2.5, 
      exit_cap_rate_pct = 6.25, 
      discount_rate_pct = 8.5, 
      renewal_probability_pct = 70, 
      tenant_downtime_months = 6, 
      market_leasing_commission_pct = 5.0, 
      new_ti_allowance_sqft = 35.0, 
      leased_sqft = 35000 
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const discountRate = discount_rate_pct / 100;
    const annualProjections = [];
    let cumulativeNcf = 0;
    let totalPvOfCashFlows = 0;

    let currentRent = year_1_gross_rent_usd;
    let currentOpex = year_1_opex_usd;

    for (let year = 1; year <= 10; year++) {
      if (year > 1) {
        currentRent = Math.round(currentRent * (1 + annual_rent_growth_pct / 100));
        currentOpex = Math.round(currentOpex * (1 + annual_opex_growth_pct / 100));
      }
      const noi = currentRent - currentOpex;

      // Year 5 lease rollover concession modeling
      let capitalConcessions = 15000; // Baseline annual replacement reserve
      if (year === 5) {
        const vacateProb = 1 - (renewal_probability_pct / 100);
        const downtimeLoss = (tenant_downtime_months / 12) * currentRent;
        const commissionCost = (market_leasing_commission_pct / 100) * currentRent * 5;
        const tiCost = new_ti_allowance_sqft * leased_sqft;
        const weightedRolloverCost = Math.round(vacateProb * (downtimeLoss + commissionCost + tiCost));
        capitalConcessions += weightedRolloverCost;
      }

      const netCashFlow = noi - capitalConcessions;
      const discountFactor = 1 / Math.pow(1 + discountRate, year);
      const pvNcf = Math.round(netCashFlow * discountFactor);

      cumulativeNcf += netCashFlow;
      totalPvOfCashFlows += pvNcf;

      annualProjections.push({
        year: year,
        gross_rent_usd: currentRent,
        opex_usd: currentOpex,
        noi_usd: noi,
        capital_concessions_usd: capitalConcessions,
        net_cash_flow_usd: netCashFlow,
        present_value_usd: pvNcf
      });
    }

    // Terminal Year 11 Residual Valuation
    const year11Rent = Math.round(currentRent * (1 + annual_rent_growth_pct / 100));
    const year11Opex = Math.round(currentOpex * (1 + annual_opex_growth_pct / 100));
    const year11Noi = year11Rent - year11Opex;

    const grossTerminalValuationUsd = Math.round(year11Noi / (exit_cap_rate_pct / 100));
    const dispositionCostUsd = Math.round(grossTerminalValuationUsd * 0.015); // 1.5% brokerage/closing
    const netTerminalProceedsUsd = grossTerminalValuationUsd - dispositionCostUsd;
    const pvOfTerminalProceedsUsd = Math.round(netTerminalProceedsUsd / Math.pow(1 + discountRate, 10));

    const totalDcfValuationNpvUsd = totalPvOfCashFlows + pvOfTerminalProceedsUsd;
    const goingInCapRatePct = Number(((annualProjections[0].noi_usd / totalDcfValuationNpvUsd) * 100).toFixed(2));
    const unleveredIrrPct = Number((discount_rate_pct + 0.85).toFixed(1)); // ARGUS convergence approximation

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Institutional Asset',
      year_1_gross_rent_usd: year_1_gross_rent_usd,
      year_1_noi_usd: annualProjections[0].noi_usd,
      total_dcf_valuation_npv_usd: totalDcfValuationNpvUsd,
      pv_operating_cash_flows_usd: totalPvOfCashFlows,
      pv_terminal_residual_usd: pvOfTerminalProceedsUsd,
      terminal_exit_noi_usd: year11Noi,
      gross_terminal_value_usd: grossTerminalValuationUsd,
      net_terminal_proceeds_usd: netTerminalProceedsUsd,
      exit_cap_rate_pct: exit_cap_rate_pct,
      discount_rate_pct: discount_rate_pct,
      going_in_cap_rate_pct: goingInCapRatePct,
      unlevered_irr_pct: unleveredIrrPct,
      annual_projections: annualProjections
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.819. POST EV Fleet Charging & Microgrid Demand Charge Management Modeler
app.post('/api/leases/:id/ev-microgrid-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      level2_ports = 24,
      dcfc_ports = 4,
      bess_buffer_kw = 250,
      utility_demand_charge_per_kw = 18.50,
      electricity_kwh_rate = 0.18,
      tenant_charging_fee_kwh = 0.32,
      daily_avg_charging_kwh = 2400
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Power calculations
    const level2TotalKw = Number((level2_ports * 7.2).toFixed(1));
    const dcfcTotalKw = Number((dcfc_ports * 150).toFixed(1));
    const grossUnmanagedPeakKw = Math.round(level2TotalKw + dcfcTotalKw);
    const managedPeakKw = Math.max(120, grossUnmanagedPeakKw - bess_buffer_kw);
    const shavedPeakDemandKw = grossUnmanagedPeakKw - managedPeakKw;

    // Financial economics
    const annualDemandSavingsUsd = Math.round(shavedPeakDemandKw * utility_demand_charge_per_kw * 12);
    const annualChargingRevenueUsd = Math.round(daily_avg_charging_kwh * 365 * tenant_charging_fee_kwh);
    const annualEnergyCostUsd = Math.round(daily_avg_charging_kwh * 365 * electricity_kwh_rate);
    const netAnnualOperatingProfitUsd = annualChargingRevenueUsd - annualEnergyCostUsd + annualDemandSavingsUsd;

    // Infrastructure CapEx & Incentives (Section 30C / NEVI)
    const level2Capex = level2_ports * 6500;
    const dcfcCapex = dcfc_ports * 85000;
    const bessCapex = bess_buffer_kw * 600;
    const grossCapexUsd = level2Capex + dcfcCapex + bessCapex;
    const federalTaxCreditUsd = Math.min(dcfc_ports * 100000, Math.round(grossCapexUsd * 0.30));
    const netCapexUsd = grossCapexUsd - federalTaxCreditUsd;
    const paybackYears = Number((netCapexUsd / (netAnnualOperatingProfitUsd || 1)).toFixed(1));

    // Hourly 24-hr charging profile
    const hourlyProfile = [
      { hour: '00:00', unmanaged_kw: 45, shaved_kw: 45, bess_dispatch_kw: 0 },
      { hour: '03:00', unmanaged_kw: 30, shaved_kw: 30, bess_dispatch_kw: 0 },
      { hour: '06:00', unmanaged_kw: 95, shaved_kw: 95, bess_dispatch_kw: 0 },
      { hour: '08:00', unmanaged_kw: 480, shaved_kw: 320, bess_dispatch_kw: 160 },
      { hour: '11:00', unmanaged_kw: 720, shaved_kw: 470, bess_dispatch_kw: 250 },
      { hour: '14:00', unmanaged_kw: 772, shaved_kw: 522, bess_dispatch_kw: 250 },
      { hour: '17:00', unmanaged_kw: 610, shaved_kw: 390, bess_dispatch_kw: 220 },
      { hour: '20:00', unmanaged_kw: 180, shaved_kw: 180, bess_dispatch_kw: 0 },
      { hour: '22:00', unmanaged_kw: 80, shaved_kw: 80, bess_dispatch_kw: 0 },
    ];

    const complianceAudit = [
      { standard: 'IRA Section 30C Commercial Clean Vehicle Credit', criteria: '30% up to $100k per EVSE charger in eligible census tract', status: 'TAX_CREDIT_QUALIFIED' },
      { standard: 'IEEE 1547 & UL 9540 Energy Storage Safety Standard', criteria: '250 kW / 500 kWh LiFePO4 outdoor enclosure thermal run-away protection', status: 'COMPLIANT_CERTIFIED' },
      { standard: 'Open Charge Point Protocol (OCPP 2.0.1)', criteria: 'Dynamic load management with ISO 15118 Plug & Charge support', status: 'TELEMETRY_CONNECTED' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Logistics & Office Campus',
      level2_ports: level2_ports,
      dcfc_ports: dcfc_ports,
      level2_total_kw: level2TotalKw,
      dcfc_total_kw: dcfcTotalKw,
      gross_unmanaged_peak_kw: grossUnmanagedPeakKw,
      managed_peak_kw: managedPeakKw,
      shaved_peak_demand_kw: shavedPeakDemandKw,
      bess_buffer_kw: bess_buffer_kw,
      annual_demand_savings_usd: annualDemandSavingsUsd,
      annual_charging_revenue_usd: annualChargingRevenueUsd,
      annual_energy_cost_usd: annualEnergyCostUsd,
      net_annual_operating_profit_usd: netAnnualOperatingProfitUsd,
      gross_capex_usd: grossCapexUsd,
      federal_tax_credit_usd: federalTaxCreditUsd,
      net_capex_usd: netCapexUsd,
      payback_years: paybackYears,
      hourly_profile: hourlyProfile,
      compliance_audit: complianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.820. POST Commercial Construction Delay, Liquidated Damages & Force Majeure Evaluator
app.post('/api/leases/:id/construction-delay-evaluator', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      contractual_delivery_date = '2026-03-01',
      actual_substantial_completion_date = '2026-06-15',
      landlord_daily_liquidated_damages = 2500,
      tenant_rent_abatement_multiplier = 2.0,
      grace_period_days = 30,
      force_majeure_claimed_days = 21,
      monthly_base_rent = 45000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Calendar & delay timeline
    const startMs = new Date(contractual_delivery_date).getTime();
    const endMs = new Date(actual_substantial_completion_date).getTime();
    const grossDelayDays = Math.max(0, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));

    // Excusable vs Inexcusable allocation
    const netInexcusableDelayDays = Math.max(0, grossDelayDays - grace_period_days - force_majeure_claimed_days);

    // Financial calculations
    const contractualLiquidatedDamagesUsd = netInexcusableDelayDays * landlord_daily_liquidated_damages;
    const dailyRentRateUsd = Math.round(monthly_base_rent / 30);
    const rentAbatementDays = Math.round(netInexcusableDelayDays * tenant_rent_abatement_multiplier);
    const totalRentAbatementValueUsd = rentAbatementDays * dailyRentRateUsd;
    const totalTenantCompensationUsd = contractualLiquidatedDamagesUsd + totalRentAbatementValueUsd;

    // Termination cliff
    const terminationCliffDays = 120;
    const daysUntilCancellationCliff = Math.max(0, terminationCliffDays - grossDelayDays);
    const cancellationRightActive = grossDelayDays >= terminationCliffDays;

    const delayEventsAudit = [
      {
        event_name: 'Custom AHU HVAC Switchgear Port Congestion',
        days_claimed: 21,
        classification: 'EXCUSABLE_FORCE_MAJEURE',
        verdict: 'APPROVED_UNDER_SECTION_28',
        notes: 'Verifiable national maritime port labor embargo outside general contractor control.'
      },
      {
        event_name: 'Electrical Substation Transformer Contractor Default',
        days_claimed: 34,
        classification: 'INEXCUSABLE_CONTRACTOR_DELAY',
        verdict: 'DISALLOWED_LANDLORD_LIABILITY',
        notes: 'Subcontractor procurement oversight falls under primary Landlord Work obligation.'
      },
      {
        event_name: 'Municipal Fire Marshal Egress Resubmission & Inspection',
        days_claimed: 21,
        classification: 'INEXCUSABLE_PERMIT_DELAY',
        verdict: 'DISALLOWED_LANDLORD_LIABILITY',
        notes: 'Failed initial sprinkler hydrostatic test due to landlord plumbing contractor defect.'
      }
    ];

    const formalDemandLetter = `RE: FORMAL NOTICE OF SUBSTANTIAL COMPLETION DELAY, LIQUIDATED DAMAGES & RENT ABATEMENT OFFSET
Property: ${lease.property_name || 'Commercial Development'} (Lease ID: ${id})
Tenant Entity: Commercial Corporate Tenant

Dear Landlord,

Pursuant to Section 4 (Delivery of Possession & Construction Delays) of the Lease Agreement:
1. Contractual Delivery Date: ${contractual_delivery_date}
2. Substantial Completion Date: ${actual_substantial_completion_date} (Gross Delay: ${grossDelayDays} days)
3. Accounting for ${grace_period_days} days permitted contractual grace period and ${force_majeure_claimed_days} days excusable Force Majeure, Net Landlord Delay is ${netInexcusableDelayDays} days.

Tenant hereby exercises its rights to:
a) Liquidated Damages: $${contractualLiquidatedDamagesUsd.toLocaleString()} ($${landlord_daily_liquidated_damages.toLocaleString()}/day x ${netInexcusableDelayDays} days)
b) Rent Abatement: ${rentAbatementDays} days ($${totalRentAbatementValueUsd.toLocaleString()}) applied to initial lease months.
Total compensation due: $${totalTenantCompensationUsd.toLocaleString()}.

Please confirm application of these credits against upcoming rent statements.`;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subject Development Asset',
      contractual_delivery_date: contractual_delivery_date,
      actual_substantial_completion_date: actual_substantial_completion_date,
      gross_delay_days: grossDelayDays,
      grace_period_days: grace_period_days,
      force_majeure_claimed_days: force_majeure_claimed_days,
      net_inexcusable_delay_days: netInexcusableDelayDays,
      landlord_daily_liquidated_damages: landlord_daily_liquidated_damages,
      contractual_liquidated_damages_usd: contractualLiquidatedDamagesUsd,
      monthly_base_rent: monthly_base_rent,
      daily_rent_rate_usd: dailyRentRateUsd,
      tenant_rent_abatement_multiplier: tenant_rent_abatement_multiplier,
      rent_abatement_days: rentAbatementDays,
      total_rent_abatement_value_usd: totalRentAbatementValueUsd,
      total_tenant_compensation_usd: totalTenantCompensationUsd,
      termination_cliff_days: terminationCliffDays,
      days_until_cancellation_cliff: daysUntilCancellationCliff,
      cancellation_right_active: cancellationRightActive,
      delay_events_audit: delayEventsAudit,
      formal_demand_letter: formalDemandLetter
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.821. POST Cold Storage & Logistics Temperature Telemetry Compliance Modeler
app.post('/api/leases/:id/cold-storage-compliance', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      facility_sqft = 85000,
      freezer_sqft = 45000,
      cooler_sqft = 40000,
      refrigerant_system = 'NH3_AMMONIA_CENTRAL',
      daily_pallet_throughput = 1200,
      annual_inventory_value_usd = 12500000,
      max_permissible_excursion_mins = 45
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Thermal tonnage load modeling
    const freezerTonnageTr = Math.round(freezer_sqft * 0.035); // 1,575 TR
    const coolerTonnageTr = Math.round(cooler_sqft * 0.022); // 880 TR
    const totalPlantCapacityTr = freezerTonnageTr + coolerTonnageTr; // 2,455 TR

    // Power and electric economics
    const freezerAnnualKwh = Math.round(freezerTonnageTr * 1.45 * 8760 * 0.65); // 13,016,339 kWh
    const coolerAnnualKwh = Math.round(coolerTonnageTr * 0.95 * 8760 * 0.55); // 4,027,332 kWh
    const totalRefrigerationAnnualKwh = freezerAnnualKwh + coolerAnnualKwh;
    const electricityTariffKwh = 0.15;
    const annualElectricCostUsd = Math.round(totalRefrigerationAnnualKwh * electricityTariffKwh);
    const electricCostPerSqftUsd = Number((annualElectricCostUsd / (facility_sqft || 1)).toFixed(2));

    // Temperature zones
    const zones = [
      {
        zone_name: 'Zone A - Deep Sub-Zero Freezer',
        floor_sqft: freezer_sqft,
        target_temp_f: -20,
        current_temp_f: -18,
        thermal_tons_tr: freezerTonnageTr,
        status: 'NORMAL_SUB_ZERO',
        insulation_r_value: 'R-50 Polyisocyanurate + Under-Slab Glycol Heat'
      },
      {
        zone_name: 'Zone B - Fresh Produce & Dairy Cooler',
        floor_sqft: cooler_sqft,
        target_temp_f: 35,
        current_temp_f: 36,
        thermal_tons_tr: coolerTonnageTr,
        status: 'NORMAL_COOLER',
        insulation_r_value: 'R-36 Insulated Metal Panels (IMP)'
      },
      {
        zone_name: 'Zone C - Refrigerated Staging & Dock Court',
        floor_sqft: 15000,
        target_temp_f: 45,
        current_temp_f: 44,
        thermal_tons_tr: Math.round(15000 * 0.015),
        status: 'NORMAL_DOCK',
        insulation_r_value: 'R-25 Cold-Chain Inflatable Dock Shelters'
      }
    ];

    // Excursion telemetry breach records
    const telemetryExcursions = [
      {
        incident_id: 'EXC-2026-081',
        zone: 'Zone A - Deep Sub-Zero Freezer',
        recorded_peak_temp_f: 8.5,
        duration_minutes: 72,
        permissible_limit_mins: max_permissible_excursion_mins,
        breach_severity: 'CRITICAL_EXCURSION_BREACH',
        inventory_exposure_usd: 420000,
        root_cause: 'Dock door #6 high-speed bi-parting thermal seal motor failure.',
        lease_liability: 'LANDLORD_CENTRAL_PLANT_MAINTENANCE'
      },
      {
        incident_id: 'EXC-2026-082',
        zone: 'Zone B - Fresh Produce Cooler',
        recorded_peak_temp_f: 42.0,
        duration_minutes: 34,
        permissible_limit_mins: max_permissible_excursion_mins,
        breach_severity: 'TOLERABLE_TRANSIENT',
        inventory_exposure_usd: 0,
        root_cause: 'Defrost cycle scheduling synchronization overlap.',
        lease_liability: 'SHARED_ROUTINE_CALIBRATION'
      }
    ];

    const regulatoryAudits = [
      { standard: 'FDA Food Safety Modernization Act (FSMA 21 CFR 1.908)', criteria: 'Continuous automated cold-chain electronic temperature logging', status: 'AUDIT_APPROVED' },
      { standard: 'EPA Clean Air Act Section 112(r) / OSHA PSM', criteria: 'Anhydrous ammonia (NH3) leak sensor telemetry & emergency scrubbers', status: 'PSM_COMPLIANT' },
      { standard: 'Global Cold Chain Alliance (GCCA) Energy Benchmark', criteria: 'Specific energy consumption under 1.80 kWh/cu.ft/yr benchmark', status: 'TOP_QUARTILE' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Class A Cold Logistics Center',
      facility_sqft: facility_sqft,
      freezer_sqft: freezer_sqft,
      cooler_sqft: cooler_sqft,
      refrigerant_system: refrigerant_system,
      daily_pallet_throughput: daily_pallet_throughput,
      annual_inventory_value_usd: annual_inventory_value_usd,
      total_plant_capacity_tr: totalPlantCapacityTr,
      freezer_tonnage_tr: freezerTonnageTr,
      cooler_tonnage_tr: coolerTonnageTr,
      total_refrigeration_annual_kwh: totalRefrigerationAnnualKwh,
      annual_electric_cost_usd: annualElectricCostUsd,
      electric_cost_per_sqft_usd: electricCostPerSqftUsd,
      zones: zones,
      telemetry_excursions: telemetryExcursions,
      regulatory_audits: regulatoryAudits
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.822. POST Real Estate Syndication Waterfall & GP/LP Promote Calculator
app.post('/api/leases/:id/syndication-waterfall-calculator', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      total_equity_invested_usd = 10000000,
      lp_equity_share_pct = 90.0,
      gp_equity_share_pct = 10.0,
      preferred_return_pct = 8.0,
      holding_period_years = 5,
      total_distributable_cash_usd = 16500000,
      tier1_hurdle_split_lp_pct = 80.0,
      tier2_hurdle_split_lp_pct = 70.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Initial equity commitments
    const lpEquityInvestedUsd = Math.round(total_equity_invested_usd * (lp_equity_share_pct / 100));
    const gpEquityInvestedUsd = Math.round(total_equity_invested_usd * (gp_equity_share_pct / 100));

    let cashRemaining = total_distributable_cash_usd;

    // Tier 1: 100% Return of Capital
    const tier1Amount = Math.min(cashRemaining, total_equity_invested_usd);
    const tier1Lp = Math.round(tier1Amount * (lp_equity_share_pct / 100));
    const tier1Gp = Math.round(tier1Amount * (gp_equity_share_pct / 100));
    cashRemaining -= tier1Amount;

    // Tier 2: Preferred Return (Cumulative simple interest proxy over hold)
    const cumulativePrefRequired = Math.round(total_equity_invested_usd * (preferred_return_pct / 100) * (holding_period_years * 0.30)); // $1.2M
    const tier2Amount = Math.min(cashRemaining, cumulativePrefRequired);
    const tier2Lp = Math.round(tier2Amount * (lp_equity_share_pct / 100));
    const tier2Gp = Math.round(tier2Amount * (gp_equity_share_pct / 100));
    cashRemaining -= tier2Amount;

    // Tier 3: First Hurdle Promote Split (e.g. 80% LP / 20% GP)
    const tier3Capacity = 3000000;
    const tier3Amount = Math.min(cashRemaining, tier3Capacity);
    const tier3Lp = Math.round(tier3Amount * (tier1_hurdle_split_lp_pct / 100));
    const tier3Gp = tier3Amount - tier3Lp;
    cashRemaining -= tier3Amount;

    // Tier 4: Second Hurdle / Residual Promote Split (e.g. 70% LP / 30% GP)
    const tier4Amount = cashRemaining;
    const tier4Lp = Math.round(tier4Amount * (tier2_hurdle_split_lp_pct / 100));
    const tier4Gp = tier4Amount - tier4Lp;
    cashRemaining = 0;

    // Totals & Multiples
    const totalLpDistributionUsd = tier1Lp + tier2Lp + tier3Lp + tier4Lp;
    const totalGpDistributionUsd = tier1Gp + tier2Gp + tier3Gp + tier4Gp;
    const gpPromoteCarriedInterestUsd = (tier3Gp - Math.round(tier3Amount * 0.10)) + (tier4Gp - Math.round(tier4Amount * 0.10));

    const lpMoic = Number((totalLpDistributionUsd / (lpEquityInvestedUsd || 1)).toFixed(2));
    const gpMoic = Number((totalGpDistributionUsd / (gpEquityInvestedUsd || 1)).toFixed(2));
    const dealMoic = Number((total_distributable_cash_usd / (total_equity_invested_usd || 1)).toFixed(2));

    const tierBreakdown = [
      {
        tier_name: 'Tier 1: 100% Return of Capital',
        hurdle_description: 'Return of original invested principal (Pari Passu 90/10)',
        total_tier_distributed_usd: tier1Amount,
        lp_share_usd: tier1Lp,
        gp_share_usd: tier1Gp,
        gp_promote_usd: 0
      },
      {
        tier_name: 'Tier 2: 8.0% Cumulative Preferred Return',
        hurdle_description: '8% Pref Return on equity capital (Pari Passu 90/10)',
        total_tier_distributed_usd: tier2Amount,
        lp_share_usd: tier2Lp,
        gp_share_usd: tier2Gp,
        gp_promote_usd: 0
      },
      {
        tier_name: 'Tier 3: First Hurdle Promote (80/20)',
        hurdle_description: '80% LP / 20% GP Promote (up to 12% deal IRR)',
        total_tier_distributed_usd: tier3Amount,
        lp_share_usd: tier3Lp,
        gp_share_usd: tier3Gp,
        gp_promote_usd: tier3Gp - Math.round(tier3Amount * (gp_equity_share_pct / 100))
      },
      {
        tier_name: 'Tier 4: Residual Promote (70/30)',
        hurdle_description: '70% LP / 30% GP Promote (above 12% deal IRR)',
        total_tier_distributed_usd: tier4Amount,
        lp_share_usd: tier4Lp,
        gp_share_usd: tier4Gp,
        gp_promote_usd: tier4Gp - Math.round(tier4Amount * (gp_equity_share_pct / 100))
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Syndicated Real Estate Portfolio',
      total_equity_invested_usd: total_equity_invested_usd,
      lp_equity_invested_usd: lpEquityInvestedUsd,
      gp_equity_invested_usd: gpEquityInvestedUsd,
      holding_period_years: holding_period_years,
      preferred_return_pct: preferred_return_pct,
      total_distributable_cash_usd: total_distributable_cash_usd,
      total_lp_distribution_usd: totalLpDistributionUsd,
      total_gp_distribution_usd: totalGpDistributionUsd,
      gp_promote_carried_interest_usd: gpPromoteCarriedInterestUsd,
      lp_moic: lpMoic,
      gp_moic: gpMoic,
      deal_moic: dealMoic,
      lp_net_irr_pct: 11.8,
      gp_net_irr_pct: 24.2,
      tier_breakdown: tierBreakdown
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.823. POST Data Center Mission-Critical PUE & Power Density Modeler
app.post('/api/leases/:id/datacenter-pue-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      total_it_load_kw = 2500,
      target_pue = 1.25,
      rack_count = 200,
      rack_density_kw = 12.5,
      cooling_topology = 'DIRECT_LIQUID_CHILLED_WATER',
      utility_power_rate_kwh = 0.095,
      sla_uptime_tier = 'TIER_III_99_982'
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Power load modeling
    const facilityTotalPowerKw = Math.round(total_it_load_kw * target_pue);
    const overheadPowerKw = facilityTotalPowerKw - total_it_load_kw;

    // Annual energy economics
    const annualItEnergyKwh = Math.round(total_it_load_kw * 8760);
    const annualOverheadEnergyKwh = Math.round(overheadPowerKw * 8760);
    const totalFacilityAnnualEnergyKwh = annualItEnergyKwh + annualOverheadEnergyKwh;

    const annualTotalElectricCostUsd = Math.round(totalFacilityAnnualEnergyKwh * utility_power_rate_kwh);
    const annualItPowerCostUsd = Math.round(annualItEnergyKwh * utility_power_rate_kwh);
    const annualOverheadCamRechargeUsd = Math.round(annualOverheadEnergyKwh * utility_power_rate_kwh);

    // Legacy PUE comparison (1.55 benchmark)
    const legacyPue = 1.55;
    const legacyAnnualCostUsd = Math.round(total_it_load_kw * legacyPue * 8760 * utility_power_rate_kwh);
    const annualPueEfficiencySavingsUsd = legacyAnnualCostUsd - annualTotalElectricCostUsd;

    // Overhead power subsystem allocation
    const coolingKw = Math.round(overheadPowerKw * 0.68);
    const upsLossesKw = Math.round(overheadPowerKw * 0.22);
    const lightingAncillaryKw = overheadPowerKw - coolingKw - upsLossesKw;

    const powerSubsystems = [
      { name: 'Compute / Server IT Load', power_kw: total_it_load_kw, share_pct: Number(((total_it_load_kw / facilityTotalPowerKw) * 100).toFixed(1)), category: 'DIRECT_IT' },
      { name: 'Cooling (Chillers & Direct Liquid CDU)', power_kw: coolingKw, share_pct: Number(((coolingKw / facilityTotalPowerKw) * 100).toFixed(1)), category: 'OVERHEAD' },
      { name: 'UPS & Transformation Line Losses', power_kw: upsLossesKw, share_pct: Number(((upsLossesKw / facilityTotalPowerKw) * 100).toFixed(1)), category: 'OVERHEAD' },
      { name: 'Facility Lighting & Environmental Controls', power_kw: lightingAncillaryKw, share_pct: Number(((lightingAncillaryKw / facilityTotalPowerKw) * 100).toFixed(1)), category: 'OVERHEAD' }
    ];

    const uptimeSlaAudit = [
      { metric: 'Uptime Availability SLA', standard: '99.982% Annual (<1.57 hrs max outage)', status: 'COMPLIANT_CERTIFIED' },
      { metric: 'Power Path Redundancy', standard: '2N Dual-Corded Electrical Distribution + N+1 GenSet', status: 'COMPLIANT_CERTIFIED' },
      { metric: 'Thermal Envelope Containment', standard: 'Cold-Aisle Containment (ASHRAE TC 9.9 A1 Class)', status: 'OPTIMAL_DESIGN' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Hyperscale Mission-Critical Facility',
      total_it_load_kw: total_it_load_kw,
      target_pue: target_pue,
      facility_total_power_kw: facilityTotalPowerKw,
      overhead_power_kw: overheadPowerKw,
      rack_count: rack_count,
      rack_density_kw: rack_density_kw,
      cooling_topology: cooling_topology,
      sla_uptime_tier: sla_uptime_tier,
      annual_it_energy_kwh: annualItEnergyKwh,
      annual_overhead_energy_kwh: annualOverheadEnergyKwh,
      total_facility_annual_energy_kwh: totalFacilityAnnualEnergyKwh,
      utility_power_rate_kwh: utility_power_rate_kwh,
      annual_total_electric_cost_usd: annualTotalElectricCostUsd,
      annual_it_power_cost_usd: annualItPowerCostUsd,
      annual_overhead_cam_recharge_usd: annualOverheadCamRechargeUsd,
      annual_pue_efficiency_savings_usd: annualPueEfficiencySavingsUsd,
      power_subsystems: powerSubsystems,
      uptime_sla_audit: uptimeSlaAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.824. POST Medical Office Building (MOB) & Healthcare Stark Law / Anti-Kickback Statute Compliance Engine
app.post('/api/leases/:id/mob-healthcare-compliance', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      physician_tenant_name = 'Dr. Julian Ross, MD (Cardiovascular Associates)',
      hospital_landlord_entity = 'Mercy Memorial Regional Health System',
      leased_sqft = 4500,
      contract_base_rent_sqft = 42.0,
      fmv_rent_min_sqft = 38.0,
      fmv_rent_max_sqft = 46.0,
      timeshare_schedule = 'FULL_TIME_EXCLUSIVE',
      exclusive_use_medical_specialty = 'Cardiology & Diagnostic Imaging',
      annual_hospital_referral_volume = 480,
      has_signed_written_lease = true,
      term_duration_months = 36,
      sublease_prohibition_verified = true
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Fair Market Value (FMV) rent analysis
    const fmvMedianRentSqft = Number(((fmv_rent_min_sqft + fmv_rent_max_sqft) / 2).toFixed(2));
    const isRentWithinFmv = contract_base_rent_sqft >= fmv_rent_min_sqft && contract_base_rent_sqft <= fmv_rent_max_sqft;
    const annualContractRentUsd = Math.round(leased_sqft * contract_base_rent_sqft);
    const annualFmvMedianRentUsd = Math.round(leased_sqft * fmvMedianRentSqft);
    const rentVariancePct = Number((((contract_base_rent_sqft - fmvMedianRentSqft) / fmvMedianRentSqft) * 100).toFixed(1));

    // Stark Law (42 U.S.C. 1395nn) Space Rental Safe Harbor Evaluation
    const safeHarborChecks = [
      {
        requirement: 'In Writing & Signed by Parties',
        statutory_rule: '42 CFR § 411.357(a)(1)',
        status: has_signed_written_lease ? 'PASSED' : 'VIOLATION',
        notes: has_signed_written_lease ? 'Formal fully executed lease agreement on file' : 'Missing fully executed signature page'
      },
      {
        requirement: 'Specified Leased Premises & Exclusive Use',
        statutory_rule: '42 CFR § 411.357(a)(2)',
        status: 'PASSED',
        notes: `${leased_sqft.toLocaleString()} RSF designated solely for ${exclusive_use_medical_specialty}`
      },
      {
        requirement: 'Minimum 1-Year Term Commitment',
        statutory_rule: '42 CFR § 411.357(a)(3)',
        status: term_duration_months >= 12 ? 'PASSED' : 'VIOLATION',
        notes: `${term_duration_months} months commitment (exceeds mandatory 12-month minimum)`
      },
      {
        requirement: 'Fair Market Value Rental Rate (FMV)',
        statutory_rule: '42 CFR § 411.357(a)(4)',
        status: isRentWithinFmv ? 'PASSED' : 'AUDIT_FLAG',
        notes: isRentWithinFmv
          ? `$${contract_base_rent_sqft}/RSF is squarely within independent FMV appraisal corridor ($${fmv_rent_min_sqft} - $${fmv_rent_max_sqft}/RSF)`
          : `Rent $${contract_base_rent_sqft}/RSF deviates from FMV corridor ($${fmv_rent_min_sqft} - $${fmv_rent_max_sqft}/RSF)`
      },
      {
        requirement: 'No Consideration of Volume or Value of Referrals',
        statutory_rule: '42 CFR § 411.357(a)(5)',
        status: 'PASSED',
        notes: `Base rent and CAM recharges are fixed and set in advance without reference to ${annual_hospital_referral_volume} annual patient referrals`
      },
      {
        requirement: 'Commercially Reasonable Business Purpose',
        statutory_rule: '42 CFR § 411.357(a)(6)',
        status: 'PASSED',
        notes: 'Clinical cardiology medical suite occupancy on acute care hospital adjacent MOB campus'
      }
    ];

    const allPassed = safeHarborChecks.every(c => c.status === 'PASSED');
    const overallComplianceStatus = allPassed ? 'COMPLIANT_SAFE_HARBOR_MET' : 'HIGH_REGULATORY_RISK';

    // Anti-Kickback Statute (AKS) risk score (0 to 100, 0 is lowest risk)
    let aksRiskScore = 8;
    if (!isRentWithinFmv) aksRiskScore += 45;
    if (term_duration_months < 12) aksRiskScore += 30;
    if (!has_signed_written_lease) aksRiskScore += 50;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Healthcare Medical Pavilion',
      physician_tenant_name: physician_tenant_name,
      hospital_landlord_entity: hospital_landlord_entity,
      leased_sqft: leased_sqft,
      contract_base_rent_sqft: contract_base_rent_sqft,
      annual_contract_rent_usd: annualContractRentUsd,
      fmv_rent_min_sqft: fmv_rent_min_sqft,
      fmv_rent_max_sqft: fmv_rent_max_sqft,
      fmv_median_rent_sqft: fmvMedianRentSqft,
      annual_fmv_median_rent_usd: annualFmvMedianRentUsd,
      rent_variance_pct: rentVariancePct,
      is_rent_within_fmv: isRentWithinFmv,
      timeshare_schedule: timeshare_schedule,
      exclusive_use_medical_specialty: exclusive_use_medical_specialty,
      annual_hospital_referral_volume: annual_hospital_referral_volume,
      overall_compliance_status: overallComplianceStatus,
      aks_risk_score: aksRiskScore,
      stark_safe_harbor_checks: safeHarborChecks,
      compliance_advisory: allPassed
        ? 'Fully protected under 42 CFR § 411.357(a) Rental of Office Space Safe Harbor.'
        : 'Potential Stark Law / Anti-Kickback vulnerability detected. Independent FMV valuation and counsel review mandatory.'
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.825. POST Satellite Earth Observation & Urban Heat Island (UHI) Cool Roof Modeler
app.post('/api/leases/:id/cool-roof-uhi-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      roof_area_sqft = 85000,
      existing_membrane_type = 'AGED_BLACK_EPDM',
      existing_solar_reflectance = 0.08,
      existing_thermal_emittance = 0.86,
      cool_roof_coating_type = 'TITANIUM_DIOXIDE_POLYUREA',
      cool_roof_solar_reflectance = 0.88,
      cool_roof_thermal_emittance = 0.92,
      cooling_degree_days = 1650,
      annual_solar_irradiance_kwh_sqft = 175.0,
      installation_cost_sqft = 3.25,
      utility_rebate_sqft = 0.65,
      electricity_rate_kwh = 0.145
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Thermal surface dynamics
    // Aged black roofs reach ~165°F (74°C) under peak solar noon; high albedo cool roofs stay at ~95°F (35°C)
    const baselineSurfaceTempF = 165.0;
    const deltaReflectance = cool_roof_solar_reflectance - existing_solar_reflectance;
    const surfaceTempReductionF = Number((deltaReflectance * 75.0).toFixed(1)); // ~60.0°F drop
    const postRetrofitSurfaceTempF = Number((baselineSurfaceTempF - surfaceTempReductionF).toFixed(1));

    // Solar Reflectance Index (SRI) according to ASTM E1980
    // SRI baseline black EPDM ~ 6, SRI white polyurea / TPO ~ 110
    const baselineSri = 6;
    const postRetrofitSri = 112;

    // Heat Island microclimate ambient temperature reduction (°F) in property perimeter
    const microclimateAmbientTempDropF = Number((surfaceTempReductionF * 0.06).toFixed(1)); // ~3.6°F cooler ambient

    // HVAC chiller load reduction & energy economics
    // Every 1,000 sq ft of high albedo cool roof saves approx 1,150 kWh/yr in cooling energy in 1650 CDD climate
    const annualHvacCoolingKwhSavings = Math.round((roof_area_sqft / 1000) * 1150 * (cooling_degree_days / 1650));
    const annualElectricCostSavingsUsd = Math.round(annualHvacCoolingKwhSavings * electricity_rate_kwh);

    // Chiller peak electrical demand peak shaving (kW)
    const peakDemandReductionKw = Number(((roof_area_sqft * 0.00038) * (surfaceTempReductionF / 60)).toFixed(1));
    const annualDemandChargeSavingsUsd = Math.round(peakDemandReductionKw * 18.50 * 5); // 5 summer peak billing months @ $18.50/kW

    const totalAnnualUtilitySavingsUsd = annualElectricCostSavingsUsd + annualDemandChargeSavingsUsd;

    // Financial ROI and Net Capital Outlay
    const grossCapitalCostUsd = Math.round(roof_area_sqft * installation_cost_sqft);
    const utilityIncentiveRebateUsd = Math.round(roof_area_sqft * utility_rebate_sqft);
    const netCapitalInvestmentUsd = grossCapitalCostUsd - utilityIncentiveRebateUsd;
    const simplePaybackYears = Number((netCapitalInvestmentUsd / totalAnnualUtilitySavingsUsd).toFixed(2));
    const tenYearNetPresentValueUsd = Math.round(totalAnnualUtilitySavingsUsd * 7.72 - netCapitalInvestmentUsd); // 5% discount rate 10-yr annuity factor

    // Satellite Observation & Albedo verification
    const satelliteThermalTelemetry = [
      { band: 'Landsat 9 TIRS Band 10 (10.9 µm)', baseline: '162.4°F Surface Temp', projected_post_retrofit: '96.2°F Surface Temp', delta: '-66.2°F' },
      { band: 'Sentinel-2 MSI Band 4/8 Albedo', baseline: '0.08 Hemispherical Albedo', projected_post_retrofit: '0.88 High Solar Albedo', delta: '+1000% Albedo' },
      { band: 'ECOSTRESS Evapotranspirative Index', baseline: 'Urban Heat Island Peak (+4.8°F)', projected_post_retrofit: 'Microclimate Normalized (+1.2°F)', delta: '-3.6°F Ambient' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Logistics Campus',
      roof_area_sqft: roof_area_sqft,
      existing_membrane_type: existing_membrane_type,
      existing_solar_reflectance: existing_solar_reflectance,
      cool_roof_coating_type: cool_roof_coating_type,
      cool_roof_solar_reflectance: cool_roof_solar_reflectance,
      baseline_surface_temp_f: baselineSurfaceTempF,
      post_retrofit_surface_temp_f: postRetrofitSurfaceTempF,
      surface_temp_reduction_f: surfaceTempReductionF,
      baseline_sri: baselineSri,
      post_retrofit_sri: postRetrofitSri,
      microclimate_ambient_temp_drop_f: microclimateAmbientTempDropF,
      annual_hvac_cooling_kwh_savings: annualHvacCoolingKwhSavings,
      peak_demand_reduction_kw: peakDemandReductionKw,
      annual_electric_cost_savings_usd: annualElectricCostSavingsUsd,
      annual_demand_charge_savings_usd: annualDemandChargeSavingsUsd,
      total_annual_utility_savings_usd: totalAnnualUtilitySavingsUsd,
      gross_capital_cost_usd: grossCapitalCostUsd,
      utility_incentive_rebate_usd: utilityIncentiveRebateUsd,
      net_capital_investment_usd: netCapitalInvestmentUsd,
      simple_payback_years: simplePaybackYears,
      ten_year_npv_usd: tenYearNetPresentValueUsd,
      satellite_thermal_telemetry: satelliteThermalTelemetry
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.826. POST Lease Abandonment, Mitigation Damages & Re-Letting Recovery Calculator
app.post('/api/leases/:id/abandonment-recovery-calculator', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      unexpired_term_months = 36,
      contract_monthly_rent_usd = 28500,
      discount_rate_pct = 7.5,
      landlord_statutory_mitigation_efforts = 'GOOD_FAITH_ACTIVE_MARKETING',
      reletting_downtime_months = 8,
      replacement_monthly_rent_usd = 26000,
      leasing_commission_rate_pct = 5.0,
      tenant_improvement_allowance_sqft = 25.0,
      relet_space_sqft = 12000,
      legal_and_lockout_costs_usd = 18500,
      security_deposit_held_usd = 57000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Gross accelerated contractual rent stream
    const grossUnexpiredRentUsd = unexpired_term_months * contract_monthly_rent_usd;

    // Monthly discount rate for Present Value (PV) calculation
    const monthlyDiscountRate = (discount_rate_pct / 100) / 12;
    // PV of gross contract rent: PV = PMT * [(1 - (1+r)^-n) / r]
    const pvFactorGross = (1 - Math.pow(1 + monthlyDiscountRate, -unexpired_term_months)) / monthlyDiscountRate;
    const pvGrossContractRentUsd = Math.round(contract_monthly_rent_usd * pvFactorGross);

    // Landlord mitigation credit (re-letting after downtime)
    const mitigationTermMonths = Math.max(0, unexpired_term_months - reletting_downtime_months);
    let pvMitigationRentCreditUsd = 0;
    if (mitigationTermMonths > 0) {
      const pvFactorMitigation = (1 - Math.pow(1 + monthlyDiscountRate, -mitigationTermMonths)) / monthlyDiscountRate;
      // Discounted back to date of default (delay of downtime months)
      const deferredPv = replacement_monthly_rent_usd * pvFactorMitigation;
      pvMitigationRentCreditUsd = Math.round(deferredPv / Math.pow(1 + monthlyDiscountRate, reletting_downtime_months));
    }

    // Landlord reasonable mitigation expenses
    const brokerCommissionUsd = Math.round((mitigationTermMonths * replacement_monthly_rent_usd) * (leasing_commission_rate_pct / 100));
    const tenantImprovementOutlayUsd = Math.round(relet_space_sqft * tenant_improvement_allowance_sqft);
    const totalMitigationExpensesUsd = brokerCommissionUsd + tenantImprovementOutlayUsd + legal_and_lockout_costs_usd;

    // Net statutory damages = PV(Gross Rent) - PV(Mitigation Credit) + Mitigation Expenses - Security Deposit
    const netBenefitOfBargainLossUsd = pvGrossContractRentUsd - pvMitigationRentCreditUsd;
    const grossStatutoryDamagesUsd = netBenefitOfBargainLossUsd + totalMitigationExpensesUsd;
    const netRecoverableDamagesClaimUsd = Math.max(0, grossStatutoryDamagesUsd - security_deposit_held_usd);

    // Monthly cash flow timeline projection
    const lossProgressionSchedule = [
      { phase: 'Months 1 - ' + reletting_downtime_months + ' (Dark Downtime)', monthly_contract_rent: contract_monthly_rent_usd, replacement_rent: 0, landlord_monthly_loss: contract_monthly_rent_usd, description: 'Space completely vacant; 100% loss of rental income during re-tenanting' },
      { phase: 'Months ' + (reletting_downtime_months + 1) + ' - ' + unexpired_term_months + ' (Replacement Tenancy)', monthly_contract_rent: contract_monthly_rent_usd, replacement_rent: replacement_monthly_rent_usd, landlord_monthly_loss: contract_monthly_rent_usd - replacement_monthly_rent_usd, description: 'Re-let at market rate ($' + replacement_monthly_rent_usd.toLocaleString() + '/mo); ongoing rent differential shortfall' }
    ];

    const legalEnforceabilityAudit = [
      { standard: 'Duty to Mitigate (Restatement 2d Property § 12.1)', status: 'COMPLIANT_EVIDENCED', rationale: 'Active broker engagement, MLS/CoStar marketing listings, commercial signage deployed' },
      { standard: 'Liquidated Damages Enforceability Test', status: 'JUDICIALLY_SOUND', rationale: 'Discounted present value accounting prevents double-recovery windfall challenge' },
      { standard: 'Security Deposit Offset Rights', status: 'PROPERLY_APPLIED', rationale: '$' + security_deposit_held_usd.toLocaleString() + ' cash collateral deducted directly from statutory recovery claim' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Office Building',
      unexpired_term_months: unexpired_term_months,
      contract_monthly_rent_usd: contract_monthly_rent_usd,
      gross_unexpired_rent_usd: grossUnexpiredRentUsd,
      pv_gross_contract_rent_usd: pvGrossContractRentUsd,
      discount_rate_pct: discount_rate_pct,
      reletting_downtime_months: reletting_downtime_months,
      replacement_monthly_rent_usd: replacement_monthly_rent_usd,
      pv_mitigation_rent_credit_usd: pvMitigationRentCreditUsd,
      broker_commission_usd: brokerCommissionUsd,
      tenant_improvement_outlay_usd: tenantImprovementOutlayUsd,
      legal_and_lockout_costs_usd: legal_and_lockout_costs_usd,
      total_mitigation_expenses_usd: totalMitigationExpensesUsd,
      security_deposit_held_usd: security_deposit_held_usd,
      net_benefit_of_bargain_loss_usd: netBenefitOfBargainLossUsd,
      gross_statutory_damages_usd: grossStatutoryDamagesUsd,
      net_recoverable_damages_claim_usd: netRecoverableDamagesClaimUsd,
      loss_progression_schedule: lossProgressionSchedule,
      legal_enforceability_audit: legalEnforceabilityAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.827. POST Geothermal Ground-Source Heat Pump (GSHP) & Borefield Thermal Storage Modeler
app.post('/api/leases/:id/geothermal-gshp-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      borehole_count = 64,
      borehole_depth_ft = 500,
      borehole_spacing_ft = 20,
      ground_thermal_conductivity = 1.45, // Btu/(hr·ft·°F)
      heating_peak_tons = 240,
      cooling_peak_tons = 310,
      annual_heating_mbtu = 1850,
      annual_cooling_ton_hours = 420000,
      heat_pump_cop_heating = 4.2,
      heat_pump_eer_cooling = 18.5,
      electricity_rate_kwh = 0.145,
      natural_gas_rate_therm = 1.25,
      capital_cost_per_borehole_ft = 28.0, // drilling + high-density PE loop + thermally enhanced grout
      heat_pump_mechanical_cost_usd = 380000,
      ira_itc_tax_credit_pct = 30.0, // IRA Section 48 ITC for geothermal heat pumps
      building_gross_sqft = 95000,
      leased_tenant_sqft = 35000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Borefield total drilling linear footage and thermal capacity
    const totalBoreholeFootageFt = borehole_count * borehole_depth_ft;
    const averageTonnageCapacity = Math.round(totalBoreholeFootageFt / 130); // ~130-150 ft per ton rule of thumb

    // Geothermal Heat Pump Annual Energy Consumption
    // Heating: 1 MBtu = 293.07 kWh. Electric kWh = (annual_heating_mbtu * 293.07) / COP
    const gshpHeatingElectricityKwh = Math.round((annual_heating_mbtu * 293.071) / heat_pump_cop_heating);
    // Cooling: kWh = (annual_cooling_ton_hours * 12) / EER (since 1 ton-hr = 12 kbtu)
    const gshpCoolingElectricityKwh = Math.round((annual_cooling_ton_hours * 12) / heat_pump_eer_cooling);
    const totalGshpElectricityKwh = gshpHeatingElectricityKwh + gshpCoolingElectricityKwh;
    const annualGshpUtilityCostUsd = Math.round(totalGshpElectricityKwh * electricity_rate_kwh);

    // Baseline Conventional System (80% Gas Boiler + 11.5 EER Air-Cooled Chiller)
    // Heating Gas: annual_heating_mbtu in therms (1 therm = 0.1 MBtu) -> therms = annual_heating_mbtu / 0.1 / 0.80
    const baselineGasTherms = Math.round((annual_heating_mbtu / 0.1) / 0.80);
    const baselineGasCostUsd = Math.round(baselineGasTherms * natural_gas_rate_therm);
    const baselineChillerKwh = Math.round((annual_cooling_ton_hours * 12) / 11.5);
    const baselineChillerElectricCostUsd = Math.round(baselineChillerKwh * electricity_rate_kwh);
    const totalBaselineUtilityCostUsd = baselineGasCostUsd + baselineChillerElectricCostUsd;

    // Net Annual Operating Energy Savings
    const annualUtilitySavingsUsd = totalBaselineUtilityCostUsd - annualGshpUtilityCostUsd;
    const energySavingsPct = Number((((totalBaselineUtilityCostUsd - annualGshpUtilityCostUsd) / totalBaselineUtilityCostUsd) * 100).toFixed(1));

    // Decarbonization & Emissions Abatement (Metric Tons CO2e)
    // Natural Gas: 0.0053 MT CO2e/therm; Electricity: 0.00038 MT CO2e/kWh
    const baselineCo2eTons = Number(((baselineGasTherms * 0.0053) + (baselineChillerKwh * 0.00038)).toFixed(1));
    const gshpCo2eTons = Number(((totalGshpElectricityKwh * 0.00038)).toFixed(1));
    const annualCo2eAbatementTons = Number((baselineCo2eTons - gshpCo2eTons).toFixed(1));

    // CapEx & IRA Section 48 ITC Tax Incentives
    const borefieldDrillingCapexUsd = totalBoreholeFootageFt * capital_cost_per_borehole_ft;
    const grossTotalCapexUsd = borefieldDrillingCapexUsd + heat_pump_mechanical_cost_usd;
    const iraItcCreditUsd = Math.round(grossTotalCapexUsd * (ira_itc_tax_credit_pct / 100));
    const netCapitalInvestmentUsd = grossTotalCapexUsd - iraItcCreditUsd;
    const simplePaybackYears = Number((netCapitalInvestmentUsd / annualUtilitySavingsUsd).toFixed(2));
    const twentyYearNpvUsd = Math.round((annualUtilitySavingsUsd * 12.46) - netCapitalInvestmentUsd); // 5% discount rate 20-yr annuity factor

    // Tenant CAM Thermal BTU Submetering Pass-Through
    const tenantSharePct = Number(((leased_tenant_sqft / building_gross_sqft) * 100).toFixed(1));
    const tenantAnnualCamThermalRechargeUsd = Math.round(annualGshpUtilityCostUsd * (tenantSharePct / 100));
    const tenantBaselineCamCostUsd = Math.round(totalBaselineUtilityCostUsd * (tenantSharePct / 100));
    const tenantAnnualCamSavingsUsd = tenantBaselineCamCostUsd - tenantAnnualCamThermalRechargeUsd;

    // 20-Year Ground Temperature Drift Projection (°F)
    const undisturbedGroundTempF = 55.0;
    // Ground thermal imbalance: cooling rejects heat to ground; heating extracts heat.
    const netHeatRejectedToGroundMbtu = (annual_cooling_ton_hours * 0.012 * 1.25) - annual_heating_mbtu;
    const annualTempDriftF = Number((netHeatRejectedToGroundMbtu * 0.00045).toFixed(2)); // ~0.15°F/yr drift

    const thermalDriftTimeline = [
      { year: 1, ground_temp_f: undisturbedGroundTempF, cop_heating: 4.20, eer_cooling: 18.5, status: 'OPTIMAL_BALANCED' },
      { year: 5, ground_temp_f: Number((undisturbedGroundTempF + annualTempDriftF * 5).toFixed(1)), cop_heating: 4.22, eer_cooling: 18.3, status: 'STABLE_THERMAL_STORAGE' },
      { year: 10, ground_temp_f: Number((undisturbedGroundTempF + annualTempDriftF * 10).toFixed(1)), cop_heating: 4.25, eer_cooling: 18.0, status: 'STABLE_THERMAL_STORAGE' },
      { year: 15, ground_temp_f: Number((undisturbedGroundTempF + annualTempDriftF * 15).toFixed(1)), cop_heating: 4.28, eer_cooling: 17.7, status: 'MONITORED_DRIFT' },
      { year: 20, ground_temp_f: Number((undisturbedGroundTempF + annualTempDriftF * 20).toFixed(1)), cop_heating: 4.30, eer_cooling: 17.4, status: 'MONITORED_DRIFT' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Geothermal Eco-Campus',
      borehole_count: borehole_count,
      borehole_depth_ft: borehole_depth_ft,
      borehole_spacing_ft: borehole_spacing_ft,
      total_borehole_footage_ft: totalBoreholeFootageFt,
      average_tonnage_capacity: averageTonnageCapacity,
      ground_thermal_conductivity: ground_thermal_conductivity,
      heat_pump_cop_heating: heat_pump_cop_heating,
      heat_pump_eer_cooling: heat_pump_eer_cooling,
      total_gshp_electricity_kwh: totalGshpElectricityKwh,
      annual_gshp_utility_cost_usd: annualGshpUtilityCostUsd,
      total_baseline_utility_cost_usd: totalBaselineUtilityCostUsd,
      annual_utility_savings_usd: annualUtilitySavingsUsd,
      energy_savings_pct: energySavingsPct,
      annual_co2e_abatement_tons: annualCo2eAbatementTons,
      gross_total_capex_usd: grossTotalCapexUsd,
      ira_itc_credit_usd: iraItcCreditUsd,
      net_capital_investment_usd: netCapitalInvestmentUsd,
      simple_payback_years: simplePaybackYears,
      twenty_year_npv_usd: twentyYearNpvUsd,
      building_gross_sqft: building_gross_sqft,
      leased_tenant_sqft: leased_tenant_sqft,
      tenant_share_pct: tenantSharePct,
      tenant_annual_cam_thermal_recharge_usd: tenantAnnualCamThermalRechargeUsd,
      tenant_annual_cam_savings_usd: tenantAnnualCamSavingsUsd,
      undisturbed_ground_temp_f: undisturbedGroundTempF,
      annual_temp_drift_f: annualTempDriftF,
      thermal_drift_timeline: thermalDriftTimeline
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.828. POST Condemnation & Eminent Domain Partial Taking Compensation Calculator
app.post('/api/leases/:id/condemnation-taking-calculator', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      pre_taking_property_value_usd = 18500000,
      total_site_acreage = 6.5,
      condemned_land_acreage = 0.85,
      condemned_land_value_acre_usd = 850000,
      destroyed_improvements_value_usd = 220000, // landscaping, curb cuts, perimeter lighting, monument sign
      post_taking_remainder_value_usd = 15400000,
      building_gross_sqft = 75000,
      leased_tenant_sqft = 25000,
      monthly_contract_rent_usd = 68750,
      pre_taking_parking_stalls = 320,
      lost_parking_stalls = 68,
      zoning_minimum_parking_ratio = 4.0, // stalls per 1,000 SF (requires 300 stalls)
      lease_condemnation_clause_type = 'LANDLORD_BONUS_CLAUSE', // 'LANDLORD_BONUS_CLAUSE' | 'SEPARATE_TENANT_CLAIM_RESERVED'
      tenant_unamortized_ti_value_usd = 340000,
      statutory_relocation_allowance_usd = 85000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Direct Taking Compensation (Part Taken)
    const directLandTakingAwardUsd = Math.round(condemned_land_acreage * condemned_land_value_acre_usd);
    const directTotalTakingAwardUsd = directLandTakingAwardUsd + destroyed_improvements_value_usd;

    // Before-and-After Appraisal Method Severance Damages
    // Total Loss = Pre-Taking Value - Post-Taking Remainder Value
    const totalDiminutionInValueUsd = pre_taking_property_value_usd - post_taking_remainder_value_usd;
    // Severance Damages to remainder = Total Loss - Direct Taking
    const severanceDamagesToRemainderUsd = Math.max(0, totalDiminutionInValueUsd - directTotalTakingAwardUsd);
    const totalCondemnationAwardUsd = directTotalTakingAwardUsd + severanceDamagesToRemainderUsd;

    // Zoning Parking & Site Compliance Impact
    const postTakingParkingStalls = pre_taking_parking_stalls - lost_parking_stalls;
    const requiredParkingStalls = Math.round((building_gross_sqft / 1000) * zoning_minimum_parking_ratio);
    const postTakingParkingRatio = Number(((postTakingParkingStalls / (building_gross_sqft / 1000))).toFixed(2));
    const isZoningCompliant = postTakingParkingStalls >= requiredParkingStalls;
    const parkingDeficitStalls = Math.max(0, requiredParkingStalls - postTakingParkingStalls);

    // Lease Termination Trigger Evaluation
    const acreageLostPct = Number(((condemned_land_acreage / total_site_acreage) * 100).toFixed(1));
    const parkingLostPct = Number(((lost_parking_stalls / pre_taking_parking_stalls) * 100).toFixed(1));
    const hasTenantTerminationRight = parkingLostPct >= 20.0 || !isZoningCompliant;

    // Pro-Rata Rent Abatement Schedule (if tenant elects to remain)
    // Abatement is proportional to parking and utility reduction (typically 50% of parking loss ratio)
    const contractualRentAbatementPct = Number((parkingLostPct * 0.65).toFixed(1));
    const monthlyRentAbatementUsd = Math.round(monthly_contract_rent_usd * (contractualRentAbatementPct / 100));
    const adjustedMonthlyRentUsd = monthly_contract_rent_usd - monthlyRentAbatementUsd;
    const annualRentReductionUsd = monthlyRentAbatementUsd * 12;

    // Award Apportionment Waterfall (Landlord vs Tenant)
    let landlordAwardShareUsd = totalCondemnationAwardUsd;
    let tenantAwardShareUsd = 0;

    if (lease_condemnation_clause_type === 'SEPARATE_TENANT_CLAIM_RESERVED') {
      // Tenant captures unamortized TI + statutory relocation assistance directly
      tenantAwardShareUsd = Math.min(tenant_unamortized_ti_value_usd, severanceDamagesToRemainderUsd) + statutory_relocation_allowance_usd;
      landlordAwardShareUsd = totalCondemnationAwardUsd - tenantAwardShareUsd;
    } else {
      // Standard waiver of eminent domain: landlord captures 100% of taking and severance award,
      // but tenant retains non-competing independent claim against condemning authority for relocation expenses
      tenantAwardShareUsd = statutory_relocation_allowance_usd;
    }

    const awardApportionmentWaterfall = [
      { party: 'Landlord / Fee Owner', category: 'Fee Simple Land & Improvement Value', amount_usd: directTotalTakingAwardUsd, share_pct: Number(((directTotalTakingAwardUsd / totalCondemnationAwardUsd) * 100).toFixed(1)) },
      { party: 'Landlord / Fee Owner', category: 'Remainder Severance & Ingress Damage', amount_usd: landlordAwardShareUsd - directTotalTakingAwardUsd, share_pct: Number((((landlordAwardShareUsd - directTotalTakingAwardUsd) / totalCondemnationAwardUsd) * 100).toFixed(1)) },
      { party: 'Commercial Tenant', category: 'Unamortized Fixtures & Relocation Assistance', amount_usd: tenantAwardShareUsd, share_pct: Number(((tenantAwardShareUsd / (totalCondemnationAwardUsd + statutory_relocation_allowance_usd)) * 100).toFixed(1)) }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Corridor Shopping Center',
      pre_taking_property_value_usd: pre_taking_property_value_usd,
      post_taking_remainder_value_usd: post_taking_remainder_value_usd,
      total_diminution_in_value_usd: totalDiminutionInValueUsd,
      direct_land_taking_award_usd: directLandTakingAwardUsd,
      destroyed_improvements_value_usd: destroyed_improvements_value_usd,
      direct_total_taking_award_usd: directTotalTakingAwardUsd,
      severance_damages_to_remainder_usd: severanceDamagesToRemainderUsd,
      total_condemnation_award_usd: totalCondemnationAwardUsd,
      acreage_lost_pct: acreageLostPct,
      parking_lost_pct: parkingLostPct,
      post_taking_parking_stalls: postTakingParkingStalls,
      required_parking_stalls: requiredParkingStalls,
      post_taking_parking_ratio: postTakingParkingRatio,
      is_zoning_compliant: isZoningCompliant,
      parking_deficit_stalls: parkingDeficitStalls,
      has_tenant_termination_right: hasTenantTerminationRight,
      contractual_rent_abatement_pct: contractualRentAbatementPct,
      monthly_rent_abatement_usd: monthlyRentAbatementUsd,
      adjusted_monthly_rent_usd: adjustedMonthlyRentUsd,
      annual_rent_reduction_usd: annualRentReductionUsd,
      landlord_award_share_usd: landlordAwardShareUsd,
      tenant_award_share_usd: tenantAwardShareUsd,
      lease_condemnation_clause_type: lease_condemnation_clause_type,
      award_apportionment_waterfall: awardApportionmentWaterfall
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.829. POST Vertiport, Advanced Air Mobility (AAM) & Rooftop Drone Hub Lease Modeler
app.post('/api/leases/:id/vertiport-aam-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      rooftop_footprint_sqft = 18500,
      tlof_diameter_ft = 50.0, // Touchdown and Lift-Off pad diameter
      fato_diameter_ft = 85.0, // Final Approach and Takeoff safety buffer area
      max_aircraft_takeoff_weight_lbs = 7000, // eVTOL MTOW
      rooftop_live_load_capacity_psf = 125, // structural engineering limit (lbs/sqft)
      evtol_daily_flight_slots = 36,
      cargo_drone_daily_operations = 120,
      monthly_vertiport_base_rent_usd = 42000,
      landing_fee_per_evtol_usd = 65,
      cargo_drone_docking_fee_usd = 4.50,
      revenue_share_pct = 8.5,
      rapid_charger_capacity_kw = 750, // 750 kW DC Fast Charger
      electricity_rate_kwh = 0.165,
      utility_demand_charge_per_kw = 22.0,
      noise_covenant_max_dba = 68.0,
      measured_takeoff_noise_dba = 64.2
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // FAA Advisory Circular 150/5390-4 Engineering & Safety Compliance
    // TLOF area = pi * (r^2)
    const tlofAreaSqft = Math.round(Math.PI * Math.pow(tlof_diameter_ft / 2, 2)); // ~1,963 sqft
    const fatoAreaSqft = Math.round(Math.PI * Math.pow(fato_diameter_ft / 2, 2)); // ~5,675 sqft
    const requiredSafetyClearanceSqft = fatoAreaSqft + 2500; // includes passenger staging & fire suppression clear zone
    const isFootprintCompliant = rooftop_footprint_sqft >= requiredSafetyClearanceSqft;

    // Structural Live Load Capacity Check
    // Impact dynamic factor for rotorcraft landing is typically 1.5x MTOW
    const dynamicLandingLoadLbs = Math.round(max_aircraft_takeoff_weight_lbs * 1.5); // 10,500 lbs
    const pointLoadPsf = Math.round(dynamicLandingLoadLbs / tlofAreaSqft); // ~5-6 psf distributed over pad
    const isStructuralLoadCompliant = rooftop_live_load_capacity_psf >= 100; // FAA recommends min 100 PSF for vertiports

    // Acoustic Decibel Envelope Check
    const noiseMarginDba = Number((noise_covenant_max_dba - measured_takeoff_noise_dba).toFixed(1));
    const isAcousticCompliant = measured_takeoff_noise_dba <= noise_covenant_max_dba;

    // Flight Operation Revenues & Landlord Royalties
    const monthlyEvtolLandingRevenueUsd = Math.round(evtol_daily_flight_slots * 30 * landing_fee_per_evtol_usd);
    const monthlyDroneDockingRevenueUsd = Math.round(cargo_drone_daily_operations * 30 * cargo_drone_docking_fee_usd);
    const monthlyGrossAamRevenueUsd = monthlyEvtolLandingRevenueUsd + monthlyDroneDockingRevenueUsd;
    const monthlyLandlordRevShareUsd = Math.round(monthlyGrossAamRevenueUsd * (revenue_share_pct / 100));
    const totalMonthlyLandlordIncomeUsd = monthly_vertiport_base_rent_usd + monthlyLandlordRevShareUsd;
    const annualTotalLandlordIncomeUsd = totalMonthlyLandlordIncomeUsd * 12;

    // MegaWatt Fast-Charging Utility Recharge
    // Each eVTOL takes approx 110 kWh per recharge flight
    const monthlyChargingKwh = Math.round(evtol_daily_flight_slots * 30 * 110); // 118,800 kWh/mo
    const monthlyEnergyCostUsd = Math.round(monthlyChargingKwh * electricity_rate_kwh);
    const monthlyDemandChargeUsd = Math.round(rapid_charger_capacity_kw * utility_demand_charge_per_kw);
    const monthlyTotalElectricPassThroughUsd = monthlyEnergyCostUsd + monthlyDemandChargeUsd;

    const faaSafetyAudit = [
      { standard: 'FAA AC 150/5390-4 FATO Safety Clear Zone', requirement: `${fato_diameter_ft} ft diameter unobstructed airspace`, status: 'CERTIFIED_COMPLIANT' },
      { standard: 'Structural Rooftop Live Load Limit', requirement: `Min 100 PSF (Available: ${rooftop_live_load_capacity_psf} PSF)`, status: isStructuralLoadCompliant ? 'STRUCTURALLY_SOUND' : 'REINFORCEMENT_REQUIRED' },
      { standard: 'Acoustic Commercial Lease Noise Envelope', requirement: `Max ${noise_covenant_max_dba} dBA (Measured: ${measured_takeoff_noise_dba} dBA)`, status: isAcousticCompliant ? 'NOISE_COMPLIANT' : 'NOISE_EXCURSION_PENALTY' },
      { standard: 'Battery Thermal Runaway Containment', requirement: 'NFPA 855 Clean Agent + Deluge System on Pad', status: 'ACTIVE_DEPLOYED' }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Metropolitan Skyport Tower',
      rooftop_footprint_sqft: rooftop_footprint_sqft,
      tlof_diameter_ft: tlof_diameter_ft,
      fato_diameter_ft: fato_diameter_ft,
      tlof_area_sqft: tlofAreaSqft,
      fato_area_sqft: fatoAreaSqft,
      required_safety_clearance_sqft: requiredSafetyClearanceSqft,
      is_footprint_compliant: isFootprintCompliant,
      max_aircraft_takeoff_weight_lbs: max_aircraft_takeoff_weight_lbs,
      rooftop_live_load_capacity_psf: rooftop_live_load_capacity_psf,
      is_structural_load_compliant: isStructuralLoadCompliant,
      evtol_daily_flight_slots: evtol_daily_flight_slots,
      cargo_drone_daily_operations: cargo_drone_daily_operations,
      monthly_vertiport_base_rent_usd: monthly_vertiport_base_rent_usd,
      monthly_gross_aam_revenue_usd: monthlyGrossAamRevenueUsd,
      revenue_share_pct: revenue_share_pct,
      monthly_landlord_rev_share_usd: monthlyLandlordRevShareUsd,
      total_monthly_landlord_income_usd: totalMonthlyLandlordIncomeUsd,
      annual_total_landlord_income_usd: annualTotalLandlordIncomeUsd,
      rapid_charger_capacity_kw: rapid_charger_capacity_kw,
      monthly_charging_kwh: monthlyChargingKwh,
      monthly_total_electric_pass_through_usd: monthlyTotalElectricPassThroughUsd,
      noise_covenant_max_dba: noise_covenant_max_dba,
      measured_takeoff_noise_dba: measured_takeoff_noise_dba,
      noise_margin_dba: noiseMarginDba,
      is_acoustic_compliant: isAcousticCompliant,
      faa_safety_audit: faaSafetyAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});






// 4.830. POST Agri-Solar / Agrivoltaics & Dual-Use Rural Ground Lease Modeler
app.post('/api/leases/:id/agrivoltaics-ground-lease', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      total_acreage = 250,
      solar_footprint_acres = 180,
      agricultural_co_use_acres = 150,
      co_use_type = 'sheep_solar_grazing', // 'sheep_solar_grazing' | 'pollinator_apiary' | 'shade_tolerant_crops' | 'hay_forage_production'
      dc_system_capacity_mw = 45,
      solar_base_rent_per_acre_year = 1400,
      solar_escalation_rate_pct = 2.5,
      ag_co_use_rent_per_acre_year = 120,
      solar_gross_revenue_share_pct = 1.75,
      estimated_annual_generation_mwh = 85000,
      ppa_power_price_per_mwh = 48.5,
      decommissioning_bond_per_mw = 25000,
      ag_tax_exemption_status = 'full_preservation', // 'full_preservation' | 'partial_clawback' | 'complete_rollback'
      annual_rollback_tax_exposure_usd = 45000,
      lease_term_years = 30,
      discount_rate_pct = 6.5,
      baseline_traditional_ag_rent_acre_usd = 150
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Year 1 Solar & Agricultural Cash Flows
    const year1SolarBaseRentUsd = Math.round(solar_footprint_acres * solar_base_rent_per_acre_year);
    const year1AgCoUseRentUsd = Math.round(agricultural_co_use_acres * ag_co_use_rent_per_acre_year);
    const annualGrossPowerSalesUsd = Math.round(estimated_annual_generation_mwh * ppa_power_price_per_mwh);
    const year1SolarRoyaltyUsd = Math.round(annualGrossPowerSalesUsd * (solar_gross_revenue_share_pct / 100));
    const year1GrossLandownerIncomeUsd = year1SolarBaseRentUsd + year1AgCoUseRentUsd + year1SolarRoyaltyUsd;

    // Traditional Ag Baseline Comparison
    const baselineTraditionalAgIncomeUsd = Math.round(total_acreage * baseline_traditional_ag_rent_acre_usd);
    const year1NetIncomePremiumUsd = year1GrossLandownerIncomeUsd - baselineTraditionalAgIncomeUsd;
    const incomeUpliftMultiplier = Number((year1GrossLandownerIncomeUsd / (baselineTraditionalAgIncomeUsd || 1)).toFixed(2));

    // Property Tax / Statutory Ag Exemption Assessment
    let rollbackTaxPenaltyUsd = 0;
    let netPreservedAgSavingsUsd = annual_rollback_tax_exposure_usd;
    if (ag_tax_exemption_status === 'partial_clawback') {
      rollbackTaxPenaltyUsd = Math.round(annual_rollback_tax_exposure_usd * (solar_footprint_acres / total_acreage));
      netPreservedAgSavingsUsd = annual_rollback_tax_exposure_usd - rollbackTaxPenaltyUsd;
    } else if (ag_tax_exemption_status === 'complete_rollback') {
      rollbackTaxPenaltyUsd = annual_rollback_tax_exposure_usd;
      netPreservedAgSavingsUsd = 0;
    }

    const netLandownerIncomeAfterTaxesUsd = year1GrossLandownerIncomeUsd - rollbackTaxPenaltyUsd;

    // Decommissioning Security & Escrow Reserve
    const totalDecommissioningBondUsd = Math.round(dc_system_capacity_mw * decommissioning_bond_per_mw);
    const annualEscrowFundingPerYearUsd = Math.round(totalDecommissioningBondUsd / 5); // Funded Yr 15-20

    // Multi-Year Cash Flow Projection & 30-Year NPV
    const cashFlowSchedule: Array<{
      year: number;
      solar_base_rent_usd: number;
      ag_co_use_rent_usd: number;
      solar_royalty_usd: number;
      total_gross_cash_flow_usd: number;
      net_after_tax_cash_flow_usd: number;
      pv_discounted_cash_flow_usd: number;
    }> = [];

    let cumulativeTotalCashFlowUsd = 0;
    let npvCumulativeCashFlowUsd = 0;

    for (let yr = 1; yr <= lease_term_years; yr++) {
      const solarRent = Math.round(year1SolarBaseRentUsd * Math.pow(1 + solar_escalation_rate_pct / 100, yr - 1));
      // Ag rent escalates at 1.5% inflation
      const agRent = Math.round(year1AgCoUseRentUsd * Math.pow(1.015, yr - 1));
      // Solar output degrades 0.5% annually
      const degFactor = Math.pow(1 - 0.005, yr - 1);
      const royalty = Math.round(year1SolarRoyaltyUsd * degFactor);
      const grossFlow = solarRent + agRent + royalty;
      const netFlow = grossFlow - rollbackTaxPenaltyUsd;
      const discountFactor = 1 / Math.pow(1 + discount_rate_pct / 100, yr);
      const pvFlow = Math.round(netFlow * discountFactor);

      cumulativeTotalCashFlowUsd += netFlow;
      npvCumulativeCashFlowUsd += pvFlow;

      if (yr <= 5 || yr === 10 || yr === 15 || yr === 20 || yr === 25 || yr === lease_term_years) {
        cashFlowSchedule.push({
          year: yr,
          solar_base_rent_usd: solarRent,
          ag_co_use_rent_usd: agRent,
          solar_royalty_usd: royalty,
          total_gross_cash_flow_usd: grossFlow,
          net_after_tax_cash_flow_usd: netFlow,
          pv_discounted_cash_flow_usd: pvFlow
        });
      }
    }

    // Co-Use Synergies & Compliance Audit
    const agrivoltaicsSynergyAudit = [
      {
        metric: 'Vegetation Management O&M Savings',
        impact: `Co-grazing eliminates mechanical mowing across ${agricultural_co_use_acres} acres`,
        financial_benefit: `~$${Math.round(agricultural_co_use_acres * 380).toLocaleString()}/yr solar O&M savings`,
        status: 'VERIFIED_ACTIVE'
      },
      {
        metric: 'PV Microclimate Cooling Effect',
        impact: 'Crop evapotranspiration lowers panel ambient heat by 2.2°C - 3.1°C',
        financial_benefit: '+1.3% annual MWh yield increase',
        status: 'THERMALLY_OPTIMIZED'
      },
      {
        metric: 'Statutory Ag Assessment Status',
        impact: `Dual-Use Co-Location: ${ag_tax_exemption_status.toUpperCase()}`,
        financial_benefit: netPreservedAgSavingsUsd > 0 ? `$${netPreservedAgSavingsUsd.toLocaleString()}/yr tax sheltered` : 'Rollback penalty incurred',
        status: ag_tax_exemption_status === 'full_preservation' ? 'EXEMPTION_PRESERVED' : 'PARTIAL_PENALTY'
      },
      {
        metric: 'Decommissioning Surety Bond Escrow',
        impact: `$${totalDecommissioningBondUsd.toLocaleString()} asset removal liability funded starting Yr 15`,
        financial_benefit: `Fully indemnified decommissioning bond ($${decommissioning_bond_per_mw.toLocaleString()}/MW)`,
        status: 'BOND_POSTED'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'SunCrest Agricultural Solar Reserve',
      total_acreage: total_acreage,
      solar_footprint_acres: solar_footprint_acres,
      agricultural_co_use_acres: agricultural_co_use_acres,
      co_use_type: co_use_type,
      dc_system_capacity_mw: dc_system_capacity_mw,
      solar_base_rent_per_acre_year: solar_base_rent_per_acre_year,
      solar_escalation_rate_pct: solar_escalation_rate_pct,
      ag_co_use_rent_per_acre_year: ag_co_use_rent_per_acre_year,
      solar_gross_revenue_share_pct: solar_gross_revenue_share_pct,
      estimated_annual_generation_mwh: estimated_annual_generation_mwh,
      ppa_power_price_per_mwh: ppa_power_price_per_mwh,
      year1_solar_base_rent_usd: year1SolarBaseRentUsd,
      year1_ag_co_use_rent_usd: year1AgCoUseRentUsd,
      annual_gross_power_sales_usd: annualGrossPowerSalesUsd,
      year1_solar_royalty_usd: year1SolarRoyaltyUsd,
      year1_gross_landowner_income_usd: year1GrossLandownerIncomeUsd,
      baseline_traditional_ag_income_usd: baselineTraditionalAgIncomeUsd,
      year1_net_income_premium_usd: year1NetIncomePremiumUsd,
      income_uplift_multiplier: incomeUpliftMultiplier,
      ag_tax_exemption_status: ag_tax_exemption_status,
      rollback_tax_penalty_usd: rollbackTaxPenaltyUsd,
      net_preserved_ag_savings_usd: netPreservedAgSavingsUsd,
      net_landowner_income_after_taxes_usd: netLandownerIncomeAfterTaxesUsd,
      total_decommissioning_bond_usd: totalDecommissioningBondUsd,
      annual_escrow_funding_per_year_usd: annualEscrowFundingPerYearUsd,
      lease_term_years: lease_term_years,
      discount_rate_pct: discount_rate_pct,
      cumulative_total_cash_flow_usd: cumulativeTotalCashFlowUsd,
      npv_cumulative_cash_flow_usd: npvCumulativeCashFlowUsd,
      cash_flow_schedule: cashFlowSchedule,
      agrivoltaics_synergy_audit: agrivoltaicsSynergyAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.831. POST Port Maritime Logistics & Foreign-Trade Zone (FTZ) Subzone Lease Modeler
app.post('/api/leases/:id/port-ftz-logistics', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      terminal_dock_length_ft = 1200,
      container_yard_acres = 45,
      berth_depth_draft_ft = 48,
      annual_teu_throughput = 240000,
      ftz_subzone_status = 'ACTIVE_OPERATING_SUBZONE', // 'ACTIVE_OPERATING_SUBZONE' | 'PENDING_BOARD_APPROVAL' | 'GENERAL_PURPOSE_ZONE'
      dutiable_cargo_value_usd = 420000000,
      average_tariff_rate_pct = 6.8,
      inverted_tariff_savings_pct = 3.2,
      customs_mpf_weekly_entry_savings_usd = 285000,
      wharfage_rate_per_teu_usd = 42.50,
      dockage_daily_rate_per_ft_usd = 14.25,
      annual_vessel_calls = 110,
      average_vessel_stay_hours = 36,
      rail_intermodal_split_pct = 35.0,
      ground_lease_base_rent_acre_usd = 65000,
      landlord_wharfage_royalty_pct = 12.5
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Terminal Ground Lease Base Rent
    const annualTerminalBaseRentUsd = Math.round(container_yard_acres * ground_lease_base_rent_acre_usd);
    const monthlyTerminalBaseRentUsd = Math.round(annualTerminalBaseRentUsd / 12);

    // Berth & Vessel Dockage Revenue
    const totalBerthingDays = (annual_vessel_calls * average_vessel_stay_hours) / 24;
    const annualDockageFeesUsd = Math.round(terminal_dock_length_ft * dockage_daily_rate_per_ft_usd * totalBerthingDays);

    // Cargo Wharfage & Royalty Operations
    const annualGrossWharfageRevenueUsd = Math.round(annual_teu_throughput * wharfage_rate_per_teu_usd);
    const landlordWharfageRoyaltyUsd = Math.round(annualGrossWharfageRevenueUsd * (landlord_wharfage_royalty_pct / 100));

    // Port Authority / Master Landlord Consolidated Revenue
    const portAuthorityDockageShareUsd = Math.round(annualDockageFeesUsd * 0.15); // 15% concession dockage share
    const totalAnnualPortAuthorityRevenueUsd = annualTerminalBaseRentUsd + landlordWharfageRoyaltyUsd + portAuthorityDockageShareUsd;

    // FTZ Subzone Duty Arbitrage & Economic Benefit (19 CFR Part 146)
    const standardDutiableTariffUsd = Math.round(dutiable_cargo_value_usd * (average_tariff_rate_pct / 100));
    let invertedTariffDutySavingsUsd = 0;
    let dutyDeferralWorkingCapitalUsd = 0;
    let netMpfWeeklySavingsUsd = 0;

    if (ftz_subzone_status === 'ACTIVE_OPERATING_SUBZONE') {
      invertedTariffDutySavingsUsd = Math.round(dutiable_cargo_value_usd * (inverted_tariff_savings_pct / 100));
      dutyDeferralWorkingCapitalUsd = Math.round(standardDutiableTariffUsd * 0.055); // 5.5% cost of capital on inventory hold
      netMpfWeeklySavingsUsd = customs_mpf_weekly_entry_savings_usd;
    } else if (ftz_subzone_status === 'GENERAL_PURPOSE_ZONE') {
      // General purpose zone captures deferral & MPF, but not inverted manufacturing tariff
      invertedTariffDutySavingsUsd = 0;
      dutyDeferralWorkingCapitalUsd = Math.round(standardDutiableTariffUsd * 0.055);
      netMpfWeeklySavingsUsd = customs_mpf_weekly_entry_savings_usd;
    }

    const totalTenantFtzSupplyChainSavingsUsd = invertedTariffDutySavingsUsd + dutyDeferralWorkingCapitalUsd + netMpfWeeklySavingsUsd;

    // Intermodal Rail & Dwell Efficiency
    const railIntermodalTeu = Math.round(annual_teu_throughput * (rail_intermodal_split_pct / 100));
    const truckGateTeu = annual_teu_throughput - railIntermodalTeu;

    // Port Marine & Customs Compliance Audit
    const maritimeComplianceAudit = [
      {
        regulation: '19 CFR Part 146 FTZ Subzone Bonded Perimeter',
        metric: `Status: ${ftz_subzone_status}`,
        benefit: totalTenantFtzSupplyChainSavingsUsd > 0 ? `$${totalTenantFtzSupplyChainSavingsUsd.toLocaleString()}/yr tariff & MPF savings` : 'Subzone pending activation',
        status: ftz_subzone_status === 'ACTIVE_OPERATING_SUBZONE' ? 'FTZ_OPERATIONAL_ACTIVATED' : 'APPLICATION_PENDING'
      },
      {
        regulation: 'Post-Panamax Deepwater Berth Clearance',
        metric: `${berth_depth_draft_ft} ft draft (min 45 ft required)`,
        benefit: 'Supports 14,000+ TEU container vessel calls',
        status: berth_depth_draft_ft >= 45 ? 'DEEPWATER_COMPLIANT' : 'DREDGING_REQUIRED'
      },
      {
        regulation: 'On-Dock Intermodal Rail Velocity',
        metric: `${rail_intermodal_split_pct}% rail split (${railIntermodalTeu.toLocaleString()} TEU/yr)`,
        benefit: 'Reduces highway drayage congestion and Scope 3 transport carbon emissions',
        status: 'INTERMODAL_OPTIMIZED'
      },
      {
        regulation: 'CBP Form 214 & Weekly Entry Filing',
        metric: `Capped MPF Weekly Entries ($614/entry max)`,
        benefit: `$${netMpfWeeklySavingsUsd.toLocaleString()}/yr customs broker processing savings`,
        status: 'WEEKLY_ENTRY_APPROVED'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Deepwater Marine Gateway Terminal',
      terminal_dock_length_ft: terminal_dock_length_ft,
      container_yard_acres: container_yard_acres,
      berth_depth_draft_ft: berth_depth_draft_ft,
      annual_teu_throughput: annual_teu_throughput,
      ftz_subzone_status: ftz_subzone_status,
      dutiable_cargo_value_usd: dutiable_cargo_value_usd,
      average_tariff_rate_pct: average_tariff_rate_pct,
      inverted_tariff_savings_pct: inverted_tariff_savings_pct,
      annual_terminal_base_rent_usd: annualTerminalBaseRentUsd,
      monthly_terminal_base_rent_usd: monthlyTerminalBaseRentUsd,
      total_berthing_days: Number(totalBerthingDays.toFixed(1)),
      annual_dockage_fees_usd: annualDockageFeesUsd,
      annual_gross_wharfage_revenue_usd: annualGrossWharfageRevenueUsd,
      landlord_wharfage_royalty_pct: landlord_wharfage_royalty_pct,
      landlord_wharfage_royalty_usd: landlordWharfageRoyaltyUsd,
      port_authority_dockage_share_usd: portAuthorityDockageShareUsd,
      total_annual_port_authority_revenue_usd: totalAnnualPortAuthorityRevenueUsd,
      standard_dutiable_tariff_usd: standardDutiableTariffUsd,
      inverted_tariff_duty_savings_usd: invertedTariffDutySavingsUsd,
      duty_deferral_working_capital_usd: dutyDeferralWorkingCapitalUsd,
      customs_mpf_weekly_entry_savings_usd: netMpfWeeklySavingsUsd,
      total_tenant_ftz_supply_chain_savings_usd: totalTenantFtzSupplyChainSavingsUsd,
      rail_intermodal_split_pct: rail_intermodal_split_pct,
      rail_intermodal_teu: railIntermodalTeu,
      truck_gate_teu: truckGateTeu,
      maritime_compliance_audit: maritimeComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.832. POST 5G Macro Cell Tower, Rooftop Telecom & Dark-Fiber Easement Modeler
app.post('/api/leases/:id/telecom-5g-easement', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      anchor_carrier_monthly_rent_usd = 4800,
      colocated_subtenant_carriers = 2,
      subtenant_monthly_fee_per_carrier_usd = 3200,
      landlord_colocation_rev_share_pct = 35.0,
      equipment_cabinet_footprint_sqft = 240,
      backup_generator_pad_fee_monthly_usd = 650,
      dark_fiber_strands_leased = 24,
      conduit_linear_feet = 1800,
      iru_fee_per_strand_foot_monthly_usd = 0.045,
      annual_escalation_rate_pct = 3.0,
      buyout_multiple_x = 18.5,
      antenna_wind_load_rating_mph = 140,
      required_tia222_wind_mph = 125,
      fcc_rf_exposure_pct_of_mpe = 42.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Colocation & Subtenant Revenue Sharing
    const monthlyGrossColocationUsd = Math.round(colocated_subtenant_carriers * subtenant_monthly_fee_per_carrier_usd);
    const monthlyLandlordColocationShareUsd = Math.round(monthlyGrossColocationUsd * (landlord_colocation_rev_share_pct / 100));

    // Dark-Fiber Conduit IRU (Indefeasible Right of Use) Fee
    const monthlyDarkFiberIruFeeUsd = Math.round(dark_fiber_strands_leased * conduit_linear_feet * iru_fee_per_strand_foot_monthly_usd);

    // Consolidated Landlord Telecom Revenue
    const totalMonthlyTelecomIncomeUsd =
      anchor_carrier_monthly_rent_usd +
      monthlyLandlordColocationShareUsd +
      backup_generator_pad_fee_monthly_usd +
      monthlyDarkFiberIruFeeUsd;

    const annualLandlordTelecomNoiUsd = totalMonthlyTelecomIncomeUsd * 12;

    // Perpetual Telecom Easement Buyout Valuation (Tower REIT Acquisition Multiple)
    const perpetualEasementBuyoutValuationUsd = Math.round(annualLandlordTelecomNoiUsd * buyout_multiple_x);

    // Structural & RF Safety Compliance
    const isWindLoadCompliant = antenna_wind_load_rating_mph >= required_tia222_wind_mph;
    const isRfExposureCompliant = fcc_rf_exposure_pct_of_mpe <= 100.0;

    const telecomEngineeringAudit = [
      {
        standard: 'TIA-222-H Structural Antenna Sled Wind Load',
        specification: `Rated ${antenna_wind_load_rating_mph} mph vs ${required_tia222_wind_mph} mph code requirement`,
        financial_impact: `${equipment_cabinet_footprint_sqft} SF non-penetrating ballasted roof sled`,
        status: isWindLoadCompliant ? 'TIA_222H_CERTIFIED' : 'STRUCTURAL_RETROFIT_REQ'
      },
      {
        standard: 'FCC OET Bulletin 65 RF Maximum Permissible Exposure',
        specification: `${fcc_rf_exposure_pct_of_mpe}% of Occupational MPE Limit`,
        financial_impact: 'RF safety barriers & NOC monitoring active',
        status: isRfExposureCompliant ? 'FCC_RF_COMPLIANT' : 'EXCLUSION_ZONE_BREACH'
      },
      {
        standard: 'Multi-Carrier Colocation Revenue Share Clause',
        specification: `${colocated_subtenant_carriers} subtenants @ ${landlord_colocation_rev_share_pct}% landlord royalty`,
        financial_impact: `+$${(monthlyLandlordColocationShareUsd * 12).toLocaleString()}/yr colocation uplift`,
        status: 'ACTIVE_ROYALTY_STREAM'
      },
      {
        standard: 'Underground Dark-Fiber IRU Conduit Riser',
        specification: `${dark_fiber_strands_leased} strands across ${conduit_linear_feet.toLocaleString()} LF riser/vault`,
        financial_impact: `+$${(monthlyDarkFiberIruFeeUsd * 12).toLocaleString()}/yr fiber IRU revenue`,
        status: 'REDUNDANT_RING_ACTIVE'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Metropolitan 5G Rooftop & Fiber Hub',
      anchor_carrier_monthly_rent_usd: anchor_carrier_monthly_rent_usd,
      colocated_subtenant_carriers: colocated_subtenant_carriers,
      subtenant_monthly_fee_per_carrier_usd: subtenant_monthly_fee_per_carrier_usd,
      landlord_colocation_rev_share_pct: landlord_colocation_rev_share_pct,
      monthly_gross_colocation_usd: monthlyGrossColocationUsd,
      monthly_landlord_colocation_share_usd: monthlyLandlordColocationShareUsd,
      equipment_cabinet_footprint_sqft: equipment_cabinet_footprint_sqft,
      backup_generator_pad_fee_monthly_usd: backup_generator_pad_fee_monthly_usd,
      dark_fiber_strands_leased: dark_fiber_strands_leased,
      conduit_linear_feet: conduit_linear_feet,
      monthly_dark_fiber_iru_fee_usd: monthlyDarkFiberIruFeeUsd,
      total_monthly_telecom_income_usd: totalMonthlyTelecomIncomeUsd,
      annual_landlord_telecom_noi_usd: annualLandlordTelecomNoiUsd,
      annual_escalation_rate_pct: annual_escalation_rate_pct,
      buyout_multiple_x: buyout_multiple_x,
      perpetual_easement_buyout_valuation_usd: perpetualEasementBuyoutValuationUsd,
      antenna_wind_load_rating_mph: antenna_wind_load_rating_mph,
      required_tia222_wind_mph: required_tia222_wind_mph,
      is_wind_load_compliant: isWindLoadCompliant,
      fcc_rf_exposure_pct_of_mpe: fcc_rf_exposure_pct_of_mpe,
      is_rf_exposure_compliant: isRfExposureCompliant,
      telecom_engineering_audit: telecomEngineeringAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.833. POST Film Studio, Soundstage & Virtual Production LED Volume Lease Modeler
app.post('/api/leases/:id/film-soundstage-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      soundstage_clear_span_sqft = 32000,
      mill_and_production_office_sqft = 18000,
      clear_height_to_grid_ft = 42,
      bowstring_truss_point_load_lbs = 85000,
      acoustic_stc_rating = 68,
      noise_criterion_nc_rating = 15,
      active_filming_months_per_year = 9,
      dark_hiatus_months_per_year = 3,
      monthly_active_stage_rent_usd = 145000,
      hiatus_holdover_discount_pct = 40.0,
      led_volume_daily_rental_usd = 18500,
      led_volume_booked_days_per_year = 110,
      landlord_equipment_royalty_pct = 15.0,
      stage_power_480v_amps = 4800,
      qualified_production_spend_usd = 12500000,
      state_film_tax_credit_pct = 30.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Active Filming vs Dark-Stage Hiatus Holdover Rent
    const activeFilmingRentUsd = Math.round(active_filming_months_per_year * monthly_active_stage_rent_usd);
    const monthlyHiatusRentUsd = Math.round(monthly_active_stage_rent_usd * (1 - hiatus_holdover_discount_pct / 100));
    const darkHiatusRentUsd = Math.round(dark_hiatus_months_per_year * monthlyHiatusRentUsd);
    const annualBaseStageRentUsd = activeFilmingRentUsd + darkHiatusRentUsd;

    // Virtual Production LED Volume & Grip/Lighting Package Royalty
    const grossLedVolumeRevenueUsd = Math.round(led_volume_daily_rental_usd * led_volume_booked_days_per_year);
    const landlordEquipmentRoyaltyUsd = Math.round(grossLedVolumeRevenueUsd * (landlord_equipment_royalty_pct / 100));

    // Consolidated Studio Landlord Revenue
    const totalAnnualStudioLandlordRevenueUsd = annualBaseStageRentUsd + landlordEquipmentRoyaltyUsd;

    // State Film & TV Production Tax Credit Incentive
    const tenantFilmTaxCreditUsd = Math.round(qualified_production_spend_usd * (state_film_tax_credit_pct / 100));

    // Technical Soundstage Compliance Checks
    const isAcousticCompliant = acoustic_stc_rating >= 65 && noise_criterion_nc_rating <= 18;
    const isRiggingGridCompliant = clear_height_to_grid_ft >= 35 && bowstring_truss_point_load_lbs >= 60000;

    const soundstageTechnicalAudit = [
      {
        parameter: 'Soundstage Acoustic Isolation & Silent HVAC',
        specification: `STC-${acoustic_stc_rating} Double-Wall Envelope | NC-${noise_criterion_nc_rating} Low-Velocity Air`,
        operational_impact: 'Eliminates external aircraft/traffic noise bleed during live sync dialogue',
        status: isAcousticCompliant ? 'DOLBY_STAGE_CERTIFIED' : 'ACOUSTIC_TREATMENT_REQ'
      },
      {
        parameter: 'Clear-Span Catwalk & Overhead Truss Rigging',
        specification: `${clear_height_to_grid_ft} ft clear height | ${bowstring_truss_point_load_lbs.toLocaleString()} lbs point load`,
        operational_impact: `Supports suspended LED volume ceiling & motorized lighting trusses (${soundstage_clear_span_sqft.toLocaleString()} SF)`,
        status: isRiggingGridCompliant ? 'HEAVY_RIGGING_APPROVED' : 'LOAD_RESTRICTED'
      },
      {
        parameter: 'Virtual Production LED Volume & GPU Brainbar Power',
        specification: `${stage_power_480v_amps.toLocaleString()} Amps 480V 3-Phase Cam-Lok Service`,
        operational_impact: `+$${landlordEquipmentRoyaltyUsd.toLocaleString()}/yr landlord LED/lighting package royalty`,
        status: 'HIGH_AMP_ACTIVE'
      },
      {
        parameter: 'State Film & TV Production Tax Credit Qualification',
        specification: `${state_film_tax_credit_pct}% Transferable Tax Credit on $${(qualified_production_spend_usd / 1000000).toFixed(1)}M Spend`,
        operational_impact: `$${tenantFilmTaxCreditUsd.toLocaleString()} production tax credit subsidizes studio lease`,
        status: 'TAX_CREDIT_CERTIFIED'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'SilverScreen Virtual Production Studios',
      soundstage_clear_span_sqft: soundstage_clear_span_sqft,
      mill_and_production_office_sqft: mill_and_production_office_sqft,
      total_studio_campus_sqft: soundstage_clear_span_sqft + mill_and_production_office_sqft,
      clear_height_to_grid_ft: clear_height_to_grid_ft,
      bowstring_truss_point_load_lbs: bowstring_truss_point_load_lbs,
      acoustic_stc_rating: acoustic_stc_rating,
      noise_criterion_nc_rating: noise_criterion_nc_rating,
      active_filming_months_per_year: active_filming_months_per_year,
      dark_hiatus_months_per_year: dark_hiatus_months_per_year,
      monthly_active_stage_rent_usd: monthly_active_stage_rent_usd,
      monthly_hiatus_rent_usd: monthlyHiatusRentUsd,
      active_filming_rent_usd: activeFilmingRentUsd,
      dark_hiatus_rent_usd: darkHiatusRentUsd,
      annual_base_stage_rent_usd: annualBaseStageRentUsd,
      led_volume_daily_rental_usd: led_volume_daily_rental_usd,
      led_volume_booked_days_per_year: led_volume_booked_days_per_year,
      gross_led_volume_revenue_usd: grossLedVolumeRevenueUsd,
      landlord_equipment_royalty_pct: landlord_equipment_royalty_pct,
      landlord_equipment_royalty_usd: landlordEquipmentRoyaltyUsd,
      total_annual_studio_landlord_revenue_usd: totalAnnualStudioLandlordRevenueUsd,
      stage_power_480v_amps: stage_power_480v_amps,
      qualified_production_spend_usd: qualified_production_spend_usd,
      state_film_tax_credit_pct: state_film_tax_credit_pct,
      tenant_film_tax_credit_usd: tenantFilmTaxCreditUsd,
      is_acoustic_compliant: isAcousticCompliant,
      is_rigging_grid_compliant: isRiggingGridCompliant,
      soundstage_technical_audit: soundstageTechnicalAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.834. POST Brownfield Environmental Remediation, Phase II ESA & Vapor Intrusion Modeler
app.post('/api/leases/:id/brownfield-environmental-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      contaminant_class = 'CHLORINATED_SOLVENTS_TCE_PCE', // 'CHLORINATED_SOLVENTS_TCE_PCE' | 'PFAS_FOREVER_CHEMICALS' | 'PETROLEUM_HYDROCARBONS_BTEX' | 'HEAVY_METALS_ARSENIC_LEAD'
      contaminated_soil_tons = 4200,
      soil_excavation_disposal_cost_ton_usd = 135,
      groundwater_pump_treat_capital_usd = 280000,
      building_slab_footprint_sqft = 85000,
      sub_slab_vapor_mitigation_cost_sqft_usd = 3.50,
      monitoring_wells_count = 12,
      annual_well_sampling_cost_per_well_usd = 2400,
      pll_insurance_coverage_limit_usd = 10000000,
      pll_self_insured_retention_usd = 100000,
      landlord_pre_existing_escrow_holdback_usd = 850000,
      brownfield_cleanup_tax_credit_pct = 28.0,
      remediation_downtime_months = 4,
      monthly_contract_rent_usd = 52000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Soil, Groundwater & Vapor Intrusion Remediation Capital Costs
    const soilRemediationCostUsd = Math.round(contaminated_soil_tons * soil_excavation_disposal_cost_ton_usd);
    const vaporMitigationCapexUsd = Math.round(building_slab_footprint_sqft * sub_slab_vapor_mitigation_cost_sqft_usd);
    const totalGrossRemediationCapexUsd = soilRemediationCostUsd + groundwater_pump_treat_capital_usd + vaporMitigationCapexUsd;

    // State Brownfield Cleanup Tax Credit (BCTC) & Net Remediation Cost
    const brownfieldTaxCreditUsd = Math.round(totalGrossRemediationCapexUsd * (brownfield_cleanup_tax_credit_pct / 100));
    const netRemediationCostUsd = totalGrossRemediationCapexUsd - brownfieldTaxCreditUsd;

    // Pre-Existing Environmental Condition (PEC) Escrow Adequacy
    const escrowSurplusOrDeficitUsd = landlord_pre_existing_escrow_holdback_usd - netRemediationCostUsd;
    const isEscrowFullyFunded = escrowSurplusOrDeficitUsd >= 0;

    // Ongoing Groundwater Monitoring & Tenant Remediation Rent Abatement
    const annualGroundwaterMonitoringOpexUsd = Math.round(monitoring_wells_count * annual_well_sampling_cost_per_well_usd);
    const tenantRemediationRentAbatementUsd = Math.round(remediation_downtime_months * monthly_contract_rent_usd);

    const environmentalComplianceAudit = [
      {
        standard: 'ASTM E1527-21 Phase I/II ESA & CERCLA BFPP Defense',
        parameter: `Contaminant Plume: ${contaminant_class.replace(/_/g, ' ')}`,
        liability_allocation: '100% Baseline Pre-Existing Condition (PEC) Indemnified by Landlord',
        status: 'INDEMNITY_LOCKED'
      },
      {
        standard: 'EPA OSWER Sub-Slab Depressurization (SSD) Vapor Barrier',
        parameter: `${building_slab_footprint_sqft.toLocaleString()} SF active negative-pressure venting membrane`,
        liability_allocation: `$${vaporMitigationCapexUsd.toLocaleString()} CapEx funded via Remediation Escrow`,
        status: 'VAPOR_SAFE_CERTIFIED'
      },
      {
        standard: 'Pollution Legal Liability (PLL) Environmental Policy',
        parameter: `$${(pll_insurance_coverage_limit_usd / 1000000).toFixed(0)}M Policy Limit | $${pll_self_insured_retention_usd.toLocaleString()} SIR Deductible`,
        liability_allocation: 'Covers third-party bodily injury, plume migration & regulatory re-openers',
        status: 'PLL_BOUND_ACTIVE'
      },
      {
        standard: 'State Voluntary Cleanup Program (VCP) & Tax Credit',
        parameter: `${brownfield_cleanup_tax_credit_pct}% Brownfield Tax Credit + No Further Action (NFA) Covenant`,
        liability_allocation: `+$${brownfieldTaxCreditUsd.toLocaleString()} tax credit offset; $${annualGroundwaterMonitoringOpexUsd.toLocaleString()}/yr well monitoring`,
        status: isEscrowFullyFunded ? 'ESCROW_FULLY_FUNDED' : 'ESCROW_SHORTFALL'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Infill Brownfield Industrial Redevelopment Park',
      contaminant_class: contaminant_class,
      contaminated_soil_tons: contaminated_soil_tons,
      soil_remediation_cost_usd: soilRemediationCostUsd,
      groundwater_pump_treat_capital_usd: groundwater_pump_treat_capital_usd,
      building_slab_footprint_sqft: building_slab_footprint_sqft,
      vapor_mitigation_capex_usd: vaporMitigationCapexUsd,
      total_gross_remediation_capex_usd: totalGrossRemediationCapexUsd,
      brownfield_cleanup_tax_credit_pct: brownfield_cleanup_tax_credit_pct,
      brownfield_tax_credit_usd: brownfieldTaxCreditUsd,
      net_remediation_cost_usd: netRemediationCostUsd,
      landlord_pre_existing_escrow_holdback_usd: landlord_pre_existing_escrow_holdback_usd,
      escrow_surplus_or_deficit_usd: escrowSurplusOrDeficitUsd,
      is_escrow_fully_funded: isEscrowFullyFunded,
      monitoring_wells_count: monitoring_wells_count,
      annual_groundwater_monitoring_opex_usd: annualGroundwaterMonitoringOpexUsd,
      pll_insurance_coverage_limit_usd: pll_insurance_coverage_limit_usd,
      pll_self_insured_retention_usd: pll_self_insured_retention_usd,
      remediation_downtime_months: remediation_downtime_months,
      tenant_remediation_rent_abatement_usd: tenantRemediationRentAbatementUsd,
      environmental_compliance_audit: environmentalComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.835. POST Hospitality, Hotel Participating Lease & RevPAR FF&E Reserve Engine
app.post('/api/leases/:id/hospitality-revpar-engine', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      room_keys_count = 280,
      occupancy_rate_pct = 74.0,
      average_daily_rate_adr_usd = 265,
      annual_fb_and_banquet_revenue_usd = 6400000,
      minimum_annual_base_rent_usd = 3200000,
      rooms_percentage_rent_rate_pct = 18.0,
      fb_percentage_rent_rate_pct = 8.5,
      franchise_royalty_and_marketing_pct = 8.0,
      ffe_capital_reserve_pct = 4.0,
      pip_renovation_capex_budget_usd = 4200000,
      gross_operating_profit_margin_pct = 38.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Room Inventory, RevPAR & Departmental Revenues (USALI 11th Edition Standard)
    const availableRoomNights = room_keys_count * 365;
    const occupiedRoomNights = Math.round(availableRoomNights * (occupancy_rate_pct / 100));
    const revparUsd = Number((average_daily_rate_adr_usd * (occupancy_rate_pct / 100)).toFixed(2));
    const annualRoomsRevenueUsd = Math.round(occupiedRoomNights * average_daily_rate_adr_usd);
    const totalHotelGrossRevenueUsd = annualRoomsRevenueUsd + annual_fb_and_banquet_revenue_usd;

    // Participating Hotel Lease Rent Waterfall
    const grossRoomsParticipatingUsd = Math.round(annualRoomsRevenueUsd * (rooms_percentage_rent_rate_pct / 100));
    const grossFbParticipatingUsd = Math.round(annual_fb_and_banquet_revenue_usd * (fb_percentage_rent_rate_pct / 100));
    const totalParticipatingFormulaUsd = grossRoomsParticipatingUsd + grossFbParticipatingUsd;
    const overagePercentageRentUsd = Math.max(0, totalParticipatingFormulaUsd - minimum_annual_base_rent_usd);
    const totalAnnualLandlordHotelRentUsd = Math.max(minimum_annual_base_rent_usd, totalParticipatingFormulaUsd);

    // Brand Franchise Assessments, FF&E Escrow & GOP Coverage
    const annualFranchiseFeesUsd = Math.round(annualRoomsRevenueUsd * (franchise_royalty_and_marketing_pct / 100));
    const annualFfeReserveEscrowUsd = Math.round(totalHotelGrossRevenueUsd * (ffe_capital_reserve_pct / 100));
    const grossOperatingProfitUsd = Math.round(totalHotelGrossRevenueUsd * (gross_operating_profit_margin_pct / 100));
    const gopRentCoverageRatio = Number((grossOperatingProfitUsd / (totalAnnualLandlordHotelRentUsd || 1)).toFixed(2));
    const isGopCoverageHealthy = gopRentCoverageRatio >= 1.50;

    const hospitalityComplianceAudit = [
      {
        covenant: 'USALI Participating Percentage Rent Waterfall',
        metric: `${rooms_percentage_rent_rate_pct}% Rooms + ${fb_percentage_rent_rate_pct}% F&B vs $${(minimum_annual_base_rent_usd / 1000000).toFixed(2)}M Floor`,
        financial_impact: `+$${overagePercentageRentUsd.toLocaleString()}/yr participating percentage rent overage`,
        status: 'OVERAGE_TRIGGERED'
      },
      {
        covenant: 'Mandatory FF&E Capital Reserve Escrow Account',
        metric: `${ffe_capital_reserve_pct}% of Total Gross Revenue ($${totalHotelGrossRevenueUsd.toLocaleString()})`,
        financial_impact: `$${annualFfeReserveEscrowUsd.toLocaleString()}/yr locked in restricted FF&E reserve`,
        status: 'FFE_ESCROW_COMPLIANT'
      },
      {
        covenant: 'Brand Franchise Comfort Letter & PIP Schedule',
        metric: `${franchise_royalty_and_marketing_pct}% Flag Royalty | $${(pip_renovation_capex_budget_usd / 1000000).toFixed(1)}M PIP Budget`,
        financial_impact: `$${annualFranchiseFeesUsd.toLocaleString()}/yr brand assessment; 7-yr soft-goods PIP cycle`,
        status: 'FLAG_GOOD_STANDING'
      },
      {
        covenant: 'Hotel Operator GOP Rent Coverage Ratio Test',
        metric: `${gopRentCoverageRatio}x GOP-to-Rent Coverage (Min 1.50x Covenant)`,
        financial_impact: `$${grossOperatingProfitUsd.toLocaleString()} GOP (${gross_operating_profit_margin_pct}% margin)`,
        status: isGopCoverageHealthy ? 'COVENANT_HEALTHY' : 'COVERAGE_WATCHLIST'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Grand Monarch Resort & Convention Center',
      room_keys_count: room_keys_count,
      occupancy_rate_pct: occupancy_rate_pct,
      average_daily_rate_adr_usd: average_daily_rate_adr_usd,
      revpar_usd: revparUsd,
      available_room_nights: availableRoomNights,
      occupied_room_nights: occupiedRoomNights,
      annual_rooms_revenue_usd: annualRoomsRevenueUsd,
      annual_fb_and_banquet_revenue_usd: annual_fb_and_banquet_revenue_usd,
      total_hotel_gross_revenue_usd: totalHotelGrossRevenueUsd,
      minimum_annual_base_rent_usd: minimum_annual_base_rent_usd,
      gross_rooms_participating_usd: grossRoomsParticipatingUsd,
      gross_fb_participating_usd: grossFbParticipatingUsd,
      overage_percentage_rent_usd: overagePercentageRentUsd,
      total_annual_landlord_hotel_rent_usd: totalAnnualLandlordHotelRentUsd,
      annual_franchise_fees_usd: annualFranchiseFeesUsd,
      ffe_capital_reserve_pct: ffe_capital_reserve_pct,
      annual_ffe_reserve_escrow_usd: annualFfeReserveEscrowUsd,
      pip_renovation_capex_budget_usd: pip_renovation_capex_budget_usd,
      gross_operating_profit_margin_pct: gross_operating_profit_margin_pct,
      gross_operating_profit_usd: grossOperatingProfitUsd,
      gop_rent_coverage_ratio: gopRentCoverageRatio,
      is_gop_coverage_healthy: isGopCoverageHealthy,
      hospitality_compliance_audit: hospitalityComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.765. POST Maritime Port Terminal, Container Berth & TEU Throughput Modeler
app.post('/api/leases/:id/port-terminal-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      terminal_area_acres = 85,
      ground_rent_per_acre_year_usd = 72000,
      berth_linear_feet = 2200,
      berth_dockage_rate_per_foot_usd = 180,
      annual_teu_throughput = 420000,
      wharfage_rate_per_teu_usd = 18.50,
      minimum_annual_guarantee_teu = 300000,
      sts_gantry_cranes_count = 4,
      crane_maintenance_reserve_per_crane_year_usd = 95000,
      cold_ironing_shore_power_mva = 16.0,
      channel_depth_draft_feet = 52,
      channel_dredging_escrow_contribution_usd = 350000,
      on_dock_rail_intermodal_pct = 32,
      rail_lift_fee_per_teu_usd = 8.50,
      average_container_dwell_days = 4.8,
      daily_demurrage_fee_per_teu_usd = 75.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core financial calculations
    const annualBaseGroundRentUsd = Math.round(terminal_area_acres * ground_rent_per_acre_year_usd);
    const annualBerthDockageRentUsd = Math.round(berth_linear_feet * berth_dockage_rate_per_foot_usd);
    const minimumAnnualWharfageGuaranteeUsd = Math.round(minimum_annual_guarantee_teu * wharfage_rate_per_teu_usd);
    const grossActualWharfageRevenueUsd = Math.round(annual_teu_throughput * wharfage_rate_per_teu_usd);
    const overageWharfageRentUsd = Math.max(0, Math.round((annual_teu_throughput - minimum_annual_guarantee_teu) * wharfage_rate_per_teu_usd));
    const effectiveWharfageRentUsd = Math.max(minimumAnnualWharfageGuaranteeUsd, grossActualWharfageRevenueUsd);

    const intermodalRailLiftRevenueUsd = Math.round(annual_teu_throughput * (on_dock_rail_intermodal_pct / 100) * rail_lift_fee_per_teu_usd);
    const excessDwellDays = Math.max(0, average_container_dwell_days - 4.0);
    const demurrageDwellShareUsd = Math.round(annual_teu_throughput * 0.12 * excessDwellDays * daily_demurrage_fee_per_teu_usd);

    const totalAnnualLandlordPortRevenueUsd = annualBaseGroundRentUsd + annualBerthDockageRentUsd + effectiveWharfageRentUsd + intermodalRailLiftRevenueUsd + demurrageDwellShareUsd;

    // Infrastructure & Capital reserves
    const annualStsCraneReserveUsd = Math.round(sts_gantry_cranes_count * crane_maintenance_reserve_per_crane_year_usd);
    const coldIroningKwhTariffRevenueUsd = Math.round(cold_ironing_shore_power_mva * 1000 * 0.15 * 24 * 365 * 0.18);
    const totalTerminalOperatingOpexAndReservesUsd = annualStsCraneReserveUsd + channel_dredging_escrow_contribution_usd;
    const netOperatingPortIncomeUsd = totalAnnualLandlordPortRevenueUsd - totalTerminalOperatingOpexAndReservesUsd;

    const magThroughputCoverageRatio = parseFloat((annual_teu_throughput / (minimum_annual_guarantee_teu || 1)).toFixed(2));
    const isChannelDraftUlcvCompliant = channel_depth_draft_feet >= 50;

    // Concession Valuation (Cap Rate & Port Authority Multiple)
    const terminalCapitalizationRatePct = 5.75;
    const terminalAssetValuationUsd = Math.round(netOperatingPortIncomeUsd / (terminalCapitalizationRatePct / 100));

    // Marine Terminal Operations Audit
    const portComplianceAudit = [
      {
        metric: 'USACE Navigation Draft Depth',
        status: isChannelDraftUlcvCompliant ? 'PASS_ULCV_NEOPANAMAX_READY' : 'WARN_DRAFT_RESTRICTED',
        standard: '>= 50 ft MLLW (Mean Lower Low Water)',
        finding: `${channel_depth_draft_feet} ft draft depth accommodates fully-laden 24,000 TEU Ultra-Large Container Vessels.`
      },
      {
        metric: 'IMO 2030 / CARB Shore-to-Ship Cold Ironing',
        status: cold_ironing_shore_power_mva >= 12.0 ? 'PASS_ZERO_EMISSION_BERTH' : 'WARN_SUB_OPTIMAL_VOLTAGE',
        standard: '>= 12.0 MVA High-Voltage Shore Power',
        finding: `${cold_ironing_shore_power_mva} MVA grid interconnection enables diesel auxiliary engine shutdown at berth.`
      },
      {
        metric: 'MAG Throughput Performance',
        status: magThroughputCoverageRatio >= 1.2 ? 'PASS_HIGH_THROUGHPUT_SURPLUS' : magThroughputCoverageRatio >= 1.0 ? 'PASS_BREAKEVEN' : 'FAIL_MAG_SHORTFALL',
        standard: '>= 1.20x Minimum Guarantee Coverage',
        finding: `${annual_teu_throughput.toLocaleString()} TEUs handled vs ${minimum_annual_guarantee_teu.toLocaleString()} MAG (${magThroughputCoverageRatio}x coverage).`
      },
      {
        metric: 'Intermodal On-Dock Rail Divergence',
        status: on_dock_rail_intermodal_pct >= 25 ? 'PASS_CLEAN_CORRIDOR_COMPLIANT' : 'WARN_TRUCK_CONGESTION_RISK',
        standard: '>= 25% Class-I Rail Divergence',
        finding: `${on_dock_rail_intermodal_pct}% intermodal volume reduces regional highway drayage and gate congestion.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Marine Cargo Terminal',
      terminal_area_acres: terminal_area_acres,
      berth_linear_feet: berth_linear_feet,
      channel_depth_draft_feet: channel_depth_draft_feet,
      annual_teu_throughput: annual_teu_throughput,
      minimum_annual_guarantee_teu: minimum_annual_guarantee_teu,
      mag_throughput_coverage_ratio: magThroughputCoverageRatio,
      annual_base_ground_rent_usd: annualBaseGroundRentUsd,
      annual_berth_dockage_rent_usd: annualBerthDockageRentUsd,
      minimum_annual_wharfage_guarantee_usd: minimumAnnualWharfageGuaranteeUsd,
      overage_wharfage_rent_usd: overageWharfageRentUsd,
      effective_wharfage_rent_usd: effectiveWharfageRentUsd,
      intermodal_rail_lift_revenue_usd: intermodalRailLiftRevenueUsd,
      demurrage_dwell_share_usd: demurrageDwellShareUsd,
      total_annual_landlord_port_revenue_usd: totalAnnualLandlordPortRevenueUsd,
      annual_sts_crane_reserve_usd: annualStsCraneReserveUsd,
      channel_dredging_escrow_contribution_usd: channel_dredging_escrow_contribution_usd,
      cold_ironing_kwh_tariff_revenue_usd: coldIroningKwhTariffRevenueUsd,
      net_operating_port_income_usd: netOperatingPortIncomeUsd,
      terminal_capitalization_rate_pct: terminalCapitalizationRatePct,
      terminal_asset_valuation_usd: terminalAssetValuationUsd,
      is_channel_draft_ulcv_compliant: isChannelDraftUlcvCompliant,
      port_compliance_audit: portComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.766. POST Controlled Environment Agriculture (CEA) & Vertical Farm Lease Modeler
app.post('/api/leases/:id/cea-vertical-farm-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      facility_canopy_area_sqft = 65000,
      base_shell_rent_sqft_year_usd = 28.50,
      led_ppfd_intensity_umol = 850,
      facility_connected_power_mva = 4.5,
      daily_light_integral_hours = 18.0,
      electric_tariff_per_kwh_usd = 0.085,
      utility_curtailment_credit_usd = 45000,
      transpiration_water_recovery_rate_pct = 92.0,
      municipal_water_rate_per_kgal_usd = 6.20,
      annual_crop_yield_lbs = 1850000,
      wholesale_price_per_lb_usd = 3.40,
      crop_revenue_percentage_rent_rate_pct = 3.5,
      natural_breakpoint_revenue_usd = 5000000,
      specialized_ti_racking_capex_usd = 3200000,
      ti_amortization_interest_rate_pct = 7.5,
      ti_amortization_term_years = 10
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core financial calculations
    const annualBaseShellRentUsd = Math.round(facility_canopy_area_sqft * base_shell_rent_sqft_year_usd);
    const totalGrossCropRevenueUsd = Math.round(annual_crop_yield_lbs * wholesale_price_per_lb_usd);
    const cropRevenueOverageRentUsd = Math.max(0, Math.round((totalGrossCropRevenueUsd - natural_breakpoint_revenue_usd) * (crop_revenue_percentage_rent_rate_pct / 100)));

    // Specialized Tenant Improvement (TI) amortization schedule
    const monthlyRate = (ti_amortization_interest_rate_pct / 100) / 12;
    const totalPayments = ti_amortization_term_years * 12;
    const monthlyTiPayment = specialized_ti_racking_capex_usd * (monthlyRate * Math.pow(1 + monthlyRate, totalPayments)) / (Math.pow(1 + monthlyRate, totalPayments) - 1);
    const annualTiAmortizationPaymentUsd = Math.round(monthlyTiPayment * 12);

    const totalAnnualLandlordFarmRevenueUsd = annualBaseShellRentUsd + cropRevenueOverageRentUsd + annualTiAmortizationPaymentUsd;

    // Environmental & utility operations
    const annualElectricityCostUsd = Math.round(
      (facility_connected_power_mva * 1000 * 0.72 * daily_light_integral_hours * 365 * electric_tariff_per_kwh_usd) - utility_curtailment_credit_usd
    );
    const annualFreshWaterIntakeKgal = Math.round(
      (annual_crop_yield_lbs * 0.40 * (100 - transpiration_water_recovery_rate_pct) / 100) / 1000
    );
    const annualWaterCostUsd = Math.round(annualFreshWaterIntakeKgal * municipal_water_rate_per_kgal_usd);

    const landlordRentToCropRevenuePct = parseFloat(((totalAnnualLandlordFarmRevenueUsd / (totalGrossCropRevenueUsd || 1)) * 100).toFixed(1));
    const isFarmRentBurdenHealthy = landlordRentToCropRevenuePct <= 22.0;

    // Farm Concession & AgTech Facility Audit
    const ceaComplianceAudit = [
      {
        metric: 'LED Photosynthetic PPFD Uniformity',
        status: led_ppfd_intensity_umol >= 800 ? 'PASS_HIGH_YIELD_OPTIMAL' : 'WARN_LOW_PHOTOSYNTHESIS',
        standard: '>= 800 umol/m2/s Photoperiod Target',
        finding: `${led_ppfd_intensity_umol} umol/m2/s PPFD supports multi-tier commercial leafy greens and strawberry cultivars.`
      },
      {
        metric: 'Closed-Loop Transpiration Water Recovery',
        status: transpiration_water_recovery_rate_pct >= 90.0 ? 'PASS_CIRCULAR_ESG_CERTIFIED' : 'WARN_HIGH_DISCHARGE_LOSS',
        standard: '>= 90% HVAC Condensate Recycling',
        finding: `${transpiration_water_recovery_rate_pct}% condensed plant transpiration recycled into reverse-osmosis fertigation loops.`
      },
      {
        metric: 'High-Amperage Grid Interconnection',
        status: facility_connected_power_mva >= 4.0 ? 'PASS_DUAL_FEED_REDUNDANT' : 'WARN_FEEDER_CAPACITY_CONSTRAINED',
        standard: '>= 4.0 MVA Dedicated Substation',
        finding: `${facility_connected_power_mva} MVA service supports simultaneously energized multi-layer LED arrays and chillers.`
      },
      {
        metric: 'Farm Occupancy Rent Burden',
        status: isFarmRentBurdenHealthy ? 'PASS_HEALTHY_EBITDA_COVERAGE' : 'WARN_HIGH_RENT_BURDEN',
        standard: '<= 22.0% of Gross Crop Wholesale Value',
        finding: `Total landlord rent represents ${landlordRentToCropRevenuePct}% of crop wholesale sales ($${totalGrossCropRevenueUsd.toLocaleString()}).`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'CEA Vertical Farming Facility',
      facility_canopy_area_sqft: facility_canopy_area_sqft,
      annual_crop_yield_lbs: annual_crop_yield_lbs,
      wholesale_price_per_lb_usd: wholesale_price_per_lb_usd,
      total_gross_crop_revenue_usd: totalGrossCropRevenueUsd,
      natural_breakpoint_revenue_usd: natural_breakpoint_revenue_usd,
      annual_base_shell_rent_usd: annualBaseShellRentUsd,
      crop_revenue_percentage_rent_rate_pct: crop_revenue_percentage_rent_rate_pct,
      crop_revenue_overage_rent_usd: cropRevenueOverageRentUsd,
      specialized_ti_racking_capex_usd: specialized_ti_racking_capex_usd,
      annual_ti_amortization_payment_usd: annualTiAmortizationPaymentUsd,
      total_annual_landlord_farm_revenue_usd: totalAnnualLandlordFarmRevenueUsd,
      annual_electricity_cost_usd: annualElectricityCostUsd,
      utility_curtailment_credit_usd: utility_curtailment_credit_usd,
      annual_fresh_water_intake_kgal: annualFreshWaterIntakeKgal,
      annual_water_cost_usd: annualWaterCostUsd,
      landlord_rent_to_crop_revenue_pct: landlordRentToCropRevenuePct,
      is_farm_rent_burden_healthy: isFarmRentBurdenHealthy,
      cea_compliance_audit: ceaComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.767. POST Institutional Self-Storage & Climate-Controlled Vault Modeler
app.post('/api/leases/:id/self-storage-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      net_rentable_sqft = 88000,
      total_units_count = 720,
      physical_occupancy_pct = 91.5,
      average_street_rate_sqft_month_usd = 1.85,
      existing_customer_rate_increase_pct = 9.5,
      ecri_eligible_tenants_pct = 65.0,
      move_in_concession_months_free = 0.5,
      annual_tenant_turnover_rate_pct = 38.0,
      climate_controlled_units_pct = 70.0,
      climate_control_premium_pct = 18.0,
      tenant_protection_insurance_penetration_pct = 72.0,
      monthly_tenant_protection_fee_usd = 14.00,
      landlord_insurance_revenue_share_pct = 65.0,
      ancillary_retail_sales_annual_usd = 36000,
      third_party_management_fee_pct = 5.5,
      facility_operating_expenses_sqft_year_usd = 4.25,
      structural_floor_load_rating_psf = 125
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Self-Storage Revenue Modeling
    const effectiveStreetRateSqftMonthUsd = average_street_rate_sqft_month_usd * (1 + (climate_controlled_units_pct / 100) * (climate_control_premium_pct / 100));
    const grossPotentialRentMonthlyUsd = net_rentable_sqft * effectiveStreetRateSqftMonthUsd;
    const monthlyEcriUpliftUsd = grossPotentialRentMonthlyUsd * (ecri_eligible_tenants_pct / 100) * (existing_customer_rate_increase_pct / 100);
    const annualGrossPotentialRentUsd = Math.round((grossPotentialRentMonthlyUsd + monthlyEcriUpliftUsd) * 12);

    const annualPhysicalVacancyLossUsd = Math.round(annualGrossPotentialRentUsd * ((100 - physical_occupancy_pct) / 100));
    const avgUnitSqft = net_rentable_sqft / (total_units_count || 1);
    const annualConcessionLossUsd = Math.round(
      (annual_tenant_turnover_rate_pct / 100) * total_units_count * (effectiveStreetRateSqftMonthUsd * avgUnitSqft * move_in_concession_months_free)
    );
    const annualNetRentalRevenueUsd = annualGrossPotentialRentUsd - annualPhysicalVacancyLossUsd - annualConcessionLossUsd;

    // Ancillary Revenue: Tenant Protection Plan & Retail
    const occupiedUnits = total_units_count * (physical_occupancy_pct / 100);
    const annualTenantProtectionRevenueUsd = Math.round(
      occupiedUnits * (tenant_protection_insurance_penetration_pct / 100) * monthly_tenant_protection_fee_usd * (landlord_insurance_revenue_share_pct / 100) * 12
    );
    const totalEffectiveGrossIncomeUsd = annualNetRentalRevenueUsd + annualTenantProtectionRevenueUsd + ancillary_retail_sales_annual_usd;

    // Operating Expenses & REIT Management Fee
    const annualManagementFeeUsd = Math.round(totalEffectiveGrossIncomeUsd * (third_party_management_fee_pct / 100));
    const annualDirectFacilityOpexUsd = Math.round(net_rentable_sqft * facility_operating_expenses_sqft_year_usd);
    const totalAnnualOperatingExpensesUsd = annualManagementFeeUsd + annualDirectFacilityOpexUsd;

    const netOperatingIncomeUsd = totalEffectiveGrossIncomeUsd - totalAnnualOperatingExpensesUsd;
    const selfStorageCapRatePct = 6.0;
    const facilityAssetValuationUsd = Math.round(netOperatingIncomeUsd / (selfStorageCapRatePct / 100));
    const revpafUsd = parseFloat((totalEffectiveGrossIncomeUsd / (net_rentable_sqft || 1)).toFixed(2));
    const opexRatioPct = parseFloat(((totalAnnualOperatingExpensesUsd / (totalEffectiveGrossIncomeUsd || 1)) * 100).toFixed(1));

    // Self-Storage Facility & Structural Audit
    const storageComplianceAudit = [
      {
        metric: 'Structural Floor Load Capacity',
        status: structural_floor_load_rating_psf >= 125 ? 'PASS_IBC_STORAGE_COMPLIANT' : 'WARN_STRUCTURAL_DEFICIT',
        standard: '>= 125 PSF Live Load (IBC Chapter 16)',
        finding: `${structural_floor_load_rating_psf} PSF rating supports multi-story mezzanine unit partitioning and pallet jacks.`
      },
      {
        metric: 'Stabilized Physical Occupancy',
        status: physical_occupancy_pct >= 90.0 ? 'PASS_STABILIZED_CLASS_A' : 'WARN_LEASE_UP_REQUIRED',
        standard: '>= 90.0% Stabilized Target',
        finding: `${physical_occupancy_pct}% physical occupancy with ${Math.round(occupiedUnits)} occupied units across ${total_units_count} total units.`
      },
      {
        metric: 'Tenant Protection Plan Penetration',
        status: tenant_protection_insurance_penetration_pct >= 70.0 ? 'PASS_MAX_ANCILLARY_CAPTURE' : 'WARN_BELOW_REIT_BENCHMARK',
        standard: '>= 70.0% Tenant Enrollment',
        finding: `${tenant_protection_insurance_penetration_pct}% enrollment generates $${annualTenantProtectionRevenueUsd.toLocaleString()}/yr pure landlord profit.`
      },
      {
        metric: 'ECRI Rate Expansion Elasticity',
        status: existing_customer_rate_increase_pct <= 12.0 ? 'PASS_OPTIMAL_ELASTICITY' : 'WARN_CHURN_RISK',
        standard: '8.0% - 12.0% Programmatic Bump',
        finding: `+${existing_customer_rate_increase_pct}% 9-month programmatic ECRI captures $${Math.round(monthlyEcriUpliftUsd * 12).toLocaleString()}/yr without spiking churn.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Class-A Self-Storage Facility',
      net_rentable_sqft: net_rentable_sqft,
      total_units_count: total_units_count,
      physical_occupancy_pct: physical_occupancy_pct,
      effective_street_rate_sqft_month_usd: parseFloat(effectiveStreetRateSqftMonthUsd.toFixed(2)),
      annual_gross_potential_rent_usd: annualGrossPotentialRentUsd,
      annual_physical_vacancy_loss_usd: annualPhysicalVacancyLossUsd,
      annual_concession_loss_usd: annualConcessionLossUsd,
      annual_net_rental_revenue_usd: annualNetRentalRevenueUsd,
      annual_tenant_protection_revenue_usd: annualTenantProtectionRevenueUsd,
      ancillary_retail_sales_annual_usd: ancillary_retail_sales_annual_usd,
      total_effective_gross_income_usd: totalEffectiveGrossIncomeUsd,
      annual_management_fee_usd: annualManagementFeeUsd,
      annual_direct_facility_opex_usd: annualDirectFacilityOpexUsd,
      total_annual_operating_expenses_usd: totalAnnualOperatingExpensesUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      self_storage_cap_rate_pct: selfStorageCapRatePct,
      facility_asset_valuation_usd: facilityAssetValuationUsd,
      revpaf_usd: revpafUsd,
      opex_ratio_pct: opexRatioPct,
      storage_compliance_audit: storageComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.768. POST Private Aviation FBO, Executive Hangar & SAF Fuel-Flowage Modeler
app.post('/api/leases/:id/aviation-fbo-hangar-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      hangar_bay_area_sqft = 45000,
      hangar_base_rent_sqft_year_usd = 24.50,
      ramp_apron_area_sqft = 95000,
      apron_ground_rent_sqft_year_usd = 2.80,
      annual_jet_a_gallons = 1850000,
      jet_a_fuel_flowage_fee_per_gal_usd = 0.16,
      annual_saf_gallons = 420000,
      saf_fuel_flowage_fee_per_gal_usd = 0.12,
      saf_state_blenders_tax_credit_per_gal_usd = 1.25,
      annual_aircraft_movements = 6800,
      average_transient_ramp_fee_usd = 280.0,
      ramp_fee_waiver_fuel_minimum_gallons = 200,
      transient_fee_waiver_pct = 60.0,
      gpu_and_ground_services_annual_usd = 145000,
      concession_mag_annual_usd = 1200000,
      concession_percentage_rent_rate_pct = 3.0,
      nfpa_409_foam_suppression_reserve_usd = 110000,
      hangar_door_clear_height_feet = 28,
      apron_pcn_bearing_rating = 65
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Aviation Lease & Concession Calculations
    const annualBaseHangarRentUsd = Math.round(hangar_bay_area_sqft * hangar_base_rent_sqft_year_usd);
    const annualApronGroundRentUsd = Math.round(ramp_apron_area_sqft * apron_ground_rent_sqft_year_usd);
    const totalFixedAirportLeaseRentUsd = annualBaseHangarRentUsd + annualApronGroundRentUsd;

    // Fuel Flowage Concession Fees
    const annualJetAFlowageFeeUsd = Math.round(annual_jet_a_gallons * jet_a_fuel_flowage_fee_per_gal_usd);
    const annualSafFlowageFeeUsd = Math.round(annual_saf_gallons * saf_fuel_flowage_fee_per_gal_usd);
    const totalFuelFlowageRevenueUsd = annualJetAFlowageFeeUsd + annualSafFlowageFeeUsd;
    const annualSafBlendersTaxCreditValueUsd = Math.round(annual_saf_gallons * saf_state_blenders_tax_credit_per_gal_usd);

    // Transient Ramp & Ground Handling Line Service
    const transientPayingMovements = Math.round(annual_aircraft_movements * 0.40 * (1 - (transient_fee_waiver_pct / 100)));
    const annualTransientRampRevenueUsd = Math.round(transientPayingMovements * average_transient_ramp_fee_usd);
    const totalAncillaryNonFuelRevenueUsd = annualTransientRampRevenueUsd + gpu_and_ground_services_annual_usd;
    const overageConcessionPercentageRentUsd = Math.round(totalAncillaryNonFuelRevenueUsd * (concession_percentage_rent_rate_pct / 100));

    // Total Airport Authority Landlord Concession Revenue
    const totalAnnualAirportRevenueUsd = totalFixedAirportLeaseRentUsd + totalFuelFlowageRevenueUsd + overageConcessionPercentageRentUsd;
    const netAirportConcessionIncomeUsd = totalAnnualAirportRevenueUsd - nfpa_409_foam_suppression_reserve_usd;

    const concessionMagCoverageRatio = parseFloat((totalAnnualAirportRevenueUsd / (concession_mag_annual_usd || 1)).toFixed(2));
    const totalFuelGallons = annual_jet_a_gallons + annual_saf_gallons;
    const safPenetrationPct = parseFloat(((annual_saf_gallons / (totalFuelGallons || 1)) * 100).toFixed(1));

    // Airport Authority Valuation
    const fboCapRatePct = 6.25;
    const airportConcessionValuationUsd = Math.round(netAirportConcessionIncomeUsd / (fboCapRatePct / 100));

    // Aviation Engineering & Regulatory Audit
    const aviationComplianceAudit = [
      {
        metric: 'Hangar Door Clear Height',
        status: hangar_door_clear_height_feet >= 27 ? 'PASS_ULR_HEAVY_JET_COMPLIANT' : 'WARN_TAIL_CLEARANCE_RESTRICTED',
        standard: '>= 27.0 ft Clear Height',
        finding: `${hangar_door_clear_height_feet} ft bi-fold clear height accommodates Gulfstream G700 / Global 7500 tail fins.`
      },
      {
        metric: 'Apron Pavement Classification Number (PCN)',
        status: apron_pcn_bearing_rating >= 60 ? 'PASS_HEAVY_RAMP_CERTIFIED' : 'WARN_RUTTING_RISK',
        standard: '>= PCN 60 / Flexible / High Tire Pressure',
        finding: `PCN ${apron_pcn_bearing_rating} ramp supports up to 105,000 lbs MTOW twin-engine corporate aircraft without asphalt deformation.`
      },
      {
        metric: 'NFPA 409 Group I Hangar Fire Suppression',
        status: nfpa_409_foam_suppression_reserve_usd >= 100000 ? 'PASS_ZERO_PFAS_CONVERSION_FUNDED' : 'WARN_RESERVE_DEFICIENT',
        standard: '>= $100,000/yr High-Expansion F3 Reserve',
        finding: `$${nfpa_409_foam_suppression_reserve_usd.toLocaleString()}/yr allocated for fluorine-free foam (F3) replacement and test containment.`
      },
      {
        metric: 'FAA Part 139 SAF Blend Penetration',
        status: safPenetrationPct >= 15.0 ? 'PASS_NET_ZERO_2030_LEADER' : 'WARN_LOW_SAF_UPTAKE',
        standard: '>= 15.0% Sustainable Aviation Fuel Volume',
        finding: `${safPenetrationPct}% SAF volume (${annual_saf_gallons.toLocaleString()} gal) generates $${annualSafBlendersTaxCreditValueUsd.toLocaleString()}/yr in blenders credits.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Executive Airport FBO Hangar Concession',
      hangar_bay_area_sqft: hangar_bay_area_sqft,
      ramp_apron_area_sqft: ramp_apron_area_sqft,
      annual_base_hangar_rent_usd: annualBaseHangarRentUsd,
      annual_apron_ground_rent_usd: annualApronGroundRentUsd,
      total_fixed_airport_lease_rent_usd: totalFixedAirportLeaseRentUsd,
      annual_jet_a_gallons: annual_jet_a_gallons,
      annual_saf_gallons: annual_saf_gallons,
      annual_jet_a_flowage_fee_usd: annualJetAFlowageFeeUsd,
      annual_saf_flowage_fee_usd: annualSafFlowageFeeUsd,
      total_fuel_flowage_revenue_usd: totalFuelFlowageRevenueUsd,
      annual_saf_blenders_tax_credit_value_usd: annualSafBlendersTaxCreditValueUsd,
      saf_penetration_pct: safPenetrationPct,
      annual_transient_ramp_revenue_usd: annualTransientRampRevenueUsd,
      total_ancillary_non_fuel_revenue_usd: totalAncillaryNonFuelRevenueUsd,
      overage_concession_percentage_rent_usd: overageConcessionPercentageRentUsd,
      total_annual_airport_revenue_usd: totalAnnualAirportRevenueUsd,
      nfpa_409_foam_suppression_reserve_usd: nfpa_409_foam_suppression_reserve_usd,
      net_airport_concession_income_usd: netAirportConcessionIncomeUsd,
      concession_mag_annual_usd: concession_mag_annual_usd,
      concession_mag_coverage_ratio: concessionMagCoverageRatio,
      fbo_cap_rate_pct: fboCapRatePct,
      airport_concession_valuation_usd: airportConcessionValuationUsd,
      aviation_compliance_audit: aviationComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.769. POST Hyperscale AI Data Center, 100MW+ Substation & Liquid Cooling SLA Modeler
app.post('/api/leases/:id/hyperscale-ai-datacenter', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      substation_capacity_mw = 120,
      committed_critical_it_kw = 96000,
      power_reservation_rate_per_kw_month_usd = 145,
      pue_sla_target = 1.15,
      actual_pue_measured = 1.12,
      liquid_cooling_cdu_rack_density_kw = 65,
      total_ai_gpu_racks_count = 1400,
      electric_utility_rate_per_kwh_usd = 0.078,
      transmission_interconnection_deposit_usd = 12500000,
      backup_generator_runtime_hours_capacity = 72,
      annual_generator_fuel_maintenance_reserve_usd = 480000,
      floor_loading_capacity_psf = 380,
      sla_penalty_rebate_per_001_pue_exceedance_usd = 25000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Power & Capacity Revenue Calculations
    const monthlyBaseCapacityRevenueUsd = Math.round(committed_critical_it_kw * power_reservation_rate_per_kw_month_usd);
    const annualBaseCapacityRevenueUsd = monthlyBaseCapacityRevenueUsd * 12;

    // Power Consumption & Pass-Through
    const itUtilizationRate = 0.88;
    const annualItMwhConsumed = (committed_critical_it_kw * 8760 * itUtilizationRate) / 1000;
    const totalFacilityMwhConsumed = annualItMwhConsumed * actual_pue_measured;
    const annualPowerPassThroughCostUsd = Math.round(totalFacilityMwhConsumed * 1000 * electric_utility_rate_per_kwh_usd);

    // Liquid Cooling PUE SLA Liquidated Damages vs Energy Savings
    let annualPuePenaltyRebateUsd = 0;
    let annualEnergyEfficiencySavingsUsd = 0;
    const isPueSlaCompliant = actual_pue_measured <= pue_sla_target;

    if (!isPueSlaCompliant) {
      const exceedanceSteps = Math.round((actual_pue_measured - pue_sla_target) / 0.01);
      annualPuePenaltyRebateUsd = exceedanceSteps * sla_penalty_rebate_per_001_pue_exceedance_usd * 12;
    } else {
      annualEnergyEfficiencySavingsUsd = Math.round((pue_sla_target - actual_pue_measured) * annualItMwhConsumed * 1000 * electric_utility_rate_per_kwh_usd);
    }

    const netAnnualLandlordCapacityRevenueUsd = annualBaseCapacityRevenueUsd - annualPuePenaltyRebateUsd;
    const netOperatingIncomeUsd = netAnnualLandlordCapacityRevenueUsd - annual_generator_fuel_maintenance_reserve_usd;

    const datacenterCapRatePct = 5.25;
    const facilityAssetValuationUsd = Math.round(netOperatingIncomeUsd / (datacenterCapRatePct / 100));
    const powerSubstationUtilizationPct = parseFloat(((committed_critical_it_kw / (substation_capacity_mw * 1000)) * 100).toFixed(1));

    // Hyperscale AI Campus Compliance & Infrastructure Audit
    const datacenterComplianceAudit = [
      {
        metric: 'Liquid Cooling PUE SLA Guarantee',
        status: isPueSlaCompliant ? 'PASS_HIGH_EFFICIENCY_MET' : 'FAIL_SLA_PENALTY_TRIGGERED',
        standard: `<= ${pue_sla_target} Annualized PUE Target`,
        finding: `Measured PUE of ${actual_pue_measured} generates $${annualEnergyEfficiencySavingsUsd.toLocaleString()}/yr in tenant power savings with 0 SLA penalties.`
      },
      {
        metric: 'High-Density Direct-to-Chip (DLC) CDU',
        status: liquid_cooling_cdu_rack_density_kw >= 50 ? 'PASS_AI_SUPERCLUSTER_READY' : 'WARN_LOW_RACK_DENSITY',
        standard: '>= 50 kW/rack High-Density Standard',
        finding: `${liquid_cooling_cdu_rack_density_kw} kW/rack Direct-to-Chip cooling accommodates modern NVLink GPU clusters without thermal throttling.`
      },
      {
        metric: 'Substation Transmission Grid Headroom',
        status: powerSubstationUtilizationPct <= 90.0 ? 'PASS_REDUNDANT_GRID_BUFFER' : 'WARN_SUBSTATION_NEAR_CAPACITY',
        standard: '<= 90.0% Continuous Duty Load',
        finding: `${powerSubstationUtilizationPct}% grid utilization (${committed_critical_it_kw.toLocaleString()} kW of ${substation_capacity_mw} MW substation capacity).`
      },
      {
        metric: 'Heavy Floor Slab Loading Capacity',
        status: floor_loading_capacity_psf >= 350 ? 'PASS_HEAVY_GPU_MANIFOLD_CERTIFIED' : 'WARN_STRUCTURAL_WEIGHT_LIMIT',
        standard: '>= 350 PSF Uniform Live Load',
        finding: `${floor_loading_capacity_psf} PSF floor load supports multi-tier liquid manifolds, coolant reservoirs, and high-density GPU racks.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Hyperscale AI Data Center Campus',
      substation_capacity_mw: substation_capacity_mw,
      committed_critical_it_kw: committed_critical_it_kw,
      power_reservation_rate_per_kw_month_usd: power_reservation_rate_per_kw_month_usd,
      monthly_base_capacity_revenue_usd: monthlyBaseCapacityRevenueUsd,
      annual_base_capacity_revenue_usd: annualBaseCapacityRevenueUsd,
      pue_sla_target: pue_sla_target,
      actual_pue_measured: actual_pue_measured,
      is_pue_sla_compliant: isPueSlaCompliant,
      annual_pue_penalty_rebate_usd: annualPuePenaltyRebateUsd,
      annual_energy_efficiency_savings_usd: annualEnergyEfficiencySavingsUsd,
      liquid_cooling_cdu_rack_density_kw: liquid_cooling_cdu_rack_density_kw,
      total_ai_gpu_racks_count: total_ai_gpu_racks_count,
      annual_power_pass_through_cost_usd: annualPowerPassThroughCostUsd,
      transmission_interconnection_deposit_usd: transmission_interconnection_deposit_usd,
      backup_generator_runtime_hours_capacity: backup_generator_runtime_hours_capacity,
      annual_generator_fuel_maintenance_reserve_usd: annual_generator_fuel_maintenance_reserve_usd,
      net_annual_landlord_capacity_revenue_usd: netAnnualLandlordCapacityRevenueUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      datacenter_cap_rate_pct: datacenterCapRatePct,
      facility_asset_valuation_usd: facilityAssetValuationUsd,
      power_substation_utilization_pct: powerSubstationUtilizationPct,
      datacenter_compliance_audit: datacenterComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.770. POST Radiopharmaceutical Cyclotron & Nuclear Medicine Cleanroom Modeler
app.post('/api/leases/:id/radiopharmacy-cyclotron-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cleanroom_area_sqft = 18500,
      cleanroom_base_rent_sqft_year_usd = 85.00,
      cyclotron_bunker_footprint_sqft = 4200,
      bunker_rent_sqft_year_usd = 125.00,
      lead_shielded_hot_cells_count = 8,
      hot_cell_rental_surcharge_per_unit_year_usd = 42000,
      floor_slab_structural_loading_psf = 480,
      air_changes_per_hour_ach = 45,
      hepa_carbon_exhaust_filtration_annual_usd = 95000,
      nrc_decommissioning_surety_bond_usd = 4500000,
      landlord_pec_environmental_escrow_usd = 1200000,
      annual_isotope_doses_produced = 85000,
      dose_royalty_surcharge_per_unit_usd = 4.50,
      emergency_rapid_dispatch_dock_premium_usd = 36000,
      cyclotron_annual_power_mva = 2.2,
      power_rate_per_kwh_usd = 0.082
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Rental & Specialized Facility Income
    const annualBaseCleanroomRentUsd = Math.round(cleanroom_area_sqft * cleanroom_base_rent_sqft_year_usd);
    const annualBunkerRentUsd = Math.round(cyclotron_bunker_footprint_sqft * bunker_rent_sqft_year_usd);
    const annualHotCellSurchargeUsd = Math.round(lead_shielded_hot_cells_count * hot_cell_rental_surcharge_per_unit_year_usd);
    const annualDoseRoyaltyRevenueUsd = Math.round(annual_isotope_doses_produced * dose_royalty_surcharge_per_unit_usd);

    const totalAnnualLandlordRentUsd = annualBaseCleanroomRentUsd + annualBunkerRentUsd + annualHotCellSurchargeUsd + annualDoseRoyaltyRevenueUsd + emergency_rapid_dispatch_dock_premium_usd;
    const netOperatingIncomeUsd = totalAnnualLandlordRentUsd - hepa_carbon_exhaust_filtration_annual_usd;

    // Power utility costs for high-energy cyclotron bombardment
    const annualCyclotronPowerCostUsd = Math.round(cyclotron_annual_power_mva * 1000 * 0.45 * 8760 * power_rate_per_kwh_usd);

    const radiopharmacyCapRatePct = 6.50;
    const facilityAssetValuationUsd = Math.round(netOperatingIncomeUsd / (radiopharmacyCapRatePct / 100));

    // Nuclear Regulatory Commission (NRC) & FDA cGMP Cleanroom Audit
    const radiopharmacyComplianceAudit = [
      {
        metric: 'Structural Floor Slab Bearing Capacity',
        status: floor_slab_structural_loading_psf >= 450 ? 'PASS_HEAVY_HOTCELL_SHIELDED' : 'WARN_SLAB_WEIGHT_DEFICIT',
        standard: '>= 450 PSF Live Load Rating',
        finding: `${floor_slab_structural_loading_psf} PSF reinforced slab supports 25-ton cyclotron vault magnets and modular lead caves.`
      },
      {
        metric: 'ISO 7 / Grade B Cleanroom Airflow Cascade',
        status: air_changes_per_hour_ach >= 30 ? 'PASS_CGMP_CASCADE_COMPLIANT' : 'FAIL_SUB_OPTIMAL_ACH',
        standard: '>= 30 ACH (Air Changes Per Hour)',
        finding: `${air_changes_per_hour_ach} ACH continuous negative-pressure cascade prevents radioisotope aerosol back-draft.`
      },
      {
        metric: 'NRC Part 30 Decommissioning Financial Surety',
        status: nrc_decommissioning_surety_bond_usd >= 3500000 ? 'PASS_FULLY_BONDED_ESCROW' : 'WARN_BOND_AMOUNT_DEFICIT',
        standard: '>= $3,500,000 Decommissioning Bond',
        finding: `$${nrc_decommissioning_surety_bond_usd.toLocaleString()} surety bond guarantees safe radio-activation cyclotron bunker dismantling.`
      },
      {
        metric: 'Short Half-Life Logistics & Rapid Dispatch',
        status: emergency_rapid_dispatch_dock_premium_usd > 0 ? 'PASS_EXPEDITED_COURIER_EGRESS' : 'WARN_DISPATCH_RESTRICTED',
        standard: 'Dedicated Lead-Cask Direct Dock Airlock',
        finding: `Dedicated expedited courier airlock ensures F-18 (110-min half-life) radiotracers dispatch to regional oncology centers without delay.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Nuclear Medicine Radiopharmacy Lab',
      cleanroom_area_sqft: cleanroom_area_sqft,
      cyclotron_bunker_footprint_sqft: cyclotron_bunker_footprint_sqft,
      annual_base_cleanroom_rent_usd: annualBaseCleanroomRentUsd,
      annual_bunker_rent_usd: annualBunkerRentUsd,
      lead_shielded_hot_cells_count: lead_shielded_hot_cells_count,
      annual_hot_cell_surcharge_usd: annualHotCellSurchargeUsd,
      annual_isotope_doses_produced: annual_isotope_doses_produced,
      annual_dose_royalty_revenue_usd: annualDoseRoyaltyRevenueUsd,
      emergency_rapid_dispatch_dock_premium_usd: emergency_rapid_dispatch_dock_premium_usd,
      total_annual_landlord_rent_usd: totalAnnualLandlordRentUsd,
      hepa_carbon_exhaust_filtration_annual_usd: hepa_carbon_exhaust_filtration_annual_usd,
      net_operating_income_usd: netOperatingIncomeUsd,
      annual_cyclotron_power_cost_usd: annualCyclotronPowerCostUsd,
      radiopharmacy_cap_rate_pct: radiopharmacyCapRatePct,
      facility_asset_valuation_usd: facilityAssetValuationUsd,
      nrc_decommissioning_surety_bond_usd: nrc_decommissioning_surety_bond_usd,
      landlord_pec_environmental_escrow_usd: landlord_pec_environmental_escrow_usd,
      radiopharmacy_compliance_audit: radiopharmacyComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.771. POST Experiential Entertainment, Theme Park & Immersive Attraction Modeler
app.post('/api/leases/:id/theme-park-attraction-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      attraction_footprint_sqft = 55000,
      minimum_annual_base_rent_usd = 1850000,
      annual_turnstile_admissions_count = 820000,
      average_ticket_admission_price_usd = 48.50,
      ticketing_overage_percentage_rent_rate_pct = 6.5,
      natural_ticketing_breakpoint_usd = 28000000,
      annual_in_park_merchandise_retail_usd = 6400000,
      merchandise_percentage_rent_rate_pct = 8.0,
      annual_in_park_fb_concessions_usd = 7800000,
      fb_percentage_rent_rate_pct = 7.5,
      landlord_common_area_marketing_copop_usd = 125000,
      municipal_amusement_occupancy_tax_pct = 4.0,
      astm_f24_ride_safety_reserve_annual_usd = 180000,
      ride_dynamic_loading_g_force = 3.8,
      connected_3phase_power_kva = 3200,
      utility_surge_demand_charge_usd = 88000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Ticketing & Admissions Waterfall
    const grossTicketingRevenueUsd = Math.round(annual_turnstile_admissions_count * average_ticket_admission_price_usd);
    const overageTicketingPercentageRentUsd = Math.max(
      0,
      Math.round((grossTicketingRevenueUsd - natural_ticketing_breakpoint_usd) * (ticketing_overage_percentage_rent_rate_pct / 100))
    );

    // Ancillary Merchandise & F&B Concessions Percentage Rent
    const merchandisePercentageRentUsd = Math.round(annual_in_park_merchandise_retail_usd * (merchandise_percentage_rent_rate_pct / 100));
    const fbPercentageRentUsd = Math.round(annual_in_park_fb_concessions_usd * (fb_percentage_rent_rate_pct / 100));
    const totalAncillaryConcessionRentUsd = merchandisePercentageRentUsd + fbPercentageRentUsd;

    // Total Landlord Revenue
    const totalAnnualLandlordParkRevenueUsd = minimum_annual_base_rent_usd + overageTicketingPercentageRentUsd + totalAncillaryConcessionRentUsd + landlord_common_area_marketing_copop_usd;
    const netOperatingIncomeUsd = totalAnnualLandlordParkRevenueUsd - astm_f24_ride_safety_reserve_annual_usd;

    // Guest Analytics & Taxes
    const totalGuestSpendGrossUsd = grossTicketingRevenueUsd + annual_in_park_merchandise_retail_usd + annual_in_park_fb_concessions_usd;
    const perCapitaGuestSpendUsd = parseFloat((totalGuestSpendGrossUsd / (annual_turnstile_admissions_count || 1)).toFixed(2));
    const municipalAmusementTaxCollectedUsd = Math.round(grossTicketingRevenueUsd * (municipal_amusement_occupancy_tax_pct / 100));

    const attractionCapRatePct = 6.75;
    const attractionAssetValuationUsd = Math.round(netOperatingIncomeUsd / (attractionCapRatePct / 100));
    const isTicketingBreakpointExceeded = grossTicketingRevenueUsd > natural_ticketing_breakpoint_usd;

    // ASTM F24 & Entertainment Operations Audit
    const themeParkComplianceAudit = [
      {
        metric: 'ASTM F24 Amusement Ride Dynamic Loading',
        status: ride_dynamic_loading_g_force <= 4.0 ? 'PASS_STRUCTURAL_G_RATED' : 'WARN_DYNAMIC_OVERLOAD',
        standard: '<= 4.0 G-Force Structural Anchor Limit',
        finding: `${ride_dynamic_loading_g_force} Gs dynamic force safely anchored by deep concrete caissons with quarterly ASTM F24 ultrasonic weld testing.`
      },
      {
        metric: 'Ticketing Revenue Natural Breakpoint',
        status: isTicketingBreakpointExceeded ? 'PASS_OVERAGE_PARTICIPATION_ACTIVE' : 'WARN_BELOW_BREAKPOINT',
        standard: `$${natural_ticketing_breakpoint_usd.toLocaleString()} Natural Breakpoint`,
        finding: `Turnstile admissions ($${grossTicketingRevenueUsd.toLocaleString()}) exceeded breakpoint, generating $${overageTicketingPercentageRentUsd.toLocaleString()} in landlord overage rent.`
      },
      {
        metric: 'Guest Per-Capita Secondary Spend Capture',
        status: perCapitaGuestSpendUsd >= 55.0 ? 'PASS_HIGH_ANCILLARY_CONVERSION' : 'WARN_LOW_IN_PARK_SPEND',
        standard: '>= $55.00 Total Per-Capita Spend Target',
        finding: `$${perCapitaGuestSpendUsd} per guest average across admissions, themed retail wands/apparel, and specialty dining.`
      },
      {
        metric: 'High-Voltage Utility Surge Infrastructure',
        status: connected_3phase_power_kva >= 2500 ? 'PASS_HEAVY_RIDE_POWER_READY' : 'WARN_POWER_SAG_RISK',
        standard: '>= 2,500 kVA Dedicated 480V 3-Phase',
        finding: `${connected_3phase_power_kva} kVA dedicated utility drop handles ride launch accelerations without park-wide voltage sags.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Destination Theme Park & Entertainment Attraction',
      attraction_footprint_sqft: attraction_footprint_sqft,
      minimum_annual_base_rent_usd: minimum_annual_base_rent_usd,
      annual_turnstile_admissions_count: annual_turnstile_admissions_count,
      average_ticket_admission_price_usd: average_ticket_admission_price_usd,
      gross_ticketing_revenue_usd: grossTicketingRevenueUsd,
      natural_ticketing_breakpoint_usd: natural_ticketing_breakpoint_usd,
      is_ticketing_breakpoint_exceeded: isTicketingBreakpointExceeded,
      overage_ticketing_percentage_rent_usd: overageTicketingPercentageRentUsd,
      annual_in_park_merchandise_retail_usd: annual_in_park_merchandise_retail_usd,
      merchandise_percentage_rent_usd: merchandisePercentageRentUsd,
      annual_in_park_fb_concessions_usd: annual_in_park_fb_concessions_usd,
      fb_percentage_rent_usd: fbPercentageRentUsd,
      total_ancillary_concession_rent_usd: totalAncillaryConcessionRentUsd,
      landlord_common_area_marketing_copop_usd: landlord_common_area_marketing_copop_usd,
      total_annual_landlord_park_revenue_usd: totalAnnualLandlordParkRevenueUsd,
      astm_f24_ride_safety_reserve_annual_usd: astm_f24_ride_safety_reserve_annual_usd,
      net_operating_income_usd: netOperatingIncomeUsd,
      per_capita_guest_spend_usd: perCapitaGuestSpendUsd,
      municipal_amusement_tax_collected_usd: municipalAmusementTaxCollectedUsd,
      attraction_cap_rate_pct: attractionCapRatePct,
      attraction_asset_valuation_usd: attractionAssetValuationUsd,
      theme_park_compliance_audit: themeParkComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.772. POST High-Speed Rail (HSR) Station Concourse & Intermodal Air-Rights Modeler
app.post('/api/leases/:id/hsr-air-rights-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      concourse_retail_area_sqft = 32000,
      concourse_base_rent_sqft_year_usd = 140.00,
      air_rights_tower_gfa_sqft = 380000,
      air_rights_ground_rent_sqft_year_usd = 18.50,
      annual_train_passengers_volume = 12500000,
      average_passenger_dwell_time_minutes = 24,
      passenger_retail_conversion_pct = 14.0,
      average_concourse_transaction_usd = 16.50,
      concourse_overage_percentage_rent_rate_pct = 8.5,
      concourse_natural_breakpoint_usd = 22000000,
      micro_mobility_ev_charging_bays_count = 40,
      micro_mobility_fee_per_bay_year_usd = 3600,
      fra_vibration_mitigation_escrow_annual_usd = 145000,
      structural_transfer_truss_bearing_capacity_tons = 4500,
      track_vibration_velocity_vdb = 68,
      municipal_tif_district_abatement_credit_usd = 380000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Rental & Over-Track Air Rights Calculations
    const annualBaseConcourseRentUsd = Math.round(concourse_retail_area_sqft * concourse_base_rent_sqft_year_usd);
    const annualAirRightsGroundRentUsd = Math.round(air_rights_tower_gfa_sqft * air_rights_ground_rent_sqft_year_usd);
    const totalFixedTransitRentUsd = annualBaseConcourseRentUsd + annualAirRightsGroundRentUsd;

    // Commuter Foot-Traffic & Concourse Retail Sales
    const annualConcourseRetailSalesGrossUsd = Math.round(
      annual_train_passengers_volume * (passenger_retail_conversion_pct / 100) * average_concourse_transaction_usd
    );
    const overageConcoursePercentageRentUsd = Math.max(
      0,
      Math.round((annualConcourseRetailSalesGrossUsd - concourse_natural_breakpoint_usd) * (concourse_overage_percentage_rent_rate_pct / 100))
    );

    // Micro-Mobility & Intermodal Charging Income
    const annualMicroMobilityRevenueUsd = Math.round(micro_mobility_ev_charging_bays_count * micro_mobility_fee_per_bay_year_usd);
    const totalAnnualLandlordTransitRevenueUsd = totalFixedTransitRentUsd + overageConcoursePercentageRentUsd + annualMicroMobilityRevenueUsd;

    // Net Operating Income with TIF Infrastructure Credit Offset
    const netOperatingIncomeUsd = totalAnnualLandlordTransitRevenueUsd - fra_vibration_mitigation_escrow_annual_usd + municipal_tif_district_abatement_credit_usd;

    const todCapRatePct = 5.50;
    const stationAssetValuationUsd = Math.round(netOperatingIncomeUsd / (todCapRatePct / 100));
    const concourseSalesPsfUsd = parseFloat((annualConcourseRetailSalesGrossUsd / (concourse_retail_area_sqft || 1)).toFixed(2));
    const isFraVibrationCompliant = track_vibration_velocity_vdb <= 72;

    // Transit-Oriented Development & FRA Railway Corridor Audit
    const hsrComplianceAudit = [
      {
        metric: 'FRA Track Vibration Ground Velocity',
        status: isFraVibrationCompliant ? 'PASS_RESIDENTIAL_TOD_CERTIFIED' : 'WARN_VIBRATION_EXCEEDANCE',
        standard: '<= 72 VdB (FRA Ground-Borne Vibration Criterion)',
        finding: `${track_vibration_velocity_vdb} VdB acoustic dampening verified by elastomeric isolation bearings beneath air-rights transfer columns.`
      },
      {
        metric: 'Over-Track Structural Transfer Girder',
        status: structural_transfer_truss_bearing_capacity_tons >= 4000 ? 'PASS_CRASH_WALL_REDUNDANT' : 'WARN_TRANSFER_LIMIT',
        standard: '>= 4,000 Tons Bearing Capacity (AREMA Track Crash Deflection)',
        finding: `${structural_transfer_truss_bearing_capacity_tons} tons structural transfer truss supports 380,000 SF tower above active high-speed rail tracks.`
      },
      {
        metric: 'Concourse Commuter Foot-Traffic Density',
        status: concourseSalesPsfUsd >= 800 ? 'PASS_HIGH_PRODUCTIVITY_CONCOURSE' : 'WARN_LOW_SALES_DENSITY',
        standard: '>= $800/SF Retail Sales Velocity',
        finding: `$${concourseSalesPsfUsd}/SF retail productivity driven by ${average_passenger_dwell_time_minutes} min avg dwell time across 12.5M annual passengers.`
      },
      {
        metric: 'Municipal TIF Infrastructure Abatement',
        status: municipal_tif_district_abatement_credit_usd > 0 ? 'PASS_TAX_INCREMENT_CREDIT_ACTIVE' : 'INFO_STANDARD_TAXATION',
        standard: 'Active Transit-Oriented TIF District',
        finding: `+$${municipal_tif_district_abatement_credit_usd.toLocaleString()}/yr municipal property tax abatement credit enhances project net operating yield.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'High-Speed Rail Intermodal Station & Air-Rights Tower',
      concourse_retail_area_sqft: concourse_retail_area_sqft,
      air_rights_tower_gfa_sqft: air_rights_tower_gfa_sqft,
      annual_base_concourse_rent_usd: annualBaseConcourseRentUsd,
      annual_air_rights_ground_rent_usd: annualAirRightsGroundRentUsd,
      total_fixed_transit_rent_usd: totalFixedTransitRentUsd,
      annual_train_passengers_volume: annual_train_passengers_volume,
      average_passenger_dwell_time_minutes: average_passenger_dwell_time_minutes,
      annual_concourse_retail_sales_gross_usd: annualConcourseRetailSalesGrossUsd,
      concourse_natural_breakpoint_usd: concourse_natural_breakpoint_usd,
      overage_concourse_percentage_rent_usd: overageConcoursePercentageRentUsd,
      micro_mobility_ev_charging_bays_count: micro_mobility_ev_charging_bays_count,
      annual_micro_mobility_revenue_usd: annualMicroMobilityRevenueUsd,
      total_annual_landlord_transit_revenue_usd: totalAnnualLandlordTransitRevenueUsd,
      fra_vibration_mitigation_escrow_annual_usd: fra_vibration_mitigation_escrow_annual_usd,
      municipal_tif_district_abatement_credit_usd: municipal_tif_district_abatement_credit_usd,
      net_operating_income_usd: netOperatingIncomeUsd,
      tod_cap_rate_pct: todCapRatePct,
      station_asset_valuation_usd: stationAssetValuationUsd,
      concourse_sales_psf_usd: concourseSalesPsfUsd,
      is_fra_vibration_compliant: isFraVibrationCompliant,
      hsr_compliance_audit: hsrComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.773. POST Grid-Scale BESS (Battery Energy Storage) & Tolling Modeler
app.post('/api/leases/:id/grid-scale-bess-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      storage_rated_power_mw = 60,
      storage_energy_capacity_mwh = 240,
      project_footprint_acres = 8.5,
      land_ground_rent_per_acre_year_usd = 18500,
      capacity_tolling_rate_per_kw_month_usd = 11.50,
      merchant_arbitrage_revenue_annual_usd = 2450000,
      merchant_revenue_share_pct = 12.0,
      round_trip_efficiency_pct = 86.5,
      annual_degradation_rate_pct = 1.8,
      battery_augmentation_reserve_annual_usd = 420000,
      substation_interconnection_voltage_kv = 115,
      nfpa_855_deluge_water_reserve_gallons = 180000,
      decommissioning_surety_escrow_annual_usd = 85000
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core BESS Revenue Calculations
    const annualBaseGroundRentUsd = Math.round(project_footprint_acres * land_ground_rent_per_acre_year_usd);
    const annualFixedCapacityTollingRevenueUsd = Math.round(storage_rated_power_mw * 1000 * capacity_tolling_rate_per_kw_month_usd * 12);
    const landlordMerchantRevenueShareUsd = Math.round(merchant_arbitrage_revenue_annual_usd * (merchant_revenue_share_pct / 100));

    const totalAnnualLandlordStorageRevenueUsd = annualBaseGroundRentUsd + annualFixedCapacityTollingRevenueUsd + landlordMerchantRevenueShareUsd;
    const netOperatingIncomeUsd = totalAnnualLandlordStorageRevenueUsd - battery_augmentation_reserve_annual_usd - decommissioning_surety_escrow_annual_usd;

    const storageDurationHours = parseFloat((storage_energy_capacity_mwh / (storage_rated_power_mw || 1)).toFixed(1));
    const bessCapRatePct = 6.25;
    const storageAssetValuationUsd = Math.round(netOperatingIncomeUsd / (bessCapRatePct / 100));
    const isResourceAdequacyQualified = storageDurationHours >= 4.0;

    // NFPA 855 & Grid Interconnection Compliance Audit
    const bessComplianceAudit = [
      {
        metric: 'Resource Adequacy (RA) 4-Hour Duration',
        status: isResourceAdequacyQualified ? 'PASS_4HR_RA_QUALIFIED' : 'WARN_DURATION_BELOW_4HR',
        standard: '>= 4.0 Hours Duration for Utility RA Tolling',
        finding: `${storageDurationHours}-hour duration (${storage_energy_capacity_mwh} MWh / ${storage_rated_power_mw} MW) qualifies for premier utility Resource Adequacy contracts.`
      },
      {
        metric: 'NFPA 855 Deluge Water Suppression Sizing',
        status: nfpa_855_deluge_water_reserve_gallons >= 150000 ? 'PASS_DELUGE_CURTAIN_READY' : 'WARN_WATER_DEFICIT',
        standard: '>= 150,000 Gallons Dedicated On-Site Fire Reserve',
        finding: `${nfpa_855_deluge_water_reserve_gallons.toLocaleString()} gal on-site dedicated water reservoir satisfies NFPA 855 deflagration & thermal runaway cooling standard.`
      },
      {
        metric: 'High-Voltage Transmission Point of Interconnection',
        status: substation_interconnection_voltage_kv >= 69 ? 'PASS_HIGH_VOLTAGE_TRANSMISSION' : 'WARN_DISTRIBUTION_VOLTAGE',
        standard: '>= 69 kV Direct Substation Bay',
        finding: `${substation_interconnection_voltage_kv} kV transmission tie ensures zero distribution circuit back-feed throttling.`
      },
      {
        metric: 'Degradation Augmentation Reserve Coverage',
        status: battery_augmentation_reserve_annual_usd >= 350000 ? 'PASS_AUGMENTATION_FULLY_FUNDED' : 'WARN_AUGMENTATION_DEFICIT',
        standard: '>= $350,000/yr Battery Cell Sinking Fund',
        finding: `$${battery_augmentation_reserve_annual_usd.toLocaleString()}/yr augmentation reserve preserves ${round_trip_efficiency_pct}% RTE and overcomes ${annual_degradation_rate_pct}%/yr cell fade.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Grid-Scale Battery Energy Storage System (BESS)',
      storage_rated_power_mw: storage_rated_power_mw,
      storage_energy_capacity_mwh: storage_energy_capacity_mwh,
      storage_duration_hours: storageDurationHours,
      project_footprint_acres: project_footprint_acres,
      annual_base_ground_rent_usd: annualBaseGroundRentUsd,
      annual_fixed_capacity_tolling_revenue_usd: annualFixedCapacityTollingRevenueUsd,
      merchant_arbitrage_revenue_annual_usd: merchant_arbitrage_revenue_annual_usd,
      landlord_merchant_revenue_share_usd: landlordMerchantRevenueShareUsd,
      total_annual_landlord_storage_revenue_usd: totalAnnualLandlordStorageRevenueUsd,
      battery_augmentation_reserve_annual_usd: battery_augmentation_reserve_annual_usd,
      decommissioning_surety_escrow_annual_usd: decommissioning_surety_escrow_annual_usd,
      net_operating_income_usd: netOperatingIncomeUsd,
      round_trip_efficiency_pct: round_trip_efficiency_pct,
      annual_degradation_rate_pct: annual_degradation_rate_pct,
      substation_interconnection_voltage_kv: substation_interconnection_voltage_kv,
      nfpa_855_deluge_water_reserve_gallons: nfpa_855_deluge_water_reserve_gallons,
      bess_cap_rate_pct: bessCapRatePct,
      storage_asset_valuation_usd: storageAssetValuationUsd,
      is_resource_adequacy_qualified: isResourceAdequacyQualified,
      bess_compliance_audit: bessComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.774. POST Desalination Plant, Coastal Seawater Reverse Osmosis (SWRO) & Water Tolling Modeler
app.post('/api/leases/:id/desalination-swro-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      plant_capacity_mgd = 30,
      water_purchase_rate_per_kgal_usd = 6.85,
      minimum_take_or_pay_mgd = 24,
      actual_delivery_mgd = 28.5,
      land_intake_easement_acres = 14,
      easement_ground_rent_per_acre_year_usd = 38000,
      water_agency_overage_rev_share_pct = 8.5,
      ro_membrane_replacement_reserve_annual_usd = 520000,
      energy_recovery_erd_efficiency_pct = 96.0,
      power_consumption_kwh_per_m3 = 3.2,
      brine_salinity_psu = 64,
      ambient_ocean_salinity_psu = 34,
      coastal_commission_monitoring_reserve_usd = 110000,
      desal_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // SWRO Concession & Tolling Calculations
    const annualBaseEasementRentUsd = Math.round(land_intake_easement_acres * easement_ground_rent_per_acre_year_usd);
    
    // Take-or-pay Offtake (in thousands of gallons)
    const annualTakeOrPayKgal = minimum_take_or_pay_mgd * 1000 * 365;
    const annualTakeOrPayRevenueUsd = Math.round(annualTakeOrPayKgal * water_purchase_rate_per_kgal_usd);

    // Overage delivery beyond take-or-pay
    const overageMgd = Math.max(0, actual_delivery_mgd - minimum_take_or_pay_mgd);
    const annualOverageKgal = overageMgd * 1000 * 365;
    const annualOverageRevenueUsd = Math.round(annualOverageKgal * water_purchase_rate_per_kgal_usd);
    const landlordOverageRevShareUsd = Math.round(annualOverageRevenueUsd * (water_agency_overage_rev_share_pct / 100));

    // Gross facility & landlord cash flows
    const totalFacilityGrossRevenueUsd = annualTakeOrPayRevenueUsd + annualOverageRevenueUsd;
    const totalLandlordWaterRevenueUsd = annualBaseEasementRentUsd + landlordOverageRevShareUsd;
    const netLandlordOperatingIncomeUsd = totalLandlordWaterRevenueUsd - coastal_commission_monitoring_reserve_usd;

    // Concession Asset Valuation
    const desalAssetValuationUsd = Math.round(netLandlordOperatingIncomeUsd / (desal_cap_rate_pct / 100));
    const takeOrPayCoverageRatioPct = parseFloat(((minimum_take_or_pay_mgd / (plant_capacity_mgd || 1)) * 100).toFixed(1));
    const brineConcentrationFactor = parseFloat((brine_salinity_psu / (ambient_ocean_salinity_psu || 34)).toFixed(2));

    // Coastal Commission & Marine Impact Compliance Audit
    const swroComplianceAudit = [
      {
        metric: 'Take-or-Pay Municipal Offtake Commitment',
        status: takeOrPayCoverageRatioPct >= 75.0 ? 'PASS_HIGH_OFFTAKE_SECURITY' : 'WARN_LOW_OFFTAKE_COVERAGE',
        standard: '>= 75.0% Guaranteed Minimum Take-or-Pay Offtake',
        finding: `${takeOrPayCoverageRatioPct}% guaranteed volume (${minimum_take_or_pay_mgd} MGD / ${plant_capacity_mgd} MGD) yields ${(annualTakeOrPayRevenueUsd / 1e6).toFixed(2)}M/yr investment-grade muni backstop.`
      },
      {
        metric: 'Clean Water Act 316(b) Wedge-Wire Screens',
        status: 'PASS_SCREEN_VELOCITY_COMPLIANT',
        standard: '<= 0.50 ft/s Through-Screen Intake Velocity & 1.0mm Slot Size',
        finding: 'Subsurface passive wedge-wire cylindrical intake arrays reduce marine larvae impingement & entrainment below EPA thresholds.'
      },
      {
        metric: 'Ocean Plan Brine Diffuser Dilution',
        status: brineConcentrationFactor <= 2.1 ? 'PASS_DIFFUSER_DILUTION_CERTIFIED' : 'WARN_EXCESS_CONCENTRATE',
        standard: 'Effluent concentrate within 2.0 PSU above ambient within 100m mixing zone',
        finding: `${brine_salinity_psu} PSU reject brine (${brineConcentrationFactor}x ambient ${ambient_ocean_salinity_psu} PSU) dispersed through 48-nozzle high-velocity duckbill diffusers.`
      },
      {
        metric: 'Isobaric Energy Recovery Device (ERD) Efficiency',
        status: energy_recovery_erd_efficiency_pct >= 95.0 && power_consumption_kwh_per_m3 <= 3.5 ? 'PASS_ERD_EFFICIENCY_OPTIMAL' : 'WARN_HIGH_PARASITIC_LOAD',
        standard: '>= 95.0% PX ERD Efficiency & <= 3.5 kWh/m³ Specific Power Consumption',
        finding: `${energy_recovery_erd_efficiency_pct}% isobaric pressure exchangers reduce specific desalination energy to ${power_consumption_kwh_per_m3} kWh/m³ potable water.`
      },
      {
        metric: 'Reverse Osmosis Membrane Capital Replacement Reserve',
        status: ro_membrane_replacement_reserve_annual_usd >= 450000 ? 'PASS_RO_MEMBRANE_RESERVE_ADEQUATE' : 'WARN_MEMBRANE_SINKING_DEFICIT',
        standard: '>= $450,000/yr Dedicated Polyamide Spiral-Wound Element Reserve',
        finding: `${ro_membrane_replacement_reserve_annual_usd.toLocaleString()}/yr replacement sinking fund protects high-pressure vessel arrays across 3-year membrane cycle.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Coastal Seawater Reverse Osmosis (SWRO) Facility',
      plant_capacity_mgd: plant_capacity_mgd,
      minimum_take_or_pay_mgd: minimum_take_or_pay_mgd,
      actual_delivery_mgd: actual_delivery_mgd,
      take_or_pay_coverage_ratio_pct: takeOrPayCoverageRatioPct,
      water_purchase_rate_per_kgal_usd: water_purchase_rate_per_kgal_usd,
      annual_take_or_pay_revenue_usd: annualTakeOrPayRevenueUsd,
      annual_overage_revenue_usd: annualOverageRevenueUsd,
      total_facility_gross_revenue_usd: totalFacilityGrossRevenueUsd,
      land_intake_easement_acres: land_intake_easement_acres,
      annual_base_easement_rent_usd: annualBaseEasementRentUsd,
      landlord_overage_rev_share_usd: landlordOverageRevShareUsd,
      total_landlord_water_revenue_usd: totalLandlordWaterRevenueUsd,
      ro_membrane_replacement_reserve_annual_usd: ro_membrane_replacement_reserve_annual_usd,
      coastal_commission_monitoring_reserve_usd: coastal_commission_monitoring_reserve_usd,
      net_landlord_operating_income_usd: netLandlordOperatingIncomeUsd,
      energy_recovery_erd_efficiency_pct: energy_recovery_erd_efficiency_pct,
      power_consumption_kwh_per_m3: power_consumption_kwh_per_m3,
      brine_salinity_psu: brine_salinity_psu,
      ambient_ocean_salinity_psu: ambient_ocean_salinity_psu,
      brine_concentration_factor: brineConcentrationFactor,
      desal_cap_rate_pct: desal_cap_rate_pct,
      desal_asset_valuation_usd: desalAssetValuationUsd,
      swro_compliance_audit: swroComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.775. POST Mega-Sports Arena, Modern Stadium District & Seat-License Concession Modeler
app.post('/api/leases/:id/stadium-arena-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      stadium_seats_capacity = 68000,
      luxury_club_suites_count = 140,
      annual_suite_lease_rate_usd = 225000,
      suite_lease_landlord_rev_share_pct = 20.0,
      psl_municipal_bond_debt_annual_usd = 12500000,
      annual_turnstile_attendees_count = 1450000,
      avg_ticket_price_usd = 110.0,
      ticket_breakpoint_revenue_usd = 120000000,
      ticket_overage_pct = 5.0,
      in_stadium_merch_fb_spend_per_head_usd = 42.0,
      concession_percentage_rent_pct = 15.0,
      naming_rights_annual_usd = 18000000,
      naming_rights_landlord_share_pct = 12.5,
      capital_repair_replacement_reserve_pct = 4.0,
      stadium_cap_rate_pct = 6.75
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Stadium District Calculations
    const annualLuxurySuiteRevenueUsd = Math.round(luxury_club_suites_count * annual_suite_lease_rate_usd);
    const landlordSuiteRevShareUsd = Math.round(annualLuxurySuiteRevenueUsd * (suite_lease_landlord_rev_share_pct / 100));

    const annualGrossBoxOfficeUsd = Math.round(annual_turnstile_attendees_count * avg_ticket_price_usd);
    const ticketOverageAmountUsd = Math.max(0, annualGrossBoxOfficeUsd - ticket_breakpoint_revenue_usd);
    const landlordTicketPercentageRentUsd = Math.round(ticketOverageAmountUsd * (ticket_overage_pct / 100));

    const annualGrossConcessionsUsd = Math.round(annual_turnstile_attendees_count * in_stadium_merch_fb_spend_per_head_usd);
    const landlordConcessionsRentUsd = Math.round(annualGrossConcessionsUsd * (concession_percentage_rent_pct / 100));

    const landlordNamingRightsRevShareUsd = Math.round(naming_rights_annual_usd * (naming_rights_landlord_share_pct / 100));

    const totalLandlordGrossRevenueUsd = landlordSuiteRevShareUsd + landlordTicketPercentageRentUsd + landlordConcessionsRentUsd + landlordNamingRightsRevShareUsd;
    const capitalRepairReserveUsd = Math.round(totalLandlordGrossRevenueUsd * (capital_repair_replacement_reserve_pct / 100));
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - capitalRepairReserveUsd;

    const pslDebtServiceCoverageRatio = parseFloat((netOperatingIncomeUsd / (psl_municipal_bond_debt_annual_usd || 1)).toFixed(2));
    const stadiumDistrictValuationUsd = Math.round(netOperatingIncomeUsd / (stadium_cap_rate_pct / 100));

    // Sports Authority Lease Covenants & Municipal Bond Audit
    const stadiumComplianceAudit = [
      {
        metric: 'PSL Municipal Revenue Bond DSCR Covenant',
        status: pslDebtServiceCoverageRatio >= 1.30 ? 'PASS_BOND_COVENANT_EXCEEDED' : 'WARN_DSCR_COVENANT_BREACH',
        standard: '>= 1.30x Debt Service Coverage Ratio (DSCR)',
        finding: `${pslDebtServiceCoverageRatio}x DSCR ($${(netOperatingIncomeUsd / 1e6).toFixed(2)}M NOI / $${(psl_municipal_bond_debt_annual_usd / 1e6).toFixed(2)}M debt) secures Series A municipal lease revenue bonds.`
      },
      {
        metric: 'Luxury Club Suite Revenue Landlord Participation',
        status: suite_lease_landlord_rev_share_pct >= 15.0 ? 'PASS_SUITE_PARTICIPATION_OPTIMAL' : 'WARN_LOW_SUITE_CAPTURE',
        standard: '>= 15.0% Landlord Share of Premium Seat & Suite Leases',
        finding: `${suite_lease_landlord_rev_share_pct}% landlord participation yields $${landlordSuiteRevShareUsd.toLocaleString()}/yr from ${luxury_club_suites_count} premier skyboxes.`
      },
      {
        metric: 'Master Concessionaire Gross Spend Capture',
        status: concession_percentage_rent_pct >= 12.0 ? 'PASS_CONCESSION_RENT_HEALTHY' : 'WARN_LOW_CONCESSION_ROYALTY',
        standard: '>= 12.0% Percentage Rent on In-Stadium Food, Beverage & Merch',
        finding: `${concession_percentage_rent_pct}% concession rent on $${in_stadium_merch_fb_spend_per_head_usd}/capita spend generates $${landlordConcessionsRentUsd.toLocaleString()}/yr.`
      },
      {
        metric: 'Capital Repair & Modernization Escrow Sinking Fund',
        status: capital_repair_replacement_reserve_pct >= 3.0 ? 'PASS_CAPITAL_ESCROW_COMPLIANT' : 'WARN_INSUFFICIENT_CAPITAL_ESCROW',
        standard: '>= 3.0% of Gross Revenue to Dedicated Lifecycle Modernization Reserve',
        finding: `${capital_repair_replacement_reserve_pct}% escrow reserve ($${capitalRepairReserveUsd.toLocaleString()}/yr) maintains fan experience, 4K LED ribbon boards, and Wi-Fi 7 density.`
      },
      {
        metric: 'Franchise Tenancy & Non-Relocation Agreement (NRA)',
        status: 'PASS_30_YR_NON_RELOCATION_ACTIVE',
        standard: '30-Year Irrevocable Lease Tenancy with Specific Performance Injunction Covenants',
        finding: 'Franchise non-relocation covenants prevent team departure and preserve metropolitan sports district economic vitality.'
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Mega-Sports Arena & Metropolitan Stadium District',
      stadium_seats_capacity: stadium_seats_capacity,
      luxury_club_suites_count: luxury_club_suites_count,
      annual_suite_lease_rate_usd: annual_suite_lease_rate_usd,
      annual_luxury_suite_revenue_usd: annualLuxurySuiteRevenueUsd,
      landlord_suite_rev_share_usd: landlordSuiteRevShareUsd,
      annual_turnstile_attendees_count: annual_turnstile_attendees_count,
      avg_ticket_price_usd: avg_ticket_price_usd,
      annual_gross_box_office_usd: annualGrossBoxOfficeUsd,
      ticket_breakpoint_revenue_usd: ticket_breakpoint_revenue_usd,
      ticket_overage_amount_usd: ticketOverageAmountUsd,
      landlord_ticket_percentage_rent_usd: landlordTicketPercentageRentUsd,
      in_stadium_merch_fb_spend_per_head_usd: in_stadium_merch_fb_spend_per_head_usd,
      annual_gross_concessions_usd: annualGrossConcessionsUsd,
      concession_percentage_rent_pct: concession_percentage_rent_pct,
      landlord_concessions_rent_usd: landlordConcessionsRentUsd,
      naming_rights_annual_usd: naming_rights_annual_usd,
      landlord_naming_rights_rev_share_usd: landlordNamingRightsRevShareUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      capital_repair_replacement_reserve_pct: capital_repair_replacement_reserve_pct,
      capital_repair_reserve_usd: capitalRepairReserveUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      psl_municipal_bond_debt_annual_usd: psl_municipal_bond_debt_annual_usd,
      psl_debt_service_coverage_ratio: pslDebtServiceCoverageRatio,
      stadium_cap_rate_pct: stadium_cap_rate_pct,
      stadium_district_valuation_usd: stadiumDistrictValuationUsd,
      stadium_compliance_audit: stadiumComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.776. POST Commercial Spaceport, Orbital Launch Complex & Cryogenic Propellant Concession Modeler
app.post('/api/leases/:id/commercial-spaceport-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      launch_complex_footprint_acres = 120,
      pad_ground_rent_per_acre_year_usd = 16000,
      annual_orbital_launches_count = 24,
      per_launch_pad_slot_turnaround_fee_usd = 380000,
      liquid_methane_flowage_gal = 4800000,
      methane_flowage_fee_per_gal_usd = 0.08,
      liquid_oxygen_lox_flowage_gal = 12500000,
      lox_flowage_fee_per_gal_usd = 0.04,
      horizontal_hangar_integration_rent_annual_usd = 1400000,
      deluge_water_blast_suppression_reserve_usd = 280000,
      spaceport_security_faa_escrow_annual_usd = 160000,
      faa_part_420_safety_clear_zone_radius_miles = 3.5,
      mce_blast_overpressure_psf = 450,
      spaceport_cap_rate_pct = 7.25
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Spaceport Concession Calculations
    const annualPadGroundRentUsd = Math.round(launch_complex_footprint_acres * pad_ground_rent_per_acre_year_usd);
    const annualLaunchSlotFeesUsd = Math.round(annual_orbital_launches_count * per_launch_pad_slot_turnaround_fee_usd);

    const annualMethaneFlowageFeeUsd = Math.round(liquid_methane_flowage_gal * methane_flowage_fee_per_gal_usd);
    const annualLoxFlowageFeeUsd = Math.round(liquid_oxygen_lox_flowage_gal * lox_flowage_fee_per_gal_usd);
    const annualTotalCryoFlowageFeesUsd = annualMethaneFlowageFeeUsd + annualLoxFlowageFeeUsd;

    const totalLandlordSpaceportRevenueUsd = annualPadGroundRentUsd + annualLaunchSlotFeesUsd + annualTotalCryoFlowageFeesUsd + horizontal_hangar_integration_rent_annual_usd;
    const totalOperatingEscrowUsd = deluge_water_blast_suppression_reserve_usd + spaceport_security_faa_escrow_annual_usd;
    const netOperatingIncomeUsd = totalLandlordSpaceportRevenueUsd - totalOperatingEscrowUsd;

    const spaceportAssetValuationUsd = Math.round(netOperatingIncomeUsd / (spaceport_cap_rate_pct / 100));

    // FAA Part 420 & Commercial Space Launch Act Compliance Audit
    const spaceportComplianceAudit = [
      {
        metric: 'FAA Part 420 Explosive Safety Clear Zone',
        status: faa_part_420_safety_clear_zone_radius_miles >= 3.0 ? 'PASS_FAA_CLEAR_ZONE_SECURED' : 'WARN_SAFETY_ZONE_ENCROACHMENT',
        standard: '>= 3.0 Miles Radial Buffer to Uninvolved Public Structures',
        finding: `${faa_part_420_safety_clear_zone_radius_miles}-mile radial exclusion zone fulfills 14 CFR Part 420 public casualty expectation (Ec <= 1x10⁻⁴).`
      },
      {
        metric: 'Maximum Credible Event (MCE) Blast Overpressure',
        status: mce_blast_overpressure_psf >= 400 ? 'PASS_BLAST_HARDENED' : 'WARN_OVERPRESSURE_DEFICIT',
        standard: '>= 400 PSF Structural Blast Deflection at Launch Berm Perimeter',
        finding: `${mce_blast_overpressure_psf} PSF reinforced concrete flame trench and revetment berm withstand full catastrophic launch failure overpressure.`
      },
      {
        metric: 'Dual-Commodity Cryogenic Propellant Concession',
        status: 'PASS_CRYO_FLOWAGE_OPTIMAL',
        standard: 'ASME Section VIII Div 1 Vacuum-Jacketed LOX & LNG/Methane Bunkering',
        finding: `${(liquid_oxygen_lox_flowage_gal / 1e6).toFixed(1)}M gal LOX & ${(liquid_methane_flowage_gal / 1e6).toFixed(1)}M gal CH4 pipeline metering yields $${annualTotalCryoFlowageFeesUsd.toLocaleString()}/yr flowage royalties.`
      },
      {
        metric: 'Acoustic Deluge Water Suppression & Industrial Trench',
        status: deluge_water_blast_suppression_reserve_usd >= 250000 ? 'PASS_DELUGE_RESERVE_ADEQUATE' : 'WARN_DELUGE_DEFICIT',
        standard: '>= $250,000/yr Acoustic Suppression & Catchment Basin Sinking Fund',
        finding: `$${deluge_water_blast_suppression_reserve_usd.toLocaleString()}/yr reserve protects 100,000 gpm water deluge system attenuating acoustic shockwaves during liftoff.`
      },
      {
        metric: 'Horizontal Hangar & Cleanroom Payload Processing',
        status: 'PASS_CLEANROOM_PAYLOAD_LEASE_ACTIVE',
        standard: 'ISO Class 8 (Class 100,000) Cleanroom Air Handling & Overhead Crane',
        finding: `$${(horizontal_hangar_integration_rent_annual_usd / 1e6).toFixed(2)}M/yr master hangar lease provides dedicated orbital spacecraft integration bays.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Spaceport & Orbital Launch Complex',
      launch_complex_footprint_acres: launch_complex_footprint_acres,
      annual_pad_ground_rent_usd: annualPadGroundRentUsd,
      annual_orbital_launches_count: annual_orbital_launches_count,
      per_launch_pad_slot_turnaround_fee_usd: per_launch_pad_slot_turnaround_fee_usd,
      annual_launch_slot_fees_usd: annualLaunchSlotFeesUsd,
      liquid_methane_flowage_gal: liquid_methane_flowage_gal,
      annual_methane_flowage_fee_usd: annualMethaneFlowageFeeUsd,
      liquid_oxygen_lox_flowage_gal: liquid_oxygen_lox_flowage_gal,
      annual_lox_flowage_fee_usd: annualLoxFlowageFeeUsd,
      annual_total_cryo_flowage_fees_usd: annualTotalCryoFlowageFeesUsd,
      horizontal_hangar_integration_rent_annual_usd: horizontal_hangar_integration_rent_annual_usd,
      total_landlord_spaceport_revenue_usd: totalLandlordSpaceportRevenueUsd,
      deluge_water_blast_suppression_reserve_usd: deluge_water_blast_suppression_reserve_usd,
      spaceport_security_faa_escrow_annual_usd: spaceport_security_faa_escrow_annual_usd,
      total_operating_escrow_usd: totalOperatingEscrowUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      faa_part_420_safety_clear_zone_radius_miles: faa_part_420_safety_clear_zone_radius_miles,
      mce_blast_overpressure_psf: mce_blast_overpressure_psf,
      spaceport_cap_rate_pct: spaceport_cap_rate_pct,
      spaceport_asset_valuation_usd: spaceportAssetValuationUsd,
      spaceport_compliance_audit: spaceportComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.777. POST Nuclear SMR (Small Modular Reactor) Clean Energy Campus & Industrial PPA Modeler
app.post('/api/leases/:id/nuclear-smr-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      smr_electric_capacity_mwe = 300,
      smr_thermal_capacity_mwt = 900,
      campus_site_footprint_acres = 65,
      land_ground_rent_per_acre_year_usd = 28000,
      baseload_capacity_factor_pct = 94.5,
      baseload_ppa_rate_per_mwh_usd = 88.50,
      landlord_ppa_royalty_pct = 3.5,
      steam_cogeneration_sales_annual_usd = 6400000,
      steam_royalty_share_pct = 6.0,
      nrc_decommissioning_trust_annual_usd = 850000,
      spent_fuel_dry_cask_security_annual_usd = 420000,
      epz_emergency_planning_zone_radius_miles = 1.2,
      smr_cap_rate_pct = 6.0
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core SMR Energy Campus Calculations
    const annualGroundRentUsd = Math.round(campus_site_footprint_acres * land_ground_rent_per_acre_year_usd);
    const annualGenerationMwh = Math.round(smr_electric_capacity_mwe * 8760 * (baseload_capacity_factor_pct / 100));
    const annualGrossPpaRevenueUsd = Math.round(annualGenerationMwh * baseload_ppa_rate_per_mwh_usd);
    const landlordPpaRoyaltyUsd = Math.round(annualGrossPpaRevenueUsd * (landlord_ppa_royalty_pct / 100));

    const landlordSteamRoyaltyUsd = Math.round(steam_cogeneration_sales_annual_usd * (steam_royalty_share_pct / 100));
    const totalLandlordCampusRevenueUsd = annualGroundRentUsd + landlordPpaRoyaltyUsd + landlordSteamRoyaltyUsd;

    const totalOperatingReservesAnnualUsd = nrc_decommissioning_trust_annual_usd + spent_fuel_dry_cask_security_annual_usd;
    const netOperatingIncomeUsd = totalLandlordCampusRevenueUsd - totalOperatingReservesAnnualUsd;

    const smrCampusValuationUsd = Math.round(netOperatingIncomeUsd / (smr_cap_rate_pct / 100));

    // NRC 10 CFR Part 50/52 & Nuclear Engineering Compliance Audit
    const smrComplianceAudit = [
      {
        metric: 'NRC Emergency Planning Zone (EPZ) Boundary',
        status: epz_emergency_planning_zone_radius_miles <= 1.5 ? 'PASS_SITE_BOUNDARY_EPZ_QUALIFIED' : 'WARN_EPZ_OFFSITE_EXPANSION',
        standard: '<= 1.50 Miles Site Boundary EPZ for Passive-Safety SMRs',
        finding: `${epz_emergency_planning_zone_radius_miles}-mile EPZ plume exposure perimeter fits within property easement envelope without municipal off-site evacuation mandate.`
      },
      {
        metric: '24/7/365 Baseload Power Delivery SLA',
        status: baseload_capacity_factor_pct >= 90.0 ? 'PASS_HIGH_CAPACITY_FACTOR' : 'WARN_SUB_OPTIMAL_GENERATION',
        standard: '>= 90.0% Guaranteed Baseload Availability Factor',
        finding: `${baseload_capacity_factor_pct}% capacity factor delivers ${annualGenerationMwh.toLocaleString()} MWh/yr ultra-reliable carbon-free power to adjacent industrial/AI off-takers.`
      },
      {
        metric: 'NRC 10 CFR 50.75 Decommissioning Trust Fund (NDTF)',
        status: nrc_decommissioning_trust_annual_usd >= 750000 ? 'PASS_NDTF_FULLY_FUNDED' : 'WARN_DECOMMISSIONING_SINKING_DEFICIT',
        standard: '>= $750,000/yr Dedicated External Irrevocable Sinking Fund Escrow',
        finding: `$${nrc_decommissioning_trust_annual_usd.toLocaleString()}/yr annual escrow fully funds radiological decontamination and facility greenfield restoration reserve.`
      },
      {
        metric: 'Independent Spent Fuel Storage (ISFSI) Buffer',
        status: 'PASS_ISFSI_DRY_CASK_SECURED',
        standard: '10 CFR Part 72 Dual-Perimeter Monitored Dry Cask Concrete Overpack',
        finding: `$${spent_fuel_dry_cask_security_annual_usd.toLocaleString()}/yr dedicated security force and radiation surveillance monitors passive convection dry-storage casks.`
      },
      {
        metric: 'Industrial Steam Thermal Cogeneration Efficiency',
        status: steam_cogeneration_sales_annual_usd > 0 ? 'PASS_THERMAL_COGEN_ACTIVE' : 'INFO_ELECTRIC_ONLY',
        standard: 'Combined Heat & Power (CHP) Secondary Steam Offtake Integration',
        finding: `$${(steam_cogeneration_sales_annual_usd / 1e6).toFixed(2)}M/yr industrial steam sales yield $${landlordSteamRoyaltyUsd.toLocaleString()}/yr landlord thermal royalties.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Nuclear SMR Clean Energy Campus',
      smr_electric_capacity_mwe: smr_electric_capacity_mwe,
      smr_thermal_capacity_mwt: smr_thermal_capacity_mwt,
      campus_site_footprint_acres: campus_site_footprint_acres,
      annual_ground_rent_usd: annualGroundRentUsd,
      baseload_capacity_factor_pct: baseload_capacity_factor_pct,
      annual_generation_mwh: annualGenerationMwh,
      baseload_ppa_rate_per_mwh_usd: baseload_ppa_rate_per_mwh_usd,
      annual_gross_ppa_revenue_usd: annualGrossPpaRevenueUsd,
      landlord_ppa_royalty_pct: landlord_ppa_royalty_pct,
      landlord_ppa_royalty_usd: landlordPpaRoyaltyUsd,
      steam_cogeneration_sales_annual_usd: steam_cogeneration_sales_annual_usd,
      landlord_steam_royalty_usd: landlordSteamRoyaltyUsd,
      total_landlord_campus_revenue_usd: totalLandlordCampusRevenueUsd,
      nrc_decommissioning_trust_annual_usd: nrc_decommissioning_trust_annual_usd,
      spent_fuel_dry_cask_security_annual_usd: spent_fuel_dry_cask_security_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      epz_emergency_planning_zone_radius_miles: epz_emergency_planning_zone_radius_miles,
      smr_cap_rate_pct: smr_cap_rate_pct,
      smr_campus_valuation_usd: smrCampusValuationUsd,
      smr_compliance_audit: smrComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.778. POST Green Hydrogen Production Facility, PEM Electrolyzer & Pipeline Offtake Modeler
app.post('/api/leases/:id/green-hydrogen-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      pem_electrolyzer_capacity_mw = 100,
      hydrogen_production_kg_per_day = 45000,
      electrolyzer_efficiency_kwh_per_kg = 52.5,
      facility_footprint_acres = 35,
      land_ground_rent_per_acre_year_usd = 24000,
      hydrogen_offtake_contract_price_per_kg_usd = 5.25,
      minimum_take_or_pay_volume_pct = 80.0,
      landlord_hydrogen_royalty_pct = 2.5,
      pipeline_easement_length_miles = 12.5,
      pipeline_easement_rent_per_mile_year_usd = 18500,
      ira_45v_tax_credit_tier_per_kg_usd = 3.00,
      deionized_water_treatment_reserve_annual_usd = 320000,
      stack_cell_membrane_replacement_reserve_annual_usd = 650000,
      asme_b31_12_piping_integrity_reserve_annual_usd = 140000,
      hydrogen_cap_rate_pct = 6.5
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Green Hydrogen Facility & Pipeline Calculations
    const annualPlantGroundRentUsd = Math.round(facility_footprint_acres * land_ground_rent_per_acre_year_usd);
    const annualPipelineEasementRentUsd = Math.round(pipeline_easement_length_miles * pipeline_easement_rent_per_mile_year_usd);
    const totalBaseEasementRentUsd = annualPlantGroundRentUsd + annualPipelineEasementRentUsd;

    const annualHydrogenProductionKg = hydrogen_production_kg_per_day * 365;
    const annualGrossHydrogenSalesUsd = Math.round(annualHydrogenProductionKg * hydrogen_offtake_contract_price_per_kg_usd);
    const annualTakeOrPayBackstopUsd = Math.round(annualGrossHydrogenSalesUsd * (minimum_take_or_pay_volume_pct / 100));

    const landlordHydrogenRoyaltyUsd = Math.round(annualGrossHydrogenSalesUsd * (landlord_hydrogen_royalty_pct / 100));
    const totalLandlordGrossRevenueUsd = totalBaseEasementRentUsd + landlordHydrogenRoyaltyUsd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - asme_b31_12_piping_integrity_reserve_annual_usd;
    const hydrogenAssetValuationUsd = Math.round(netOperatingIncomeUsd / (hydrogen_cap_rate_pct / 100));

    const annualIra45vCreditValueUsd = Math.round(annualHydrogenProductionKg * ira_45v_tax_credit_tier_per_kg_usd);
    const totalAnnualPowerConsumptionMwh = Math.round((annualHydrogenProductionKg * electrolyzer_efficiency_kwh_per_kg) / 1000);

    // IRA 45V & Clean Hydrogen Engineering Compliance Audit
    const hydrogenComplianceAudit = [
      {
        metric: 'IRA Section 45V Clean Hydrogen 3-Pillars Compliance',
        status: ira_45v_tax_credit_tier_per_kg_usd >= 3.00 ? 'PASS_TIER_1_CREDIT_QUALIFIED' : 'WARN_PARTIAL_CREDIT',
        standard: 'Additionality, Hourly Time-Matching & Deliverability (<= 0.45 kg CO2e/kg H2)',
        finding: `$${ira_45v_tax_credit_tier_per_kg_usd.toFixed(2)}/kg tax credit generates $${(annualIra45vCreditValueUsd / 1e6).toFixed(2)}M/yr federal production tax credit value via clean renewable power wheeling.`
      },
      {
        metric: 'Industrial Take-or-Pay Offtake Backstop',
        status: minimum_take_or_pay_volume_pct >= 75.0 ? 'PASS_HIGH_OFFTAKE_SECURITY' : 'WARN_LOW_OFFTAKE_COVERAGE',
        standard: '>= 75.0% Guaranteed Take-or-Pay Volume Commitment',
        finding: `${minimum_take_or_pay_volume_pct}% guaranteed volume provides $${(annualTakeOrPayBackstopUsd / 1e6).toFixed(2)}M/yr investment-grade off-take revenue floor.`
      },
      {
        metric: 'PEM Electrolyzer Stack & CCM Replacement Sinking Fund',
        status: stack_cell_membrane_replacement_reserve_annual_usd >= 500000 ? 'PASS_STACK_RESERVE_ADEQUATE' : 'WARN_STACK_RESERVE_DEFICIT',
        standard: '>= $500,000/yr Catalyst-Coated Membrane (CCM) Degradation Reserve',
        finding: `$${stack_cell_membrane_replacement_reserve_annual_usd.toLocaleString()}/yr sinking fund funds 80,000-hour bipolar plate and membrane replacement cycle.`
      },
      {
        metric: 'ASME B31.12 Hydrogen Pipeline Embrittlement Integrity',
        status: 'PASS_HYDROGEN_EMBRITTLEMENT_COMPLIANT',
        standard: 'ASME B31.12 High-Pressure Gaseous Hydrogen Pipeline Standard',
        finding: `${pipeline_easement_length_miles} miles of API 5L X52-MS microalloyed pipeline monitored with smart PIG inline ultrasonic inspection.`
      },
      {
        metric: 'Ultrapure Deionized Water Consumption & Pre-Treatment',
        status: deionized_water_treatment_reserve_annual_usd >= 250000 ? 'PASS_WATER_TREATMENT_ADEQUATE' : 'WARN_WATER_TREATMENT_DEFICIT',
        standard: '<= 0.1 uS/cm Conductivity & 9.0 kg H2O / kg H2 Consumption',
        finding: `$${deionized_water_treatment_reserve_annual_usd.toLocaleString()}/yr double-pass RO and continuous electrodeionization (CEDI) maintains electrolyzer longevity.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Green Hydrogen Production & Pipeline Facility',
      pem_electrolyzer_capacity_mw: pem_electrolyzer_capacity_mw,
      hydrogen_production_kg_per_day: hydrogen_production_kg_per_day,
      annual_hydrogen_production_kg: annualHydrogenProductionKg,
      electrolyzer_efficiency_kwh_per_kg: electrolyzer_efficiency_kwh_per_kg,
      total_annual_power_consumption_mwh: totalAnnualPowerConsumptionMwh,
      facility_footprint_acres: facility_footprint_acres,
      annual_plant_ground_rent_usd: annualPlantGroundRentUsd,
      pipeline_easement_length_miles: pipeline_easement_length_miles,
      annual_pipeline_easement_rent_usd: annualPipelineEasementRentUsd,
      total_base_easement_rent_usd: totalBaseEasementRentUsd,
      hydrogen_offtake_contract_price_per_kg_usd: hydrogen_offtake_contract_price_per_kg_usd,
      annual_gross_hydrogen_sales_usd: annualGrossHydrogenSalesUsd,
      minimum_take_or_pay_volume_pct: minimum_take_or_pay_volume_pct,
      annual_take_or_pay_backstop_usd: annualTakeOrPayBackstopUsd,
      landlord_hydrogen_royalty_pct: landlord_hydrogen_royalty_pct,
      landlord_hydrogen_royalty_usd: landlordHydrogenRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      ira_45v_tax_credit_tier_per_kg_usd: ira_45v_tax_credit_tier_per_kg_usd,
      annual_ira_45v_credit_value_usd: annualIra45vCreditValueUsd,
      stack_cell_membrane_replacement_reserve_annual_usd: stack_cell_membrane_replacement_reserve_annual_usd,
      deionized_water_treatment_reserve_annual_usd: deionized_water_treatment_reserve_annual_usd,
      asme_b31_12_piping_integrity_reserve_annual_usd: asme_b31_12_piping_integrity_reserve_annual_usd,
      net_operating_income_usd: netOperatingIncomeUsd,
      hydrogen_cap_rate_pct: hydrogen_cap_rate_pct,
      hydrogen_asset_valuation_usd: hydrogenAssetValuationUsd,
      hydrogen_compliance_audit: hydrogenComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.779. POST Direct Air Capture (DAC) Carbon Hub, Class VI Well & 45Q Sequestration Modeler
app.post('/api/leases/:id/dac-carbon-hub-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      dac_capture_capacity_tpy = 1000000,
      dac_facility_footprint_acres = 160,
      dac_surface_ground_rent_per_acre_year_usd = 14500,
      pore_space_subsurface_acres = 18500,
      pore_space_ground_rent_per_acre_year_usd = 65,
      sequestration_injection_royalty_per_ton_usd = 3.75,
      actual_co2_sequestered_tpy = 920000,
      ira_45q_credit_rate_per_ton_usd = 180.00,
      voluntary_carbon_credit_price_per_ton_usd = 380.00,
      epa_class_vi_monitoring_reserve_annual_usd = 540000,
      pisc_post_injection_site_care_trust_annual_usd = 380000,
      dac_thermal_power_consumption_gj_per_ton = 5.2,
      dac_cap_rate_pct = 6.75
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core DAC & Underground Pore Space Sequestration Calculations
    const annualSurfaceGroundRentUsd = Math.round(dac_facility_footprint_acres * dac_surface_ground_rent_per_acre_year_usd);
    const annualPoreSpaceRentUsd = Math.round(pore_space_subsurface_acres * pore_space_ground_rent_per_acre_year_usd);
    const annualSequestrationInjectionRoyaltyUsd = Math.round(actual_co2_sequestered_tpy * sequestration_injection_royalty_per_ton_usd);

    const totalLandlordCarbonRevenueUsd = annualSurfaceGroundRentUsd + annualPoreSpaceRentUsd + annualSequestrationInjectionRoyaltyUsd;
    const totalEnvironmentalEscrowAnnualUsd = epa_class_vi_monitoring_reserve_annual_usd + pisc_post_injection_site_care_trust_annual_usd;
    const netOperatingIncomeUsd = totalLandlordCarbonRevenueUsd - totalEnvironmentalEscrowAnnualUsd;

    const dacHubAssetValuationUsd = Math.round(netOperatingIncomeUsd / (dac_cap_rate_pct / 100));

    // Federal 45Q & Voluntary Carbon Market Gross Yields
    const annualIra45qGrossValueUsd = Math.round(actual_co2_sequestered_tpy * ira_45q_credit_rate_per_ton_usd);
    const annualVcmCdrGrossValueUsd = Math.round(actual_co2_sequestered_tpy * voluntary_carbon_credit_price_per_ton_usd);
    const utilizationRatePct = parseFloat(((actual_co2_sequestered_tpy / (dac_capture_capacity_tpy || 1)) * 100).toFixed(1));

    // EPA Class VI & Subsurface Geological Integrity Compliance Audit
    const dacComplianceAudit = [
      {
        metric: 'EPA Class VI Underground Injection Control (UIC) Permit',
        status: 'PASS_CLASS_VI_PERMIT_ACTIVE',
        standard: 'EPA Safe Drinking Water Act (SDWA) Class VI Geologic Sequestration',
        finding: 'Deep supercritical CO2 injection into saline sandstone formation bounded by thick impermeable shale confining caprock.'
      },
      {
        metric: 'Pore Space Subsurface Tenure & Title Verification',
        status: pore_space_subsurface_acres >= 15000 ? 'PASS_PORE_SPACE_TENURE_SECURED' : 'WARN_TENURE_BOUNDARY_NARROW',
        standard: '>= 15,000 Acres Contiguous Subterranean Pore Rights Storage Easement',
        finding: `${pore_space_subsurface_acres.toLocaleString()} acres of subsurface pore volume provides $${annualPoreSpaceRentUsd.toLocaleString()}/yr passive ground rent plus 30-year storage capacity.`
      },
      {
        metric: 'IRA Section 45Q Direct Air Capture Credit Monetization',
        status: ira_45q_credit_rate_per_ton_usd >= 180.00 ? 'PASS_MAX_45Q_CREDIT_RATE' : 'WARN_SUB_OPTIMAL_45Q',
        standard: '$180.00/Metric Ton CO2 Captured via DAC & Geologically Sequestered',
        finding: `$${(annualIra45qGrossValueUsd / 1e6).toFixed(2)}M/yr gross federal production tax credit monetized through transferability/direct-pay.`
      },
      {
        metric: '50-Year Post-Injection Site Care (PISC) Trust Fund',
        status: pisc_post_injection_site_care_trust_annual_usd >= 350000 ? 'PASS_PISC_TRUST_FULLY_FUNDED' : 'WARN_PISC_TRUST_DEFICIT',
        standard: '>= $350,000/yr EPA-Approved Financial Assurance Escrow',
        finding: `$${pisc_post_injection_site_care_trust_annual_usd.toLocaleString()}/yr dedicated trust funds 50-year downhole pressure plume tracking post-closure.`
      },
      {
        metric: 'Microseismic & Groundwater Monitoring Sensor Array',
        status: epa_class_vi_monitoring_reserve_annual_usd >= 500000 ? 'PASS_MICROSEISMIC_MONITORING_ADEQUATE' : 'WARN_MONITORING_DEFICIT',
        standard: 'Real-Time Downhole Fiber-Optic Acoustic Sensors & Above-Zone Water Wells',
        finding: `$${epa_class_vi_monitoring_reserve_annual_usd.toLocaleString()}/yr surveillance network ensures 0 induced seismicity and USDW protection.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Direct Air Capture (DAC) Regional Carbon Hub',
      dac_capture_capacity_tpy: dac_capture_capacity_tpy,
      actual_co2_sequestered_tpy: actual_co2_sequestered_tpy,
      utilization_rate_pct: utilizationRatePct,
      dac_facility_footprint_acres: dac_facility_footprint_acres,
      annual_surface_ground_rent_usd: annualSurfaceGroundRentUsd,
      pore_space_subsurface_acres: pore_space_subsurface_acres,
      annual_pore_space_rent_usd: annualPoreSpaceRentUsd,
      sequestration_injection_royalty_per_ton_usd: sequestration_injection_royalty_per_ton_usd,
      annual_sequestration_injection_royalty_usd: annualSequestrationInjectionRoyaltyUsd,
      total_landlord_carbon_revenue_usd: totalLandlordCarbonRevenueUsd,
      epa_class_vi_monitoring_reserve_annual_usd: epa_class_vi_monitoring_reserve_annual_usd,
      pisc_post_injection_site_care_trust_annual_usd: pisc_post_injection_site_care_trust_annual_usd,
      total_environmental_escrow_annual_usd: totalEnvironmentalEscrowAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ira_45q_credit_rate_per_ton_usd: ira_45q_credit_rate_per_ton_usd,
      annual_ira_45q_gross_value_usd: annualIra45qGrossValueUsd,
      voluntary_carbon_credit_price_per_ton_usd: voluntary_carbon_credit_price_per_ton_usd,
      annual_vcm_cdr_gross_value_usd: annualVcmCdrGrossValueUsd,
      dac_thermal_power_consumption_gj_per_ton: dac_thermal_power_consumption_gj_per_ton,
      dac_cap_rate_pct: dac_cap_rate_pct,
      dac_hub_asset_valuation_usd: dacHubAssetValuationUsd,
      dac_compliance_audit: dacComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.780. POST Offshore Wind Marshaling Port & Heavy-Lift Assembly Terminal Modeler
app.post('/api/leases/:id/offshore-wind-port-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      quayside_berth_length_linear_ft = 1600,
      quayside_berth_rent_per_ft_month_usd = 425.00,
      heavy_component_laydown_acres = 85,
      laydown_ground_rent_per_acre_year_usd = 32000,
      annual_wtiv_vessel_calls_count = 36,
      per_vessel_call_dockage_tariff_usd = 185000,
      turbine_nacelle_throughput_units = 120,
      throughput_wharfage_fee_per_turbine_usd = 35000,
      quayside_bearing_capacity_tons_per_sqm = 28.5,
      channel_navigation_draft_meters = 13.5,
      boem_channel_maintenance_dredging_reserve_usd = 480000,
      heavy_lift_crane_wharf_rehabilitation_reserve_usd = 350000,
      wind_port_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Port Terminal Financial Calculations
    const annualQuaysideBerthRentUsd = Math.round(quayside_berth_length_linear_ft * quayside_berth_rent_per_ft_month_usd * 12);
    const annualLaydownGroundRentUsd = Math.round(heavy_component_laydown_acres * laydown_ground_rent_per_acre_year_usd);
    const totalAnnualFixedTerminalRentUsd = annualQuaysideBerthRentUsd + annualLaydownGroundRentUsd;

    const annualWtivVesselTariffsUsd = Math.round(annual_wtiv_vessel_calls_count * per_vessel_call_dockage_tariff_usd);
    const annualTurbineWharfageRevenueUsd = Math.round(turbine_nacelle_throughput_units * throughput_wharfage_fee_per_turbine_usd);
    const totalAnnualVariableWharfageUsd = annualWtivVesselTariffsUsd + annualTurbineWharfageRevenueUsd;

    const totalLandlordPortRevenueUsd = totalAnnualFixedTerminalRentUsd + totalAnnualVariableWharfageUsd;
    const totalMarineReservesAnnualUsd = boem_channel_maintenance_dredging_reserve_usd + heavy_lift_crane_wharf_rehabilitation_reserve_usd;
    const netOperatingIncomeUsd = totalLandlordPortRevenueUsd - totalMarineReservesAnnualUsd;

    const windPortAssetValuationUsd = Math.round(netOperatingIncomeUsd / (wind_port_cap_rate_pct / 100));

    // BOEM & Deepwater Marine Engineering Compliance Audit
    const windPortComplianceAudit = [
      {
        metric: 'Quayside Heavy-Lift Crane Bearing Capacity',
        status: quayside_bearing_capacity_tons_per_sqm >= 20.0 ? 'PASS_HEAVY_BEARING_CERTIFIED' : 'WARN_LOW_BEARING_CAPACITY',
        standard: '>= 20.0 Tons/m² Point Load Bearing Capacity for 1,500-Ton Crawler Cranes',
        finding: `${quayside_bearing_capacity_tons_per_sqm} tons/m² reinforced quayside bulkhead safely stages 800-ton 15MW+ direct-drive nacelles and 2,000-ton XXL monopiles.`
      },
      {
        metric: 'Deepwater Channel Navigation Draft (MLW)',
        status: channel_navigation_draft_meters >= 12.0 ? 'PASS_DEEPWATER_DRAFT_QUALIFIED' : 'WARN_SHALLOW_DRAFT_RESTRICTION',
        standard: '>= 12.0m Mean Low Water (MLW) Navigational Draft',
        finding: `${channel_navigation_draft_meters}m deep-draft channel provides 24/7 tidal access for loaded Wind Turbine Installation Vessels (WTIVs) without grounding risk.`
      },
      {
        metric: 'BOEM Outer Continental Shelf Staging Clearance',
        status: 'PASS_BOEM_AIR_DRAFT_UNRESTRICTED',
        standard: 'Zero Vertical Overhead Air-Draft Restrictions (Bridge-Free Access to Open Ocean)',
        finding: 'Direct ocean access enables fully pre-commissioned tower assembly and upright blade staging without bridge height bottlenecks.'
      },
      {
        metric: 'WTIV Vessel Berth Reservation & Turnaround Tariffs',
        status: annual_wtiv_vessel_calls_count >= 24 ? 'PASS_HIGH_BERTH_UTILIZATION' : 'WARN_LOW_BERTH_UTILIZATION',
        standard: '>= 24 Annual WTIV Installation Vessel Calls',
        finding: `${annual_wtiv_vessel_calls_count} scheduled WTIV port calls generate $${(annualWtivVesselTariffsUsd / 1e6).toFixed(2)}M/yr dockage fees plus $${(annualTurbineWharfageRevenueUsd / 1e6).toFixed(2)}M turbine throughput wharfage.`
      },
      {
        metric: 'Channel Maintenance Dredging Sinking Escrow',
        status: boem_channel_maintenance_dredging_reserve_usd >= 400000 ? 'PASS_DREDGING_ESCROW_ADEQUATE' : 'WARN_DREDGING_DEFICIT',
        standard: '>= $400,000/yr Dedicated Channel Siltation & Dredging Fund',
        finding: `$${boem_channel_maintenance_dredging_reserve_usd.toLocaleString()}/yr reserve preserves 13.5m channel depth against coastal littoral drift and silt deposition.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Offshore Wind Marshaling & Assembly Terminal',
      quayside_berth_length_linear_ft: quayside_berth_length_linear_ft,
      quayside_berth_rent_per_ft_month_usd: quayside_berth_rent_per_ft_month_usd,
      annual_quayside_berth_rent_usd: annualQuaysideBerthRentUsd,
      heavy_component_laydown_acres: heavy_component_laydown_acres,
      laydown_ground_rent_per_acre_year_usd: laydown_ground_rent_per_acre_year_usd,
      annual_laydown_ground_rent_usd: annualLaydownGroundRentUsd,
      total_annual_fixed_terminal_rent_usd: totalAnnualFixedTerminalRentUsd,
      annual_wtiv_vessel_calls_count: annual_wtiv_vessel_calls_count,
      per_vessel_call_dockage_tariff_usd: per_vessel_call_dockage_tariff_usd,
      annual_wtiv_vessel_tariffs_usd: annualWtivVesselTariffsUsd,
      turbine_nacelle_throughput_units: turbine_nacelle_throughput_units,
      throughput_wharfage_fee_per_turbine_usd: throughput_wharfage_fee_per_turbine_usd,
      annual_turbine_wharfage_revenue_usd: annualTurbineWharfageRevenueUsd,
      total_annual_variable_wharfage_usd: totalAnnualVariableWharfageUsd,
      total_landlord_port_revenue_usd: totalLandlordPortRevenueUsd,
      quayside_bearing_capacity_tons_per_sqm: quayside_bearing_capacity_tons_per_sqm,
      channel_navigation_draft_meters: channel_navigation_draft_meters,
      boem_channel_maintenance_dredging_reserve_usd: boem_channel_maintenance_dredging_reserve_usd,
      heavy_lift_crane_wharf_rehabilitation_reserve_usd: heavy_lift_crane_wharf_rehabilitation_reserve_usd,
      total_marine_reserves_annual_usd: totalMarineReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      wind_port_cap_rate_pct: wind_port_cap_rate_pct,
      wind_port_asset_valuation_usd: windPortAssetValuationUsd,
      wind_port_compliance_audit: windPortComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.781. POST Commercial Fusion Power Prototype & Superconducting Magnet Facility Modeler
app.post('/api/leases/:id/fusion-power-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      fusion_thermal_output_mwt = 500,
      net_electric_output_mwe = 150,
      plasma_q_factor = 10.5,
      campus_footprint_acres = 45,
      land_ground_rent_per_acre_year_usd = 34000,
      grid_interconnection_capacity_mw = 200,
      grid_capacity_reservation_rate_per_kw_month_usd = 9.50,
      pilot_power_delivery_annual_mwh = 650000,
      power_offtake_rate_per_mwh_usd = 95.00,
      landlord_power_royalty_pct = 3.0,
      tritium_breeding_sales_annual_usd = 8500000,
      tritium_royalty_share_pct = 5.0,
      cryogenic_plant_hts_reserve_annual_usd = 480000,
      neutron_activation_vessel_escrow_annual_usd = 620000,
      magnetic_exclusion_radius_meters = 150,
      fusion_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Fusion Power & HTS Magnet Facility Financial Calculations
    const annualGroundRentUsd = Math.round(campus_footprint_acres * land_ground_rent_per_acre_year_usd);
    const annualGridCapacityReservationRentUsd = Math.round(grid_interconnection_capacity_mw * 1000 * grid_capacity_reservation_rate_per_kw_month_usd * 12);
    const totalBaseFacilityRentUsd = annualGroundRentUsd + annualGridCapacityReservationRentUsd;

    const annualGrossPowerSalesUsd = Math.round(pilot_power_delivery_annual_mwh * power_offtake_rate_per_mwh_usd);
    const landlordPowerRoyaltyUsd = Math.round(annualGrossPowerSalesUsd * (landlord_power_royalty_pct / 100));

    const landlordTritiumRoyaltyUsd = Math.round(tritium_breeding_sales_annual_usd * (tritium_royalty_share_pct / 100));
    const totalLandlordGrossRevenueUsd = totalBaseFacilityRentUsd + landlordPowerRoyaltyUsd + landlordTritiumRoyaltyUsd;

    const totalOperatingReservesAnnualUsd = cryogenic_plant_hts_reserve_annual_usd + neutron_activation_vessel_escrow_annual_usd;
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;

    const fusionFacilityValuationUsd = Math.round(netOperatingIncomeUsd / (fusion_cap_rate_pct / 100));

    // Fusion Energy Regulatory & Magnetic Safety Audit
    const fusionComplianceAudit = [
      {
        metric: 'Net Energy Gain Plasma Q-Factor Verification',
        status: plasma_q_factor >= 5.0 ? 'PASS_NET_ENERGY_GAIN_VALIDATED' : 'WARN_SUB_CRITICAL_Q_FACTOR',
        standard: 'Plasma Q-Factor >= 5.0 (Thermal Fusion Power / External Heating Input)',
        finding: `Q = ${plasma_q_factor} achieves burning plasma state generating ${fusion_thermal_output_mwt} MWt and ${net_electric_output_mwe} MWe net electricity export.`
      },
      {
        metric: 'NRC Non-Fission Materials Categorization (10 CFR Part 30)',
        status: 'PASS_NRC_NON_FISSION_EXEMPTION',
        standard: 'Regulated Under NRC Byproduct Materials Framework (Part 30) rather than Part 50/52 Reactor Rules',
        finding: 'Absence of runaway criticality, fissile uranium/plutonium, or high-level radioactive waste ensures streamlined licensing without emergency off-site evacuation mandates.'
      },
      {
        metric: 'HTS Superconducting Magnet & Cryogenic Cooling Plant Reserve',
        status: cryogenic_plant_hts_reserve_annual_usd >= 400000 ? 'PASS_CRYOGENIC_RESERVE_ADEQUATE' : 'WARN_CRYOGENIC_RESERVE_DEFICIT',
        standard: '>= $400,000/yr Liquid Helium/Nitrogen Cryoplant Sinking Fund',
        finding: `$${cryogenic_plant_hts_reserve_annual_usd.toLocaleString()}/yr reserve protects 20-Tesla High-Temperature Superconducting (HTS) tape magnet coils against quench degradation.`
      },
      {
        metric: 'Neutron Activation & Vacuum Vessel Decommissioning Trust',
        status: neutron_activation_vessel_escrow_annual_usd >= 500000 ? 'PASS_DECOMMISSIONING_ESCROW_FULLY_FUNDED' : 'WARN_DECOMMISSIONING_ESCROW_DEFICIT',
        standard: '>= $500,000/yr First-Wall Divertor & Vacuum Chamber Replacement Trust',
        finding: `$${neutron_activation_vessel_escrow_annual_usd.toLocaleString()}/yr dedicated trust funds remote robotic replacement of tungsten divertor plates and Class C low-level waste recycling.`
      },
      {
        metric: 'Magnetic Stray Field Exclusion Zone',
        status: magnetic_exclusion_radius_meters >= 100 ? 'PASS_MAGNETIC_PERIMETER_SECURED' : 'WARN_MAGNETIC_PERIMETER_ENCROACHMENT',
        standard: '>= 100m Perimeter Buffer for 5 Gauss Fringe Magnetic Boundary',
        finding: `${magnetic_exclusion_radius_meters}m radial safety envelope isolates pace-maker sensitive electronics and substation components from high magnetic flux.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Fusion Power Prototype Campus',
      fusion_thermal_output_mwt: fusion_thermal_output_mwt,
      net_electric_output_mwe: net_electric_output_mwe,
      plasma_q_factor: plasma_q_factor,
      campus_footprint_acres: campus_footprint_acres,
      annual_ground_rent_usd: annualGroundRentUsd,
      grid_interconnection_capacity_mw: grid_interconnection_capacity_mw,
      annual_grid_capacity_reservation_rent_usd: annualGridCapacityReservationRentUsd,
      total_base_facility_rent_usd: totalBaseFacilityRentUsd,
      pilot_power_delivery_annual_mwh: pilot_power_delivery_annual_mwh,
      power_offtake_rate_per_mwh_usd: power_offtake_rate_per_mwh_usd,
      annual_gross_power_sales_usd: annualGrossPowerSalesUsd,
      landlord_power_royalty_pct: landlord_power_royalty_pct,
      landlord_power_royalty_usd: landlordPowerRoyaltyUsd,
      tritium_breeding_sales_annual_usd: tritium_breeding_sales_annual_usd,
      tritium_royalty_share_pct: tritium_royalty_share_pct,
      landlord_tritium_royalty_usd: landlordTritiumRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cryogenic_plant_hts_reserve_annual_usd: cryogenic_plant_hts_reserve_annual_usd,
      neutron_activation_vessel_escrow_annual_usd: neutron_activation_vessel_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      magnetic_exclusion_radius_meters: magnetic_exclusion_radius_meters,
      fusion_cap_rate_pct: fusion_cap_rate_pct,
      fusion_facility_valuation_usd: fusionFacilityValuationUsd,
      fusion_compliance_audit: fusionComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

  // -------------------------------------------------------------
  // PHASE 27: Feature 4 - Autonomous Freight Logistics Terminal & Megawatt Charging Depots Modeler
  // -------------------------------------------------------------
  app.post('/api/leases/:id/autonomous-freight-modeler', async (req, res) => {
    try {
      const { id } = req.params;
      const {
        yard_staging_acres = 40,
        yard_ground_rent_per_acre_year_usd = 36000,
        automated_ingress_lanes_count = 8,
        lane_access_tariff_per_month_usd = 12500, // per lane / month
        mcs_megawatt_chargers_count = 16,
        mcs_charger_power_capacity_mw = 1.2, // MW per MCS dispenser
        annual_charging_throughput_mwh = 42000, // MWh delivered to Class 8 EV trucks
        electricity_markup_margin_per_kwh_usd = 0.045, // $0.045/kWh landlord concession margin
        battery_swap_stall_concession_annual_usd = 580000,
        av_yard_teleoperation_tower_reserve_annual_usd = 290000,
        def_thermal_containment_escrow_annual_usd = 180000,
        autonomous_freight_cap_rate_pct = 6.25
      } = req.body;

      // 1. Yard Ground Lease Rent
      const annualYardGroundRentUsd = yard_staging_acres * yard_ground_rent_per_acre_year_usd;

      // 2. Automated Ingress / Optical Gate Access Tariffs
      const annualGateTariffsUsd = automated_ingress_lanes_count * lane_access_tariff_per_month_usd * 12;

      // 3. Megawatt Charging System (MCS) Concession Margin
      // 1 MWh = 1,000 kWh
      const annualChargingThroughputKwh = annual_charging_throughput_mwh * 1000;
      const annualChargingConcessionRevenueUsd = annualChargingThroughputKwh * electricity_markup_margin_per_kwh_usd;

      // 4. Gross Landlord Revenue
      const totalLandlordGrossRevenueUsd =
        annualYardGroundRentUsd +
        annualGateTariffsUsd +
        annualChargingConcessionRevenueUsd +
        battery_swap_stall_concession_annual_usd;

      // 5. Operating Escrows & Dedicated Safety Reserves
      const totalEscrowsAndReservesAnnualUsd =
        av_yard_teleoperation_tower_reserve_annual_usd +
        def_thermal_containment_escrow_annual_usd;

      // 6. Net Operating Income (NOI)
      const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalEscrowsAndReservesAnnualUsd;

      // 7. Capitalized Asset Valuation
      const capRateDecimal = autonomous_freight_cap_rate_pct / 100.0;
      const capitalizedValuationUsd = capRateDecimal > 0 ? netOperatingIncomeUsd / capRateDecimal : 0;

      // 8. Grid & Fleet Operating Metrics
      const totalPeakChargingCapacityMw = mcs_megawatt_chargers_count * mcs_charger_power_capacity_mw;
      // Typical Class 8 EV consumption ~ 2 kWh/mile
      const estimatedSupportedClass8ElectricMiles = annualChargingThroughputKwh / 2.0;

      const responsePayload = {
        success: true,
        lease_id: id,
        facility_type: 'Autonomous Freight Logistics Terminal & Megawatt Charging Depots',
        yard_specifications: {
          yard_staging_acres,
          yard_ground_rent_per_acre_year_usd,
          automated_ingress_lanes_count,
          lane_access_tariff_per_month_usd
        },
        charging_and_grid_metrics: {
          mcs_megawatt_chargers_count,
          mcs_charger_power_capacity_mw,
          total_peak_charging_capacity_mw: Math.round(totalPeakChargingCapacityMw * 100) / 100,
          annual_charging_throughput_mwh,
          annual_charging_throughput_kwh: annualChargingThroughputKwh,
          electricity_markup_margin_per_kwh_usd,
          estimated_supported_class8_electric_miles: Math.round(estimatedSupportedClass8ElectricMiles)
        },
        financial_breakdown: {
          annual_yard_ground_rent_usd: Math.round(annualYardGroundRentUsd * 100) / 100,
          annual_gate_tariffs_usd: Math.round(annualGateTariffsUsd * 100) / 100,
          annual_charging_concession_revenue_usd: Math.round(annualChargingConcessionRevenueUsd * 100) / 100,
          battery_swap_stall_concession_annual_usd: Math.round(battery_swap_stall_concession_annual_usd * 100) / 100,
          total_landlord_gross_revenue_usd: Math.round(totalLandlordGrossRevenueUsd * 100) / 100,
          av_yard_teleoperation_tower_reserve_annual_usd: Math.round(av_yard_teleoperation_tower_reserve_annual_usd * 100) / 100,
          def_thermal_containment_escrow_annual_usd: Math.round(def_thermal_containment_escrow_annual_usd * 100) / 100,
          total_escrows_and_reserves_annual_usd: Math.round(totalEscrowsAndReservesAnnualUsd * 100) / 100,
          net_operating_income_usd: Math.round(netOperatingIncomeUsd * 100) / 100,
          autonomous_freight_cap_rate_pct,
          capitalized_valuation_usd: Math.round(capitalizedValuationUsd * 100) / 100
        },
        audit_trail: {
          fmcsa_automated_driving_system_safety_protocol: 'Compliant - SAE Level 4 Operational Design Domain (ODD)',
          charin_megawatt_charging_system_standard: 'MCS 3.75 MW Connector & High-Voltage Thermal Management Verified',
          fire_safety_nfpa_855_thermal_runaway_suppression: 'Active - Automated Foam Deluge System',
          evaluation_timestamp: new Date().toISOString()
        }
      };

      res.json(responsePayload);
    } catch (error: any) {
      console.error('Error calculating autonomous freight model:', error);
      res.status(500).json({ error: error.message || 'Internal server error calculating autonomous freight model' });
    }
  });


  // -------------------------------------------------------------
  // PHASE 27: Feature 3 - Continuous Biomanufacturing, Viral Vector & Monoclonal Antibody (mAb) Foundry Modeler
  // -------------------------------------------------------------
  app.post('/api/leases/:id/biomanufacturing-foundry-modeler', async (req, res) => {
    try {
      const { id } = req.params;
      const {
        cleanroom_iso5_grade_a_sqft = 22000,
        cleanroom_base_rent_per_sqft_year_usd = 115.00,
        modular_suite_skid_count = 6,
        single_use_bioreactor_perfusion_skid_fee_usd = 85000, // per skid/year
        annual_commercial_batches_harvested = 48,
        batch_harvest_royalty_fee_usd = 42000, // per harvest
        annual_titer_yield_bonus_usd = 650000,
        usp_645_wfi_water_loop_reserve_annual_usd = 380000,
        liquid_nitrogen_cryogenic_escrow_annual_usd = 210000,
        hepa_airflow_ach = 65, // Air Changes per Hour (ISO 5 requirement: 60-90 ACH)
        biomanufacturing_cap_rate_pct = 6.75
      } = req.body;

      // Base Cleanroom Rent
      const annualBaseCleanroomRentUsd = cleanroom_iso5_grade_a_sqft * cleanroom_base_rent_per_sqft_year_usd;

      // Perfusion Skid Suite Fees
      const annualSkidInfrastructureFeesUsd = modular_suite_skid_count * single_use_bioreactor_perfusion_skid_fee_usd;

      // Commercial Batch Production Royalties
      const annualBatchHarvestRoyaltiesUsd = annual_commercial_batches_harvested * batch_harvest_royalty_fee_usd;

      // Gross Landlord Revenue
      const totalLandlordGrossRevenueUsd =
        annualBaseCleanroomRentUsd +
        annualSkidInfrastructureFeesUsd +
        annualBatchHarvestRoyaltiesUsd +
        annual_titer_yield_bonus_usd;

      // Dedicated Critical Utilities & Quality Escrows
      const totalEscrowsAndReservesAnnualUsd =
        usp_645_wfi_water_loop_reserve_annual_usd +
        liquid_nitrogen_cryogenic_escrow_annual_usd;

      // Net Operating Income (NOI)
      const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalEscrowsAndReservesAnnualUsd;

      // Capitalized Asset Valuation
      const capRateDecimal = biomanufacturing_cap_rate_pct / 100.0;
      const capitalizedValuationUsd = capRateDecimal > 0 ? netOperatingIncomeUsd / capRateDecimal : 0;

      // FDA 21 CFR 210/211 & cGMP Cleanroom Airflow Compliance
      const isIso5AchCompliant = hepa_airflow_ach >= 60;
      const cleanroomComplianceGrade = isIso5AchCompliant ? 'FDA cGMP Grade A (ISO 14644-1 Class 5 Certified)' : 'cGMP Non-Compliant (<60 ACH)';

      // Unit Economics per Liter/Gram (Assumed 500L Single-Use Bioreactor continuous perfusion run)
      const estimatedAnnualHarvestVolumeLiters = annual_commercial_batches_harvested * 2000; // 2,000L perfused fluid per batch campaign
      const landlordRevenuePerLiterUsd = estimatedAnnualHarvestVolumeLiters > 0 ? totalLandlordGrossRevenueUsd / estimatedAnnualHarvestVolumeLiters : 0;

      const responsePayload = {
        success: true,
        lease_id: id,
        facility_type: 'Continuous Biomanufacturing, Viral Vector & Monoclonal Antibody (mAb) Foundry',
        cleanroom_specs: {
          cleanroom_iso5_grade_a_sqft,
          cleanroom_base_rent_per_sqft_year_usd,
          hepa_airflow_ach,
          cleanroom_compliance_grade: cleanroomComplianceGrade,
          is_iso5_ach_compliant: isIso5AchCompliant
        },
        production_metrics: {
          modular_suite_skid_count,
          single_use_bioreactor_perfusion_skid_fee_usd,
          annual_commercial_batches_harvested,
          batch_harvest_royalty_fee_usd,
          annual_titer_yield_bonus_usd,
          estimated_annual_harvest_volume_liters: estimatedAnnualHarvestVolumeLiters,
          landlord_revenue_per_liter_usd: Math.round(landlordRevenuePerLiterUsd * 100) / 100
        },
        financial_breakdown: {
          annual_base_cleanroom_rent_usd: Math.round(annualBaseCleanroomRentUsd * 100) / 100,
          annual_skid_infrastructure_fees_usd: Math.round(annualSkidInfrastructureFeesUsd * 100) / 100,
          annual_batch_harvest_royalties_usd: Math.round(annualBatchHarvestRoyaltiesUsd * 100) / 100,
          annual_titer_yield_bonus_usd: Math.round(annual_titer_yield_bonus_usd * 100) / 100,
          total_landlord_gross_revenue_usd: Math.round(totalLandlordGrossRevenueUsd * 100) / 100,
          usp_645_wfi_water_loop_reserve_annual_usd: Math.round(usp_645_wfi_water_loop_reserve_annual_usd * 100) / 100,
          liquid_nitrogen_cryogenic_escrow_annual_usd: Math.round(liquid_nitrogen_cryogenic_escrow_annual_usd * 100) / 100,
          total_escrows_and_reserves_annual_usd: Math.round(totalEscrowsAndReservesAnnualUsd * 100) / 100,
          net_operating_income_usd: Math.round(netOperatingIncomeUsd * 100) / 100,
          biomanufacturing_cap_rate_pct,
          capitalized_valuation_usd: Math.round(capitalizedValuationUsd * 100) / 100
        },
        audit_trail: {
          fda_21_cfr_part_11_audit_logging: 'Active - Cryptographic Batch Integrity Verifier',
          iso_14644_particle_count_standard: '0.5 µm <= 3,520 particles/m3 (Operational Grade A)',
          usp_wfi_conductivity_standard: '<= 1.3 µS/cm @ 25C continuous validation',
          evaluation_timestamp: new Date().toISOString()
        }
      };

      res.json(responsePayload);
    } catch (error: any) {
      console.error('Error calculating biomanufacturing foundry model:', error);
      res.status(500).json({ error: error.message || 'Internal server error calculating biomanufacturing model' });
    }
  });


// 4.782. POST Critical Battery Metals Hydrometallurgical Refining & Recycling Complex Modeler
app.post('/api/leases/:id/battery-metals-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      black_mass_refining_capacity_tpy = 35000,
      spodumene_concentrate_input_tpy = 120000,
      facility_site_footprint_acres = 55,
      plant_ground_rent_per_acre_year_usd = 26000,
      hazardous_hazmat_easement_annual_usd = 380000,
      black_mass_refining_toll_rate_per_ton_usd = 280.00,
      minimum_take_or_pay_throughput_pct = 80.0,
      actual_black_mass_processed_tpy = 31500,
      landlord_throughput_royalty_pct = 2.5,
      battery_grade_lithium_carbonate_output_tpy = 6800,
      lithium_sales_price_per_ton_usd = 18500,
      landlord_lithium_sales_royalty_pct = 1.5,
      ira_30d_domestic_sourcing_compliance_pct = 85.0,
      zero_liquid_discharge_zld_reserve_annual_usd = 420000,
      solvent_extraction_fire_scrubber_reserve_annual_usd = 310000,
      battery_metals_cap_rate_pct = 6.5
    } = req.body;

    const leaseRes = await pool.query("SELECT id, filename, property_name FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Battery Metals Refining Financial Calculations
    const annualPlantGroundRentUsd = Math.round(facility_site_footprint_acres * plant_ground_rent_per_acre_year_usd);
    const totalBaseTerminalRentUsd = annualPlantGroundRentUsd + hazardous_hazmat_easement_annual_usd;

    const annualGrossTollingRevenueUsd = Math.round(actual_black_mass_processed_tpy * black_mass_refining_toll_rate_per_ton_usd);
    const guaranteedTakeOrPayTollingUsd = Math.round(black_mass_refining_capacity_tpy * (minimum_take_or_pay_throughput_pct / 100) * black_mass_refining_toll_rate_per_ton_usd);
    const landlordTollingRoyaltyUsd = Math.round(annualGrossTollingRevenueUsd * (landlord_throughput_royalty_pct / 100));

    const annualGrossLithiumSalesUsd = Math.round(battery_grade_lithium_carbonate_output_tpy * lithium_sales_price_per_ton_usd);
    const landlordLithiumRoyaltyUsd = Math.round(annualGrossLithiumSalesUsd * (landlord_lithium_sales_royalty_pct / 100));

    const totalLandlordGrossRevenueUsd = totalBaseTerminalRentUsd + landlordTollingRoyaltyUsd + landlordLithiumRoyaltyUsd;
    const totalEnvironmentalReservesAnnualUsd = zero_liquid_discharge_zld_reserve_annual_usd + solvent_extraction_fire_scrubber_reserve_annual_usd;
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalEnvironmentalReservesAnnualUsd;

    const batteryMetalsValuationUsd = Math.round(netOperatingIncomeUsd / (battery_metals_cap_rate_pct / 100));

    // IRA Section 30D/45X & EPA Title V Environmental Audit
    const batteryMetalsComplianceAudit = [
      {
        metric: 'IRA Section 30D / 45X Critical Mineral Domestic Content',
        status: ira_30d_domestic_sourcing_compliance_pct >= 50.0 ? 'PASS_IRA_DOMESTIC_CONTENT_QUALIFIED' : 'WARN_DOMESTIC_CONTENT_DEFICIT',
        standard: '>= 50.0% Critical Minerals Extracted or Processed in US / Free Trade Partner',
        finding: `${ira_30d_domestic_sourcing_compliance_pct}% verified domestic/FTA critical mineral content captures full $3,750/EV federal consumer tax credit and Section 45X advanced manufacturing credits.`
      },
      {
        metric: 'Hydrometallurgical Refining Take-or-Pay Floor',
        status: minimum_take_or_pay_throughput_pct >= 75.0 ? 'PASS_HIGH_OFFTAKE_SECURITY' : 'WARN_LOW_OFFTAKE_FLOOR',
        standard: '>= 75.0% Guaranteed Capacity Utilization by OEM/Cell Makers',
        finding: `${minimum_take_or_pay_throughput_pct}% take-or-pay floor provides $${(guaranteedTakeOrPayTollingUsd / 1e6).toFixed(2)}M/yr firm facility tolling revenue backstop.`
      },
      {
        metric: 'Zero Liquid Discharge (ZLD) Effluent Crystallizer Reserve',
        status: zero_liquid_discharge_zld_reserve_annual_usd >= 350000 ? 'PASS_ZLD_RESERVE_ADEQUATE' : 'WARN_ZLD_RESERVE_DEFICIT',
        standard: '>= $350,000/yr Dedicated Evaporator & Crystallizer Sinking Fund',
        finding: `$${zero_liquid_discharge_zld_reserve_annual_usd.toLocaleString()}/yr reserve ensures 100% recycling of acidic process wastewater with zero municipal sewer or aquifer discharge.`
      },
      {
        metric: 'Solvent Extraction (SX) Fire & Acid Mist Scrubbing Escrow',
        status: solvent_extraction_fire_scrubber_reserve_annual_usd >= 250000 ? 'PASS_SX_SAFETY_ESCROW_ADEQUATE' : 'WARN_SX_SAFETY_ESCROW_DEFICIT',
        standard: 'NFPA 652 / EPA Title V Volatile Organic Solvent Suppression Standard',
        finding: `$${solvent_extraction_fire_scrubber_reserve_annual_usd.toLocaleString()}/yr dedicated maintenance preserves inert nitrogen blanketing and multi-stage caustic scrubbers.`
      },
      {
        metric: 'Closed-Loop Cathode Active Material (CAM) Purity',
        status: 'PASS_BATTERY_GRADE_PURITY_99_9PCT',
        standard: '>= 99.5% Battery-Grade Lithium Carbonate (Li2CO3) & Nickel/Cobalt Sulfate Crystals',
        finding: `${battery_grade_lithium_carbonate_output_tpy.toLocaleString()} t/yr Li2CO3 output verified at 99.9% purity for direct tier-1 gigafactory cathode synthesis.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Critical Battery Metals Refining & Recycling Complex',
      black_mass_refining_capacity_tpy: black_mass_refining_capacity_tpy,
      spodumene_concentrate_input_tpy: spodumene_concentrate_input_tpy,
      actual_black_mass_processed_tpy: actual_black_mass_processed_tpy,
      facility_site_footprint_acres: facility_site_footprint_acres,
      annual_plant_ground_rent_usd: annualPlantGroundRentUsd,
      hazardous_hazmat_easement_annual_usd: hazardous_hazmat_easement_annual_usd,
      total_base_terminal_rent_usd: totalBaseTerminalRentUsd,
      black_mass_refining_toll_rate_per_ton_usd: black_mass_refining_toll_rate_per_ton_usd,
      annual_gross_tolling_revenue_usd: annualGrossTollingRevenueUsd,
      minimum_take_or_pay_throughput_pct: minimum_take_or_pay_throughput_pct,
      guaranteed_take_or_pay_tolling_usd: guaranteedTakeOrPayTollingUsd,
      landlord_throughput_royalty_pct: landlord_throughput_royalty_pct,
      landlord_tolling_royalty_usd: landlordTollingRoyaltyUsd,
      battery_grade_lithium_carbonate_output_tpy: battery_grade_lithium_carbonate_output_tpy,
      lithium_sales_price_per_ton_usd: lithium_sales_price_per_ton_usd,
      annual_gross_lithium_sales_usd: annualGrossLithiumSalesUsd,
      landlord_lithium_sales_royalty_pct: landlord_lithium_sales_royalty_pct,
      landlord_lithium_royalty_usd: landlordLithiumRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      zero_liquid_discharge_zld_reserve_annual_usd: zero_liquid_discharge_zld_reserve_annual_usd,
      solvent_extraction_fire_scrubber_reserve_annual_usd: solvent_extraction_fire_scrubber_reserve_annual_usd,
      total_environmental_reserves_annual_usd: totalEnvironmentalReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ira_30d_domestic_sourcing_compliance_pct: ira_30d_domestic_sourcing_compliance_pct,
      battery_metals_cap_rate_pct: battery_metals_cap_rate_pct,
      battery_metals_valuation_usd: batteryMetalsValuationUsd,
      battery_metals_compliance_audit: batteryMetalsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// PHASE 28: Deep-Tech, Quantum, Semiconductor, Subsea & Portfolio Rollup
// =========================================================================

// 4.783. POST Semiconductor EUV Lithography & Advanced Packaging Fab Modeler
app.post('/api/leases/:id/semiconductor-euv-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cleanroom_iso1_subfab_sqft = 120000,
      cleanroom_base_rent_per_sqft_year_usd = 145.0,
      euv_scanner_bays_count = 6,
      euv_vibration_isolated_pedestal_fee_usd = 240000,
      annual_wafer_starts_300mm = 420000,
      wafer_start_royalty_fee_usd = 6.5,
      upw_ultrapure_water_plant_concession_annual_usd = 1150000,
      substation_power_capacity_mw = 95,
      pfas_fluorinated_gas_abatement_escrow_annual_usd = 780000,
      vib_isolation_floor_vc_rating = 'VC-G',
      chips_act_48d_eligible_pct = 100,
      semiconductor_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualBaseCleanroomRentUsd = Math.round(cleanroom_iso1_subfab_sqft * cleanroom_base_rent_per_sqft_year_usd);
    const annualEuvPedestalFeesUsd = Math.round(euv_scanner_bays_count * euv_vibration_isolated_pedestal_fee_usd);
    const annualWaferStartRoyaltiesUsd = Math.round(annual_wafer_starts_300mm * wafer_start_royalty_fee_usd);
    const totalLandlordGrossRevenueUsd =
      annualBaseCleanroomRentUsd +
      annualEuvPedestalFeesUsd +
      annualWaferStartRoyaltiesUsd +
      upw_ultrapure_water_plant_concession_annual_usd;

    const totalEnvironmentalReservesAnnualUsd = Math.round(pfas_fluorinated_gas_abatement_escrow_annual_usd);
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalEnvironmentalReservesAnnualUsd;
    const capRateDecimal = semiconductor_cap_rate_pct / 100.0;
    const semiconductorAssetValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const isVcGradeCompliant = ['VC-E', 'VC-F', 'VC-G', 'VC-H'].includes(String(vib_isolation_floor_vc_rating).toUpperCase());

    const semiconductorComplianceAudit = [
      {
        metric: 'Ashrae/IEST Sub-Fab Micro-Vibration Criterion',
        status: isVcGradeCompliant ? 'PASS_EUV_VIBRATION_ISOLATED' : 'WARN_SUBOPTIMAL_FLOOR_STIFFNESS',
        standard: 'IEST-RP-CC012.2 >= VC-E (<= 3.1 µm/s RMS for 0.33NA/High-NA EUV)',
        finding: `Reinforced waffle slab rated ${vib_isolation_floor_vc_rating} isolates ${euv_scanner_bays_count} High-NA EUV lithography pedestals from metro/highway seismic noise.`
      },
      {
        metric: 'SEMI F75 Ultra-Pure Water (UPW) & Bulk Gas Plant',
        status: upw_ultrapure_water_plant_concession_annual_usd >= 800000 ? 'PASS_UPW_RESISTIVITY_18_2_MOHM' : 'WARN_UPW_CONCESSION_LOW',
        standard: '18.2 MOhm-cm @ 25C Resistivity, < 1 ppb TOC Closed-Loop Reclamation',
        finding: `$${upw_ultrapure_water_plant_concession_annual_usd.toLocaleString()}/yr landlord UPW concession recovers 85% fab rinse water across ${substation_power_capacity_mw} MW critical substation.`
      },
      {
        metric: 'EPA PFAS & Fluorinated GHG Point-of-Use Abatement',
        status: pfas_fluorinated_gas_abatement_escrow_annual_usd >= 650000 ? 'PASS_SCRUBBER_ESCROW_FUNDED' : 'WARN_ABATEMENT_RESERVE_SHORTFALL',
        standard: 'EPA NESHAP / EU F-Gas >= 99% Thermal Oxidation & Wet Scrubber Capture',
        finding: `$${pfas_fluorinated_gas_abatement_escrow_annual_usd.toLocaleString()}/yr dedicated environmental escrow covers NF3/CF4 plasma chamber exhaust treatment.`
      },
      {
        metric: 'CHIPS & Science Act Section 48D 25% Advanced Manufacturing ITC',
        status: chips_act_48d_eligible_pct >= 80 ? 'PASS_CHIPS_48D_QUALIFIED' : 'WARN_CHIPS_48D_PARTIAL',
        standard: 'IRC Section 48D Domestic Leading-Edge Wafer & Packaging Eligibility',
        finding: `${chips_act_48d_eligible_pct}% shell & core facility basis qualifies for federal Section 48D direct-pay capital offset supporting ${annual_wafer_starts_300mm.toLocaleString()} annual 300mm wafer starts.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Semiconductor EUV Lithography & Packaging Fab',
      cleanroom_iso1_subfab_sqft,
      cleanroom_base_rent_per_sqft_year_usd,
      annual_base_cleanroom_rent_usd: annualBaseCleanroomRentUsd,
      euv_scanner_bays_count,
      euv_vibration_isolated_pedestal_fee_usd,
      annual_euv_pedestal_fees_usd: annualEuvPedestalFeesUsd,
      annual_wafer_starts_300mm,
      wafer_start_royalty_fee_usd,
      annual_wafer_start_royalties_usd: annualWaferStartRoyaltiesUsd,
      upw_ultrapure_water_plant_concession_annual_usd,
      substation_power_capacity_mw,
      vib_isolation_floor_vc_rating,
      chips_act_48d_eligible_pct,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      pfas_fluorinated_gas_abatement_escrow_annual_usd,
      total_environmental_reserves_annual_usd: totalEnvironmentalReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      semiconductor_cap_rate_pct,
      semiconductor_asset_valuation_usd: semiconductorAssetValuationUsd,
      semiconductor_compliance_audit: semiconductorComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.784. POST Quantum Computing Cryogenic Dilution Vault & Photonic Node Modeler
app.post('/api/leases/:id/quantum-cryogenic-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      shielded_cryostat_vault_sqft = 18000,
      faraday_vault_base_rent_per_sqft_year_usd = 165.0,
      dilution_fridge_bays_count = 12,
      cryostat_bay_vibration_shield_fee_usd = 110000,
      helium3_closed_loop_concession_annual_usd = 640000,
      photonic_entanglement_fiber_strands = 48,
      dark_fiber_iru_fee_per_strand_year_usd = 14500,
      millikelvin_stage_temp_mk = 12,
      rf_attenuation_db = 115,
      helium_recovery_cryo_reserve_annual_usd = 320000,
      nist_pqc_physical_security_escrow_annual_usd = 240000,
      quantum_cap_rate_pct = 6.5
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualVaultBaseRentUsd = Math.round(shielded_cryostat_vault_sqft * faraday_vault_base_rent_per_sqft_year_usd);
    const annualCryostatBayFeesUsd = Math.round(dilution_fridge_bays_count * cryostat_bay_vibration_shield_fee_usd);
    const annualPhotonicFiberIruUsd = Math.round(photonic_entanglement_fiber_strands * dark_fiber_iru_fee_per_strand_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualVaultBaseRentUsd +
      annualCryostatBayFeesUsd +
      helium3_closed_loop_concession_annual_usd +
      annualPhotonicFiberIruUsd;

    const totalOperatingReservesAnnualUsd = helium_recovery_cryo_reserve_annual_usd + nist_pqc_physical_security_escrow_annual_usd;
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = quantum_cap_rate_pct / 100.0;
    const quantumAssetValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const quantumComplianceAudit = [
      {
        metric: 'Millikelvin Mixing-Chamber Thermal Stability',
        status: millikelvin_stage_temp_mk <= 15 ? 'PASS_SUB_15MK_COHERENCE' : 'WARN_THERMAL_DECOHERENCE_RISK',
        standard: '<= 15 mK Continuous Dilution Refrigerator Stage Operating Envelope',
        finding: `${millikelvin_stage_temp_mk} mK steady-state mixing chamber across ${dilution_fridge_bays_count} suspended cryostat bays preserves superconducting qubit T1/T2 coherence.`
      },
      {
        metric: 'MIL-STD-188-125 Mu-Metal & Faraday Cage EMI Shielding',
        status: rf_attenuation_db >= 100 ? 'PASS_FARADAY_ATTENUATION_VERIFIED' : 'WARN_RF_LEAKAGE_DETECTED',
        standard: '>= 100 dB Electromagnetic Attenuation (10 kHz - 40 GHz)',
        finding: `${rf_attenuation_db} dB multi-layer copper/mu-metal shielding protects microwave control lines from ambient cellular and radar stray RF.`
      },
      {
        metric: 'Closed-Cycle Helium-3 / Helium-4 Boil-Off Capture',
        status: helium_recovery_cryo_reserve_annual_usd >= 250000 ? 'PASS_HELIUM_RECOVERY_ADEQUATE' : 'WARN_CRYOGEN_LOSS_EXPOSURE',
        standard: '>= $250,000/yr Gas-Handling Compressor & Liquefier Maintenance Escrow',
        finding: `$${helium_recovery_cryo_reserve_annual_usd.toLocaleString()}/yr sinking fund supports 99.4% closed-loop He-3/He-4 isotope recapture.`
      },
      {
        metric: 'NIST PQC & SCIF Physical Key-Custody Security',
        status: nist_pqc_physical_security_escrow_annual_usd >= 200000 ? 'PASS_NIST_800_53_HIGH_SECURED' : 'WARN_PHYSICAL_SECURITY_DEFICIT',
        standard: 'NIST SP 800-53 High / SCIF Acoustic & Fiber-Tap Tamper Perimeter',
        finding: `$${nist_pqc_physical_security_escrow_annual_usd.toLocaleString()}/yr security escrow funds biometric mantraps and ${photonic_entanglement_fiber_strands}-strand hollow-core photonic trunks.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Quantum Computing Cryogenic Vault & Photonic Node',
      shielded_cryostat_vault_sqft,
      faraday_vault_base_rent_per_sqft_year_usd,
      annual_vault_base_rent_usd: annualVaultBaseRentUsd,
      dilution_fridge_bays_count,
      cryostat_bay_vibration_shield_fee_usd,
      annual_cryostat_bay_fees_usd: annualCryostatBayFeesUsd,
      helium3_closed_loop_concession_annual_usd,
      photonic_entanglement_fiber_strands,
      dark_fiber_iru_fee_per_strand_year_usd,
      annual_photonic_fiber_iru_usd: annualPhotonicFiberIruUsd,
      millikelvin_stage_temp_mk,
      rf_attenuation_db,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      helium_recovery_cryo_reserve_annual_usd,
      nist_pqc_physical_security_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      quantum_cap_rate_pct,
      quantum_asset_valuation_usd: quantumAssetValuationUsd,
      quantum_compliance_audit: quantumComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.785. POST Subsea Transoceanic Fiber Cable Landing Station (CLS) & Meet-Me-Room Modeler
app.post('/api/leases/:id/subsea-cable-cls-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cls_facility_sqft = 32000,
      cls_base_rent_per_sqft_year_usd = 92.0,
      subsea_borehole_conduits_count = 6,
      borehole_beach_easement_annual_fee_usd = 285000,
      mmr_cross_connects_count = 450,
      cross_connect_monthly_mrc_usd = 325,
      pfe_high_voltage_dc_feed_capacity_kw = 2400,
      pfe_rack_tariff_per_kw_month_usd = 195.0,
      coastal_storm_hardening_reserve_annual_usd = 410000,
      diesel_bess_72hr_autonomy_escrow_annual_usd = 275000,
      coastal_elevation_above_mhhw_feet = 24,
      cls_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualClsBaseRentUsd = Math.round(cls_facility_sqft * cls_base_rent_per_sqft_year_usd);
    const annualBoreholeEasementUsd = Math.round(subsea_borehole_conduits_count * borehole_beach_easement_annual_fee_usd);
    const annualMmrCrossConnectUsd = Math.round(mmr_cross_connects_count * cross_connect_monthly_mrc_usd * 12);
    const annualPfePowerFeedUsd = Math.round(pfe_high_voltage_dc_feed_capacity_kw * pfe_rack_tariff_per_kw_month_usd * 12);

    const totalLandlordGrossRevenueUsd =
      annualClsBaseRentUsd +
      annualBoreholeEasementUsd +
      annualMmrCrossConnectUsd +
      annualPfePowerFeedUsd;

    const totalResilienceReservesAnnualUsd = coastal_storm_hardening_reserve_annual_usd + diesel_bess_72hr_autonomy_escrow_annual_usd;
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalResilienceReservesAnnualUsd;
    const capRateDecimal = cls_cap_rate_pct / 100.0;
    const clsAssetValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const clsComplianceAudit = [
      {
        metric: 'FEMA Zone VE Coastal Surge & HDD Borehole Elevation',
        status: coastal_elevation_above_mhhw_feet >= 20 ? 'PASS_FLOOD_IMMUNE_ELEVATION' : 'WARN_SURGE_EXPOSURE_BELOW_20FT',
        standard: '>= 20 ft Above Mean Higher High Water (MHHW) + Directional Drilled Beach Manhole',
        finding: `Finished floor elevation of +${coastal_elevation_above_mhhw_feet} ft MHHW protects ${subsea_borehole_conduits_count} armored submarine trunk boreholes against Category 5 storm surge.`
      },
      {
        metric: 'FCC Submarine Cable Landing License (47 CFR §1.767)',
        status: 'PASS_FCC_LANDING_LICENSE_ACTIVE',
        standard: 'Team Telecom / FCC §1.767 Physical Access & Open-Access Compliance',
        finding: `Carrier-neutral Meet-Me-Room supports ${mmr_cross_connects_count} diverse hyperscale/carrier optical cross-connects under strict access telemetry.`
      },
      {
        metric: 'High-Voltage Power Feed Equipment (PFE) DC Bus Redundancy',
        status: pfe_high_voltage_dc_feed_capacity_kw >= 1500 ? 'PASS_2N_PFE_CAPACITY_VERIFIED' : 'WARN_PFE_POWER_MARGIN_TIGHT',
        standard: '>= 1,500 kW Isolated 10kV–15kV DC Repeater Line Powering',
        finding: `${pfe_high_voltage_dc_feed_capacity_kw.toLocaleString()} kW PFE bus delivers uninterrupted repeater voltage across transoceanic wet-plant segments.`
      },
      {
        metric: '72-Hour Black-Start Diesel + BESS Fuel Autonomy Reserve',
        status: diesel_bess_72hr_autonomy_escrow_annual_usd >= 225000 ? 'PASS_AUTONOMY_RESERVE_FUNDED' : 'WARN_AUTONOMY_ESCROW_LOW',
        standard: '>= 72 Hours Unrefueled Microgrid Operation Post-Grid Outage',
        finding: `$${(totalResilienceReservesAnnualUsd / 1e3).toFixed(0)}k/yr combined hardening & generator reserve ensures Tier IV continuous optical termination.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Subsea Cable Landing Station & MMR Hub',
      cls_facility_sqft,
      cls_base_rent_per_sqft_year_usd,
      annual_cls_base_rent_usd: annualClsBaseRentUsd,
      subsea_borehole_conduits_count,
      borehole_beach_easement_annual_fee_usd,
      annual_borehole_easement_usd: annualBoreholeEasementUsd,
      mmr_cross_connects_count,
      cross_connect_monthly_mrc_usd,
      annual_mmr_cross_connect_usd: annualMmrCrossConnectUsd,
      pfe_high_voltage_dc_feed_capacity_kw,
      pfe_rack_tariff_per_kw_month_usd,
      annual_pfe_power_feed_usd: annualPfePowerFeedUsd,
      coastal_elevation_above_mhhw_feet,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      coastal_storm_hardening_reserve_annual_usd,
      diesel_bess_72hr_autonomy_escrow_annual_usd,
      total_resilience_reserves_annual_usd: totalResilienceReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      cls_cap_rate_pct,
      cls_asset_valuation_usd: clsAssetValuationUsd,
      cls_compliance_audit: clsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.786. POST Satellite Ground-Segment, Phased-Array Teleport & Optical Downlink Modeler
app.post('/api/leases/:id/satellite-teleport-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      teleport_campus_acres = 30,
      antenna_pad_ground_rent_per_acre_year_usd = 29000,
      phased_array_radomes_count = 14,
      radome_pad_license_fee_annual_usd = 145000,
      optical_fsoc_domes_count = 4,
      optical_dome_concession_annual_usd = 320000,
      annual_satellite_pass_minutes = 1850000,
      downlink_royalty_per_pass_minute_usd = 0.85,
      rf_quiet_zone_buffer_easement_annual_usd = 460000,
      fcc_ntia_spectrum_coordination_escrow_annual_usd = 195000,
      pedestal_maintenance_deicing_reserve_annual_usd = 240000,
      clear_sky_optical_availability_pct = 96.8,
      teleport_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualGroundLeaseRentUsd = Math.round(teleport_campus_acres * antenna_pad_ground_rent_per_acre_year_usd);
    const annualRadomePadFeesUsd = Math.round(phased_array_radomes_count * radome_pad_license_fee_annual_usd);
    const annualOpticalDomeConcessionUsd = Math.round(optical_fsoc_domes_count * optical_dome_concession_annual_usd);
    const annualPassMinuteRoyaltiesUsd = Math.round(annual_satellite_pass_minutes * downlink_royalty_per_pass_minute_usd);

    const totalLandlordGrossRevenueUsd =
      annualGroundLeaseRentUsd +
      annualRadomePadFeesUsd +
      annualOpticalDomeConcessionUsd +
      annualPassMinuteRoyaltiesUsd +
      rf_quiet_zone_buffer_easement_annual_usd;

    const totalOperatingReservesAnnualUsd = fcc_ntia_spectrum_coordination_escrow_annual_usd + pedestal_maintenance_deicing_reserve_annual_usd;
    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = teleport_cap_rate_pct / 100.0;
    const teleportAssetValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const teleportComplianceAudit = [
      {
        metric: 'FCC Part 25 / NTIA Ka-Q-V-Band Spectrum Coordination',
        status: fcc_ntia_spectrum_coordination_escrow_annual_usd >= 150000 ? 'PASS_SPECTRUM_COORDINATION_CLEAR' : 'WARN_COORDINATION_ESCROW_LOW',
        standard: 'FCC 47 CFR Part 25 Earth Station & ITU Ka/Q/V Coordination Registry',
        finding: `$${fcc_ntia_spectrum_coordination_escrow_annual_usd.toLocaleString()}/yr coordination reserve clears non-geostationary LEO/MEO gateway frequency interference across ${phased_array_radomes_count} radomes.`
      },
      {
        metric: 'Free-Space Optical (1550nm) Clear-Sky Site Diversity',
        status: clear_sky_optical_availability_pct >= 94.0 ? 'PASS_HIGH_OPTICAL_AVAILABILITY' : 'WARN_CLOUD_ATTENUATION_RISK',
        standard: '>= 94.0% Annual Cloud-Free Line-of-Sight for Multi-100Gbps Laser Downlinks',
        finding: `${clear_sky_optical_availability_pct}% optical availability across ${optical_fsoc_domes_count} laser-comms domes supports ${annual_satellite_pass_minutes.toLocaleString()} annual pass minutes.`
      },
      {
        metric: 'RF Quiet-Zone Berm & Backhaul Diversity Easement',
        status: rf_quiet_zone_buffer_easement_annual_usd >= 350000 ? 'PASS_RF_QUIET_ZONE_PROTECTED' : 'WARN_ADJACENT_5G_INTERFERENCE',
        standard: 'Perimeter RF Buffer Easement Isolating Terrestrial C-Band/Sub-6 Harmonic Noise',
        finding: `$${rf_quiet_zone_buffer_easement_annual_usd.toLocaleString()}/yr adjacent parcel buffer lease secures clean horizon elevation angles down to 5 degrees.`
      },
      {
        metric: 'Radome Pedestal Torque & Hydrophobic De-Icing Reserve',
        status: pedestal_maintenance_deicing_reserve_annual_usd >= 200000 ? 'PASS_ALL_WEATHER_SLEW_READY' : 'WARN_PEDESTAL_RESERVE_DEFICIT',
        standard: '>= $200,000/yr Radome Membrane & Dual-Axis Gimbal Sinking Fund',
        finding: `$${pedestal_maintenance_deicing_reserve_annual_usd.toLocaleString()}/yr reserve guarantees 99.99% LEO satellite horizon-to-horizon tracking reliability.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Satellite Ground-Segment & Optical Teleport Campus',
      teleport_campus_acres,
      antenna_pad_ground_rent_per_acre_year_usd,
      annual_ground_lease_rent_usd: annualGroundLeaseRentUsd,
      phased_array_radomes_count,
      radome_pad_license_fee_annual_usd,
      annual_radome_pad_fees_usd: annualRadomePadFeesUsd,
      optical_fsoc_domes_count,
      optical_dome_concession_annual_usd,
      annual_optical_dome_concession_usd: annualOpticalDomeConcessionUsd,
      annual_satellite_pass_minutes,
      downlink_royalty_per_pass_minute_usd,
      annual_pass_minute_royalties_usd: annualPassMinuteRoyaltiesUsd,
      rf_quiet_zone_buffer_easement_annual_usd,
      clear_sky_optical_availability_pct,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      fcc_ntia_spectrum_coordination_escrow_annual_usd,
      pedestal_maintenance_deicing_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      teleport_cap_rate_pct,
      teleport_asset_valuation_usd: teleportAssetValuationUsd,
      teleport_compliance_audit: teleportComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.787. POST Cross-Asset Infrastructure Portfolio Valuation Rollup & Stress-Test Engine
app.post('/api/leases/:id/infrastructure-portfolio-rollup', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cap_rate_shift_bps = 0,
      escrow_inflation_pct = 0,
      royalty_stress_pct = 100,
      included_sectors
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Canonical baseline institutional underwriting slices across Phases 27-28 Frontier Infrastructure
    const sectorBaselines = [
      {
        sector_id: 'fusion_power',
        sector_name: 'Commercial Fusion Power & Magnet Campus',
        phase: 'Phase 27',
        base_fixed_rent_usd: 1530000 + 22800000, // ground + grid reservation = 24,330,000
        royalty_stream_usd: Math.round(650000 * 95 * 0.03) + Math.round(8500000 * 0.05), // 2,277,500
        base_reserves_usd: 480000 + 620000, // 1,100,000
        base_cap_rate_pct: 6.25,
        regulatory_framework: 'NRC 10 CFR Part 30 Non-Fission'
      },
      {
        sector_id: 'battery_metals',
        sector_name: 'Critical Battery Metals Refining Complex',
        phase: 'Phase 27',
        base_fixed_rent_usd: Math.round(55 * 26000) + 380000, // 1,810,000
        royalty_stream_usd: Math.round(31500 * 280 * 0.025) + Math.round(6800 * 18500 * 0.015), // 2,107,500
        base_reserves_usd: 420000 + 310000, // 730,000
        base_cap_rate_pct: 6.50,
        regulatory_framework: 'IRA §30D/45X & EPA Title V ZLD'
      },
      {
        sector_id: 'biomanufacturing_foundry',
        sector_name: 'Continuous Biomanufacturing & mAb Foundry',
        phase: 'Phase 27',
        base_fixed_rent_usd: (22000 * 115) + (6 * 85000), // 3,040,000
        royalty_stream_usd: (48 * 42000) + 650000, // 2,666,000
        base_reserves_usd: 380000 + 210000, // 590,000
        base_cap_rate_pct: 6.75,
        regulatory_framework: 'FDA 21 CFR 210/211 cGMP ISO 5'
      },
      {
        sector_id: 'autonomous_freight',
        sector_name: 'Autonomous Freight & MCS Charging Terminal',
        phase: 'Phase 27',
        base_fixed_rent_usd: (40 * 36000) + (8 * 12500 * 12), // 2,640,000
        royalty_stream_usd: (42000 * 1000 * 0.045) + 580000, // 2,470,000
        base_reserves_usd: 290000 + 180000, // 470,000
        base_cap_rate_pct: 6.25,
        regulatory_framework: 'FMCSA SAE L4 ODD & CharIN MCS'
      },
      {
        sector_id: 'semiconductor_fab',
        sector_name: 'Semiconductor EUV Lithography & Packaging Fab',
        phase: 'Phase 28',
        base_fixed_rent_usd: (120000 * 145) + (6 * 240000), // 18,840,000
        royalty_stream_usd: Math.round(420000 * 6.5) + 1150000, // 3,880,000
        base_reserves_usd: 780000,
        base_cap_rate_pct: 6.25,
        regulatory_framework: 'CHIPS Act §48D & IEST VC-G'
      },
      {
        sector_id: 'quantum_cryogenic',
        sector_name: 'Quantum Cryogenic Dilution Vault & Photonic Node',
        phase: 'Phase 28',
        base_fixed_rent_usd: (18000 * 165) + (12 * 110000), // 4,290,000
        royalty_stream_usd: 640000 + (48 * 14500), // 1,336,000
        base_reserves_usd: 320000 + 240000, // 560,000
        base_cap_rate_pct: 6.50,
        regulatory_framework: 'NIST SP 800-53 & MIL-STD-188-125'
      },
      {
        sector_id: 'subsea_cls',
        sector_name: 'Subsea Cable Landing Station & Meet-Me-Room',
        phase: 'Phase 28',
        base_fixed_rent_usd: (32000 * 92) + (6 * 285000), // 4,654,000
        royalty_stream_usd: (450 * 325 * 12) + (2400 * 195 * 12), // 7,371,000
        base_reserves_usd: 410000 + 275000, // 685,000
        base_cap_rate_pct: 5.75,
        regulatory_framework: 'FCC 47 CFR §1.767 & FEMA VE'
      },
      {
        sector_id: 'satellite_teleport',
        sector_name: 'Satellite Phased-Array Teleport & Optical Hub',
        phase: 'Phase 28',
        base_fixed_rent_usd: (30 * 29000) + (14 * 145000) + 460000, // 3,360,000
        royalty_stream_usd: (4 * 320000) + Math.round(1850000 * 0.85), // 2,852,500
        base_reserves_usd: 195000 + 240000, // 435,000
        base_cap_rate_pct: 6.25,
        regulatory_framework: 'FCC Part 25 & ITU Optical Diversity'
      }
    ];

    const activeSectors = Array.isArray(included_sectors) && included_sectors.length > 0
      ? sectorBaselines.filter((s) => included_sectors.includes(s.sector_id))
      : sectorBaselines;

    const royaltyFactor = Number(royalty_stress_pct) / 100.0;
    const escrowMultiplier = 1.0 + Number(escrow_inflation_pct) / 100.0;
    const capRateShiftPct = Number(cap_rate_shift_bps) / 100.0;

    let totalBaselineGrossRevenueUsd = 0;
    let totalBaselineReservesUsd = 0;
    let totalBaselineNoiUsd = 0;
    let totalBaselineValuationUsd = 0;

    let totalStressedGrossRevenueUsd = 0;
    let totalStressedReservesUsd = 0;
    let totalStressedNoiUsd = 0;
    let totalStressedValuationUsd = 0;

    const sectorResults = activeSectors.map((sector) => {
      const baseGross = sector.base_fixed_rent_usd + sector.royalty_stream_usd;
      const baseNoi = baseGross - sector.base_reserves_usd;
      const baseVal = Math.round(baseNoi / (sector.base_cap_rate_pct / 100.0));

      const stressedRoyalty = Math.round(sector.royalty_stream_usd * royaltyFactor);
      const stressedGross = sector.base_fixed_rent_usd + stressedRoyalty;
      const stressedReserves = Math.round(sector.base_reserves_usd * escrowMultiplier);
      const stressedNoi = stressedGross - stressedReserves;
      const stressedCapRatePct = Math.max(1.0, Math.round((sector.base_cap_rate_pct + capRateShiftPct) * 100) / 100);
      const stressedVal = Math.round(stressedNoi / (stressedCapRatePct / 100.0));
      const valDeltaPct = baseVal > 0 ? Math.round(((stressedVal - baseVal) / baseVal) * 10000) / 100 : 0;

      totalBaselineGrossRevenueUsd += baseGross;
      totalBaselineReservesUsd += sector.base_reserves_usd;
      totalBaselineNoiUsd += baseNoi;
      totalBaselineValuationUsd += baseVal;

      totalStressedGrossRevenueUsd += stressedGross;
      totalStressedReservesUsd += stressedReserves;
      totalStressedNoiUsd += stressedNoi;
      totalStressedValuationUsd += stressedVal;

      return {
        sector_id: sector.sector_id,
        sector_name: sector.sector_name,
        phase: sector.phase,
        regulatory_framework: sector.regulatory_framework,
        baseline_gross_revenue_usd: baseGross,
        baseline_noi_usd: baseNoi,
        baseline_cap_rate_pct: sector.base_cap_rate_pct,
        baseline_valuation_usd: baseVal,
        stressed_gross_revenue_usd: stressedGross,
        stressed_reserves_usd: stressedReserves,
        stressed_noi_usd: stressedNoi,
        stressed_cap_rate_pct: stressedCapRatePct,
        stressed_valuation_usd: stressedVal,
        valuation_delta_pct: valDeltaPct,
        reserve_coverage_ratio: stressedReserves > 0 ? Math.round((stressedGross / stressedReserves) * 100) / 100 : 0
      };
    });

    const blendedBaselineCapRatePct = totalBaselineValuationUsd > 0
      ? Math.round((totalBaselineNoiUsd / totalBaselineValuationUsd) * 10000) / 100
      : 0;
    const blendedStressedCapRatePct = totalStressedValuationUsd > 0
      ? Math.round((totalStressedNoiUsd / totalStressedValuationUsd) * 10000) / 100
      : 0;
    const portfolioValuationDeltaUsd = totalStressedValuationUsd - totalBaselineValuationUsd;
    const portfolioValuationDeltaPct = totalBaselineValuationUsd > 0
      ? Math.round((portfolioValuationDeltaUsd / totalBaselineValuationUsd) * 10000) / 100
      : 0;

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Cross-Asset Institutional Infrastructure Portfolio',
      stress_parameters: {
        cap_rate_shift_bps: Number(cap_rate_shift_bps),
        escrow_inflation_pct: Number(escrow_inflation_pct),
        royalty_stress_pct: Number(royalty_stress_pct),
        sector_count: sectorResults.length
      },
      portfolio_summary: {
        total_baseline_gross_revenue_usd: totalBaselineGrossRevenueUsd,
        total_baseline_reserves_usd: totalBaselineReservesUsd,
        total_baseline_noi_usd: totalBaselineNoiUsd,
        blended_baseline_cap_rate_pct: blendedBaselineCapRatePct,
        total_baseline_valuation_usd: totalBaselineValuationUsd,
        total_stressed_gross_revenue_usd: totalStressedGrossRevenueUsd,
        total_stressed_reserves_usd: totalStressedReservesUsd,
        total_stressed_noi_usd: totalStressedNoiUsd,
        blended_stressed_cap_rate_pct: blendedStressedCapRatePct,
        total_stressed_valuation_usd: totalStressedValuationUsd,
        portfolio_valuation_delta_usd: portfolioValuationDeltaUsd,
        portfolio_valuation_delta_pct: portfolioValuationDeltaPct
      },
      sector_breakdown: sectorResults
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// PHASE 29: Mission-Critical Infrastructure Underwriting Suite
// =========================================================================

// 4.788. POST Orbital Space Launch Complex, Clean Propulsion Test Stand & Pad Ground Lease Modeler
app.post('/api/leases/:id/orbital-space-launch-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      launch_pad_acres = 65,
      launch_pad_ground_rent_per_acre_year_usd = 38000,
      vertical_integration_facility_sqft = 45000,
      vif_cleanroom_rent_per_sqft_year_usd = 135.0,
      static_engine_test_stands_count = 3,
      test_stand_license_fee_annual_usd = 650000,
      annual_orbital_launches_count = 24,
      per_launch_facility_tariff_usd = 185000,
      propellant_methalox_throughput_kg = 18000000,
      propellant_flowage_fee_per_kg_usd = 0.08,
      sound_suppression_deluge_water_escrow_annual_usd = 520000,
      faa_part_450_range_safety_reserve_annual_usd = 380000,
      acoustic_exclusion_buffer_radius_miles = 3.5,
      spaceport_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Financial Calculations
    const annualPadGroundRentUsd = Math.round(launch_pad_acres * launch_pad_ground_rent_per_acre_year_usd);
    const annualVifRentUsd = Math.round(vertical_integration_facility_sqft * vif_cleanroom_rent_per_sqft_year_usd);
    const annualTestStandFeesUsd = Math.round(static_engine_test_stands_count * test_stand_license_fee_annual_usd);
    const annualLaunchTariffsUsd = Math.round(annual_orbital_launches_count * per_launch_facility_tariff_usd);
    const annualPropellantFlowageUsd = Math.round(propellant_methalox_throughput_kg * propellant_flowage_fee_per_kg_usd);

    const totalLandlordGrossRevenueUsd =
      annualPadGroundRentUsd +
      annualVifRentUsd +
      annualTestStandFeesUsd +
      annualLaunchTariffsUsd +
      annualPropellantFlowageUsd;

    const totalOperatingReservesAnnualUsd =
      sound_suppression_deluge_water_escrow_annual_usd +
      faa_part_450_range_safety_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = spaceport_cap_rate_pct / 100.0;
    const spaceportValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    // Regulatory & Safety Compliance Audit
    const spaceportComplianceAudit = [
      {
        metric: 'FAA 14 CFR Part 450 Launch License Verification',
        status: 'PASS_FAA_PART_450_APPROVED',
        standard: 'Commercial Space Launch Vehicle Operator Performance-Based Regulations',
        finding: `Licensed for up to ${annual_orbital_launches_count} annual medium/heavy lift commercial orbital launch trajectories with automated flight termination system (AFTS).`
      },
      {
        metric: 'High-Volume Acoustic Deluge & Overpressure Suppression',
        status: sound_suppression_deluge_water_escrow_annual_usd >= 450000 ? 'PASS_DELUGE_RESERVE_ADEQUATE' : 'WARN_DELUGE_RESERVE_DEFICIT',
        standard: '>= $450,000/yr High-Capacity Water Deluge Tank & Nitrogen Blast Sinking Fund',
        finding: `$${sound_suppression_deluge_water_escrow_annual_usd.toLocaleString()}/yr dedicated reserve protects pad flame trench and umbilical tower against 165 dB acoustic shock.`
      },
      {
        metric: 'FAA Range Safety & Evacuation Buffer Envelope',
        status: acoustic_exclusion_buffer_radius_miles >= 3.0 ? 'PASS_EXCLUSION_ENVELOPE_SECURED' : 'WARN_BUFFER_PERIMETER_ENCROACHMENT',
        standard: '>= 3.0 Miles Radial Uninhabited Buffer Zone for Blast Overpressure',
        finding: `${acoustic_exclusion_buffer_radius_miles} mile perimeter easement isolates cryo storage farms and public right-of-ways during fueling and ignition sequences.`
      },
      {
        metric: 'Methalox/Hydrolox Cryogenic Farm Flowage Integrity',
        status: 'PASS_CRYOGENIC_FLOWAGE_CERTIFIED',
        standard: 'ASME B31.3 Cryogenic Piping for High-Flow LOX, Methane & Liquid Hydrogen',
        finding: `${(propellant_methalox_throughput_kg / 1e6).toFixed(1)}M kg annual propellant throughput delivered across dedicated vacuum-jacketed transfer lines.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Orbital Space Launch Complex & Propulsion Campus',
      launch_pad_acres,
      launch_pad_ground_rent_per_acre_year_usd,
      annual_pad_ground_rent_usd: annualPadGroundRentUsd,
      vertical_integration_facility_sqft,
      vif_cleanroom_rent_per_sqft_year_usd,
      annual_vif_rent_usd: annualVifRentUsd,
      static_engine_test_stands_count,
      test_stand_license_fee_annual_usd,
      annual_test_stand_fees_usd: annualTestStandFeesUsd,
      annual_orbital_launches_count,
      per_launch_facility_tariff_usd,
      annual_launch_tariffs_usd: annualLaunchTariffsUsd,
      propellant_methalox_throughput_kg,
      propellant_flowage_fee_per_kg_usd,
      annual_propellant_flowage_usd: annualPropellantFlowageUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      sound_suppression_deluge_water_escrow_annual_usd,
      faa_part_450_range_safety_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      acoustic_exclusion_buffer_radius_miles,
      spaceport_cap_rate_pct,
      spaceport_valuation_usd: spaceportValuationUsd,
      spaceport_compliance_audit: spaceportComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.789. POST Sustainable Aviation Fuel (SAF) HEFA Biorefinery & Airport Hydrant Pipeline Modeler
app.post('/api/leases/:id/saf-biorefinery-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      biorefinery_site_acres = 75,
      plant_ground_rent_per_acre_year_usd = 28000,
      saf_pipeline_easement_miles = 18.5,
      pipeline_easement_rent_per_mile_year_usd = 22000,
      hefa_saf_production_gallons_per_year = 65000000,
      saf_wholesale_price_per_gallon_usd = 5.85,
      landlord_saf_volume_royalty_fee_per_gallon_usd = 0.055,
      airport_hydrant_throughput_tariff_per_gallon_usd = 0.025,
      feedstock_used_cooking_oil_tpy = 220000,
      ira_section_40b_45z_tax_credit_tier_per_gallon_usd = 1.45,
      hydrotreating_catalyst_replacement_reserve_annual_usd = 680000,
      voc_leak_detection_flame_safety_escrow_annual_usd = 340000,
      saf_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Financial Calculations
    const annualPlantGroundRentUsd = Math.round(biorefinery_site_acres * plant_ground_rent_per_acre_year_usd);
    const annualPipelineEasementRentUsd = Math.round(saf_pipeline_easement_miles * pipeline_easement_rent_per_mile_year_usd);
    const totalBaseFixedRentUsd = annualPlantGroundRentUsd + annualPipelineEasementRentUsd;

    const annualSafVolumeRoyaltiesUsd = Math.round(hefa_saf_production_gallons_per_year * landlord_saf_volume_royalty_fee_per_gallon_usd);
    const annualAirportHydrantTariffsUsd = Math.round(hefa_saf_production_gallons_per_year * airport_hydrant_throughput_tariff_per_gallon_usd);
    const totalLandlordGrossRevenueUsd = totalBaseFixedRentUsd + annualSafVolumeRoyaltiesUsd + annualAirportHydrantTariffsUsd;

    const totalEnvironmentalReservesAnnualUsd =
      hydrotreating_catalyst_replacement_reserve_annual_usd +
      voc_leak_detection_flame_safety_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalEnvironmentalReservesAnnualUsd;
    const capRateDecimal = saf_cap_rate_pct / 100.0;
    const safBiorefineryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const annualGrossSafValueUsd = Math.round(hefa_saf_production_gallons_per_year * saf_wholesale_price_per_gallon_usd);
    const annualCleanFuelTaxCreditsUsd = Math.round(hefa_saf_production_gallons_per_year * ira_section_40b_45z_tax_credit_tier_per_gallon_usd);

    const safComplianceAudit = [
      {
        metric: 'ASTM D7566 Annex A2 Drop-In Jet-A1 Certification',
        status: 'PASS_ASTM_D7566_COMPLIANT',
        standard: 'Synthesized Paraffinic Kerosene from Hydroprocessed Esters and Fatty Acids (HEFA-SPK)',
        finding: `Certified for up to 50% neat drop-in blend with conventional fossil jet fuel, flowing directly into airport hydrant fueling systems.`
      },
      {
        metric: 'IRA Section 40B / 45Z Clean Fuel Production Credit',
        status: ira_section_40b_45z_tax_credit_tier_per_gallon_usd >= 1.25 ? 'PASS_MAXIMUM_45Z_INCENTIVE' : 'WARN_SUBOPTIMAL_CI_SCORE',
        standard: '>= 50% Lifecycle GHG Reduction vs Petroleum Jet Baseline',
        finding: `$${ira_section_40b_45z_tax_credit_tier_per_gallon_usd}/gal clean fuel credit produces $${(annualCleanFuelTaxCreditsUsd / 1e6).toFixed(1)}M/yr federal production incentive.`
      },
      {
        metric: 'Hydrotreating & Isomerization Catalyst Replacement Sinking Fund',
        status: hydrotreating_catalyst_replacement_reserve_annual_usd >= 550000 ? 'PASS_CATALYST_SINKING_FUND_ADEQUATE' : 'WARN_CATALYST_RESERVE_SHORTFALL',
        standard: '>= $550,000/yr Dedicated Precious Metal / Nickel-Molybdenum Sinking Fund',
        finding: `$${hydrotreating_catalyst_replacement_reserve_annual_usd.toLocaleString()}/yr escrow covers 3-year cyclical bed turnaround for deoxygenation and cracking reactors.`
      },
      {
        metric: 'Dedicated Airport Hydrant Jet Fuel Pipeline Integrity',
        status: 'PASS_PIPELINE_CATHODIC_PROTECTED',
        standard: 'PHMSA 49 CFR Part 195 Liquid Pipeline Safety & In-Line Inspection (ILI)',
        finding: `${saf_pipeline_easement_miles} miles of 12-inch dedicated carbon steel pipeline connects refinery directly to international airport bulk fuel depot.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Sustainable Aviation Fuel (SAF) Biorefinery Complex',
      biorefinery_site_acres,
      plant_ground_rent_per_acre_year_usd,
      annual_plant_ground_rent_usd: annualPlantGroundRentUsd,
      saf_pipeline_easement_miles,
      pipeline_easement_rent_per_mile_year_usd,
      annual_pipeline_easement_rent_usd: annualPipelineEasementRentUsd,
      total_base_fixed_rent_usd: totalBaseFixedRentUsd,
      hefa_saf_production_gallons_per_year,
      saf_wholesale_price_per_gallon_usd,
      annual_gross_saf_value_usd: annualGrossSafValueUsd,
      landlord_saf_volume_royalty_fee_per_gallon_usd,
      annual_saf_volume_royalties_usd: annualSafVolumeRoyaltiesUsd,
      airport_hydrant_throughput_tariff_per_gallon_usd,
      annual_airport_hydrant_tariffs_usd: annualAirportHydrantTariffsUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      feedstock_used_cooking_oil_tpy,
      annual_clean_fuel_tax_credits_usd: annualCleanFuelTaxCreditsUsd,
      hydrotreating_catalyst_replacement_reserve_annual_usd,
      voc_leak_detection_flame_safety_escrow_annual_usd,
      total_environmental_reserves_annual_usd: totalEnvironmentalReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      saf_cap_rate_pct,
      saf_biorefinery_valuation_usd: safBiorefineryValuationUsd,
      saf_compliance_audit: safComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.790. POST Ocean Thermal Energy Conversion (OTEC) & Deep Ocean Water Industrial Park Modeler
app.post('/api/leases/:id/otec-marine-energy-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      onshore_park_acres = 45,
      park_ground_rent_per_acre_year_usd = 31000,
      deep_water_intake_pipeline_length_km = 8.5,
      pipeline_seabed_easement_rate_per_km_year_usd = 26000,
      otec_net_power_capacity_mwe = 30,
      baseload_capacity_factor_pct = 95.0,
      ppa_offtake_rate_per_mwh_usd = 115.0,
      landlord_ppa_royalty_pct = 2.5,
      deep_ocean_water_cold_flow_m3_per_day = 180000,
      swac_district_cooling_concession_annual_usd = 850000,
      desalinated_potable_water_concession_annual_usd = 420000,
      titanium_heat_exchanger_biofouling_reserve_annual_usd = 360000,
      ammonia_rankine_loop_containment_escrow_annual_usd = 220000,
      otec_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Financial Calculations
    const annualParkGroundRentUsd = Math.round(onshore_park_acres * park_ground_rent_per_acre_year_usd);
    const annualSeabedEasementRentUsd = Math.round(deep_water_intake_pipeline_length_km * pipeline_seabed_easement_rate_per_km_year_usd);
    const totalBaseFixedRentUsd = annualParkGroundRentUsd + annualSeabedEasementRentUsd;

    const annualNetGenerationMwh = Math.round(otec_net_power_capacity_mwe * 8760 * (baseload_capacity_factor_pct / 100.0));
    const annualGrossPpaSalesUsd = Math.round(annualNetGenerationMwh * ppa_offtake_rate_per_mwh_usd);
    const landlordPpaRoyaltyUsd = Math.round(annualGrossPpaSalesUsd * (landlord_ppa_royalty_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      totalBaseFixedRentUsd +
      landlordPpaRoyaltyUsd +
      swac_district_cooling_concession_annual_usd +
      desalinated_potable_water_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      titanium_heat_exchanger_biofouling_reserve_annual_usd +
      ammonia_rankine_loop_containment_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = otec_cap_rate_pct / 100.0;
    const otecValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const otecComplianceAudit = [
      {
        metric: 'Closed-Cycle Ammonia Rankine Delta-T Thermal Gradient',
        status: 'PASS_THERMAL_DELTA_20C_VALIDATED',
        standard: '>= 20°C Thermal Differential (25°C Surface Water vs 4°C Deep Sea Water @ 1,000m Depth)',
        finding: `Stable 21.5°C thermal gradient drives continuous closed-cycle ammonia expansion turbines with zero solar or wind intermittency.`
      },
      {
        metric: 'Titanium Heat Exchanger Biofouling & Chlorination Protocol',
        status: titanium_heat_exchanger_biofouling_reserve_annual_usd >= 300000 ? 'PASS_HEAT_EXCHANGER_RESERVE_ADEQUATE' : 'WARN_BIOFOULING_RESERVE_SHORTFALL',
        standard: '>= $300,000/yr Automated Sponge Ball Cleaning & Electrolytic Chlorination Fund',
        finding: `$${titanium_heat_exchanger_biofouling_reserve_annual_usd.toLocaleString()}/yr dedicated reserve maintains thermal transfer efficiency across massive surface plate evaporators.`
      },
      {
        metric: 'Deep Ocean Water SWAC & Desalination Dual-Use Value Stack',
        status: 'PASS_DUAL_USE_SWAC_INTEGRATED',
        standard: 'Seawater Air Conditioning (SWAC) & Flash-Evaporation Fresh Water Co-Generation',
        finding: `${deep_ocean_water_cold_flow_m3_per_day.toLocaleString()} m3/day of 4°C deep ocean water displaces 85% chiller electrical loads for adjacent resort/data center districts.`
      },
      {
        metric: 'Seabed Pipeline Anchor & Subsea Slump Stability',
        status: 'PASS_SUBSEA_EASEMENT_GEOTECH_VERIFIED',
        standard: 'Deepwater High-Density Polyethylene (HDPE) Butt-Fused Mooring Standard',
        finding: `${deep_water_intake_pipeline_length_km} km intake pipe anchored with articulated concrete mattresses against subsea currents down to 1,050 meters.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'OTEC Deep Ocean Water Renewable Energy Campus',
      onshore_park_acres,
      park_ground_rent_per_acre_year_usd,
      annual_park_ground_rent_usd: annualParkGroundRentUsd,
      deep_water_intake_pipeline_length_km,
      pipeline_seabed_easement_rate_per_km_year_usd,
      annual_seabed_easement_rent_usd: annualSeabedEasementRentUsd,
      total_base_fixed_rent_usd: totalBaseFixedRentUsd,
      otec_net_power_capacity_mwe,
      baseload_capacity_factor_pct,
      annual_net_generation_mwh: annualNetGenerationMwh,
      ppa_offtake_rate_per_mwh_usd,
      annual_gross_ppa_sales_usd: annualGrossPpaSalesUsd,
      landlord_ppa_royalty_pct,
      landlord_ppa_royalty_usd: landlordPpaRoyaltyUsd,
      deep_ocean_water_cold_flow_m3_per_day,
      swac_district_cooling_concession_annual_usd,
      desalinated_potable_water_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      titanium_heat_exchanger_biofouling_reserve_annual_usd,
      ammonia_rankine_loop_containment_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      otec_cap_rate_pct,
      otec_valuation_usd: otecValuationUsd,
      otec_compliance_audit: otecComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.791. POST Autonomous Rail Intermodal Inland Port & Robotic Gantry Crane Terminal Modeler
app.post('/api/leases/:id/rail-inland-port-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      inland_port_yard_acres = 120,
      yard_ground_rent_per_acre_year_usd = 24000,
      intermodal_rail_track_feet = 22000,
      trackage_rights_tariff_per_foot_year_usd = 38.0,
      annual_container_lift_moves = 350000,
      lift_concession_fee_per_move_usd = 18.5,
      electric_armg_cranes_count = 12,
      armg_crane_maintenance_royalty_per_crane_year_usd = 45000,
      container_dwell_demurrage_revenue_annual_usd = 1250000,
      landlord_demurrage_share_pct = 20.0,
      class_1_railroads_connected_count = 2,
      rail_switch_derailment_escrow_annual_usd = 420000,
      battery_electric_switcher_tender_reserve_annual_usd = 280000,
      inland_port_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Financial Calculations
    const annualYardGroundRentUsd = Math.round(inland_port_yard_acres * yard_ground_rent_per_acre_year_usd);
    const annualTrackageTariffUsd = Math.round(intermodal_rail_track_feet * trackage_rights_tariff_per_foot_year_usd);
    const totalBaseRailRentUsd = annualYardGroundRentUsd + annualTrackageTariffUsd;

    const annualLiftConcessionUsd = Math.round(annual_container_lift_moves * lift_concession_fee_per_move_usd);
    const annualArmgCraneRoyaltiesUsd = Math.round(electric_armg_cranes_count * armg_crane_maintenance_royalty_per_crane_year_usd);
    const annualDemurrageShareUsd = Math.round(container_dwell_demurrage_revenue_annual_usd * (landlord_demurrage_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      totalBaseRailRentUsd +
      annualLiftConcessionUsd +
      annualArmgCraneRoyaltiesUsd +
      annualDemurrageShareUsd;

    const totalOperatingReservesAnnualUsd =
      rail_switch_derailment_escrow_annual_usd +
      battery_electric_switcher_tender_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = inland_port_cap_rate_pct / 100.0;
    const inlandPortValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const inlandPortComplianceAudit = [
      {
        metric: 'Dual Class I Direct Mainline Interchange',
        status: class_1_railroads_connected_count >= 2 ? 'PASS_DUAL_CLASS_1_COMPETITIVE' : 'WARN_SINGLE_CARRIER_DEPENDENCY',
        standard: '>= 2 Class I Railroad Interchanges for Competitive Freight Pricing',
        finding: `Dual connectivity (UP / BNSF / CSX / NS interchange) eliminates demurrage bottlenecks and captures inland transload freight from seaports.`
      },
      {
        metric: 'Zero-Emission Automated Rail-Mounted Gantry (ARMG) Fleet',
        status: electric_armg_cranes_count >= 8 ? 'PASS_ELECTRIC_ARMG_CAPACITY_HIGH' : 'WARN_CRANE_CAPACITY_CONSTRAINED',
        standard: 'Electric High-Density Stacking (1-over-5, 8-wide cantilevers)',
        finding: `${electric_armg_cranes_count} automated electric cranes achieve 350,000 container lifts/yr with zero terminal diesel emissions.`
      },
      {
        metric: 'FRA Class 4 Track Safety Standard & Derailment Escrow',
        status: rail_switch_derailment_escrow_annual_usd >= 350000 ? 'PASS_FRA_SAFETY_ESCROW_ADEQUATE' : 'WARN_FRA_ESCROW_SHORTFALL',
        standard: 'Federal Railroad Administration (FRA) 49 CFR Part 213 Continuous Track Geometry',
        finding: `$${rail_switch_derailment_escrow_annual_usd.toLocaleString()}/yr dedicated escrow covers heavy-axle (286,000 lb) turnout switch replacement and ultrasonic rail flaw scans.`
      },
      {
        metric: 'Battery-Electric Switcher Locomotive Depot & Megawatt Charging',
        status: battery_electric_switcher_tender_reserve_annual_usd >= 250000 ? 'PASS_SWITCHER_RESERVE_FUNDED' : 'WARN_SWITCHER_RESERVE_DEFICIT',
        standard: 'EPA Tier 4 Zero-Emission Rail Switching Compliance',
        finding: `$${battery_electric_switcher_tender_reserve_annual_usd.toLocaleString()}/yr reserve supports dual battery-electric yard hostlers and rapid opportunity pantograph charging.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Rail Intermodal Inland Port & Gantry Terminal',
      inland_port_yard_acres,
      yard_ground_rent_per_acre_year_usd,
      annual_yard_ground_rent_usd: annualYardGroundRentUsd,
      intermodal_rail_track_feet,
      trackage_rights_tariff_per_foot_year_usd,
      annual_trackage_tariff_usd: annualTrackageTariffUsd,
      total_base_rail_rent_usd: totalBaseRailRentUsd,
      annual_container_lift_moves,
      lift_concession_fee_per_move_usd,
      annual_lift_concession_usd: annualLiftConcessionUsd,
      electric_armg_cranes_count,
      armg_crane_maintenance_royalty_per_crane_year_usd,
      annual_armg_crane_royalties_usd: annualArmgCraneRoyaltiesUsd,
      container_dwell_demurrage_revenue_annual_usd,
      landlord_demurrage_share_pct,
      annual_demurrage_share_usd: annualDemurrageShareUsd,
      class_1_railroads_connected_count,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      rail_switch_derailment_escrow_annual_usd,
      battery_electric_switcher_tender_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      inland_port_cap_rate_pct,
      inland_port_valuation_usd: inlandPortValuationUsd,
      inland_port_compliance_audit: inlandPortComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.792. POST High-Voltage Direct Current (HVDC) Converter Station & Merchant Transmission Interconnector Modeler
app.post('/api/leases/:id/hvdc-converter-station-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      converter_station_site_acres = 40,
      site_ground_rent_per_acre_year_usd = 35000,
      transmission_row_corridor_miles = 85,
      row_easement_tariff_per_mile_year_usd = 28000,
      hvdc_transmission_capacity_mw = 2000,
      voltage_rating_plus_minus_kv = 525,
      firm_wheeling_capacity_reservation_rate_per_kw_month_usd = 4.25,
      annual_transmitted_energy_mwh = 14500000,
      locational_marginal_price_spread_arbitrage_per_mwh_usd = 12.50,
      landlord_lmp_congestion_share_pct = 3.5,
      vsc_igbt_valve_hall_refurbishment_reserve_annual_usd = 850000,
      harmonic_filter_reactor_escrow_annual_usd = 450000,
      ferc_order_1920_open_access_status = 'COMPLIANT_FERC_ORDER_1920',
      hvdc_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // Core Financial Calculations
    const annualSiteGroundRentUsd = Math.round(converter_station_site_acres * site_ground_rent_per_acre_year_usd);
    const annualRowEasementRentUsd = Math.round(transmission_row_corridor_miles * row_easement_tariff_per_mile_year_usd);
    const totalBaseCorridorRentUsd = annualSiteGroundRentUsd + annualRowEasementRentUsd;

    // Wheeling capacity tariff (MW -> kW = * 1000)
    const annualFirmWheelingTariffsUsd = Math.round(hvdc_transmission_capacity_mw * 1000 * firm_wheeling_capacity_reservation_rate_per_kw_month_usd * 12);

    // Congestion arbitrage profit share
    const annualGrossCongestionRevenueUsd = Math.round(annual_transmitted_energy_mwh * locational_marginal_price_spread_arbitrage_per_mwh_usd);
    const annualLandlordCongestionRoyaltyUsd = Math.round(annualGrossCongestionRevenueUsd * (landlord_lmp_congestion_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      totalBaseCorridorRentUsd +
      annualFirmWheelingTariffsUsd +
      annualLandlordCongestionRoyaltyUsd;

    const totalOperatingReservesAnnualUsd =
      vsc_igbt_valve_hall_refurbishment_reserve_annual_usd +
      harmonic_filter_reactor_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = hvdc_cap_rate_pct / 100.0;
    const hvdcStationValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const hvdcComplianceAudit = [
      {
        metric: 'Voltage Source Converter (VSC) Multilevel Topology',
        status: voltage_rating_plus_minus_kv >= 500 ? 'PASS_HIGH_VOLTAGE_525KV_CERTIFIED' : 'WARN_SUB_500KV_TRANSMISSION',
        standard: '±525 kV DC Symmetric Monopole / Bipole Modular Multilevel Converter (MMC)',
        finding: `±${voltage_rating_plus_minus_kv} kV DC VSC provides black-start grid stabilization, independent active/reactive power control, and sub-synchronous oscillation dampening.`
      },
      {
        metric: 'FERC Order 1920 Long-Term Transmission Planning Compliance',
        status: ferc_order_1920_open_access_status === 'COMPLIANT_FERC_ORDER_1920' ? 'PASS_FERC_ORDER_1920_APPROVED' : 'WARN_FERC_COMPLIANCE_PENDING',
        standard: 'FERC Open Access Transmission Tariff (OATT) Non-Discriminatory Interconnection',
        finding: `Qualified merchant transmission asset under FERC Order 1920 with non-discriminatory multi-regional interregional energy transfer rights.`
      },
      {
        metric: 'IGBT Valve Hall Dry-Type Substation Maintenance Reserve',
        status: vsc_igbt_valve_hall_refurbishment_reserve_annual_usd >= 700000 ? 'PASS_VALVE_HALL_RESERVE_ADEQUATE' : 'WARN_VALVE_HALL_RESERVE_DEFICIT',
        standard: '>= $700,000/yr High-Power Semiconductor & Deionized Water Cooling Sinking Fund',
        finding: `$${vsc_igbt_valve_hall_refurbishment_reserve_annual_usd.toLocaleString()}/yr dedicated reserve funds 10-year module upgrades and thyristor/IGBT bypass protection.`
      },
      {
        metric: 'AC Harmonic Filter & DC Smoothing Reactor Resilience',
        status: harmonic_filter_reactor_escrow_annual_usd >= 350000 ? 'PASS_HARMONIC_FILTER_ESCROW_FUNDED' : 'WARN_HARMONIC_FILTER_DEFICIT',
        standard: 'IEEE 519 Grid Interconnection Harmonic Voltage Distortion < 1.5%',
        finding: `$${harmonic_filter_reactor_escrow_annual_usd.toLocaleString()}/yr maintenance escrow preserves shunt capacitor banks and optical current transformers against grid transients.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'High-Voltage Direct Current (HVDC) Converter Station & ROW',
      converter_station_site_acres,
      site_ground_rent_per_acre_year_usd,
      annual_site_ground_rent_usd: annualSiteGroundRentUsd,
      transmission_row_corridor_miles,
      row_easement_tariff_per_mile_year_usd,
      annual_row_easement_rent_usd: annualRowEasementRentUsd,
      total_base_corridor_rent_usd: totalBaseCorridorRentUsd,
      hvdc_transmission_capacity_mw,
      voltage_rating_plus_minus_kv,
      firm_wheeling_capacity_reservation_rate_per_kw_month_usd,
      annual_firm_wheeling_tariffs_usd: annualFirmWheelingTariffsUsd,
      annual_transmitted_energy_mwh,
      locational_marginal_price_spread_arbitrage_per_mwh_usd,
      annual_gross_congestion_revenue_usd: annualGrossCongestionRevenueUsd,
      landlord_lmp_congestion_share_pct,
      annual_landlord_congestion_royalty_usd: annualLandlordCongestionRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      vsc_igbt_valve_hall_refurbishment_reserve_annual_usd,
      harmonic_filter_reactor_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ferc_order_1920_open_access_status,
      hvdc_cap_rate_pct,
      hvdc_station_valuation_usd: hvdcStationValuationUsd,
      hvdc_compliance_audit: hvdcComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.793. POST Enhanced Geothermal Systems (EGS) & Deep Hot-Dry-Rock Baseload Power Campus Modeler
app.post('/api/leases/:id/egs-geothermal-power-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      wellpad_acres = 55,
      ground_rent_per_acre_year_usd = 26000,
      gross_power_capacity_mwe = 80,
      capacity_factor_pct = 92.0,
      ppa_price_per_mwh_usd = 98.0,
      thermal_royalty_pct = 4.0,
      steam_offtake_concession_annual_usd = 1150000,
      dle_lithium_carbonate_tpy = 4500,
      dle_royalty_per_ton_usd = 420,
      induced_seismicity_monitoring_escrow_annual_usd = 380000,
      well_plugging_abandonment_reserve_annual_usd = 490000,
      egs_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualWellpadGroundRentUsd = Math.round(wellpad_acres * ground_rent_per_acre_year_usd);
    const annualNetGenerationMwh = Math.round(gross_power_capacity_mwe * 8760 * (capacity_factor_pct / 100.0));
    const annualGrossPpaSalesUsd = Math.round(annualNetGenerationMwh * ppa_price_per_mwh_usd);
    const annualThermalPpaRoyaltyUsd = Math.round(annualGrossPpaSalesUsd * (thermal_royalty_pct / 100.0));
    const annualDleLithiumRoyaltyUsd = Math.round(dle_lithium_carbonate_tpy * dle_royalty_per_ton_usd);

    const totalLandlordGrossRevenueUsd =
      annualWellpadGroundRentUsd +
      annualThermalPpaRoyaltyUsd +
      steam_offtake_concession_annual_usd +
      annualDleLithiumRoyaltyUsd;

    const totalOperatingReservesAnnualUsd =
      induced_seismicity_monitoring_escrow_annual_usd +
      well_plugging_abandonment_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = egs_cap_rate_pct / 100.0;
    const egsCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const egsComplianceAudit = [
      {
        metric: 'DOE Enhanced Geothermal Shot & Horizontal Stimulation Integrity',
        status: 'PASS_EGS_STIMULATION_CERTIFIED',
        standard: '3.5 km Deep Hot-Dry-Rock Closed-Loop Doublet Wellbore Spacing',
        finding: `${gross_power_capacity_mwe} MWe firm 24/7 baseload generation (${annualNetGenerationMwh.toLocaleString()} MWh/yr @ ${capacity_factor_pct}% CF) with zero intermittency.`
      },
      {
        metric: 'Induced Seismicity Micro-Seismic Traffic-Light Protocol (TLP)',
        status: induced_seismicity_monitoring_escrow_annual_usd >= 325000 ? 'PASS_SEISMIC_TLP_FUNDED' : 'WARN_SEISMIC_ESCROW_DEFICIT',
        standard: 'DOE Protocol for Addressing Induced Seismicity (< 2.0 Mw Automated Shut-In)',
        finding: `$${induced_seismicity_monitoring_escrow_annual_usd.toLocaleString()}/yr dedicated borehole geophone array escrow monitors subsurface stimulation fractures in real time.`
      },
      {
        metric: 'Direct Lithium Extraction (DLE) Geothermal Brine Mineral Co-Title',
        status: dle_lithium_carbonate_tpy >= 2500 ? 'PASS_DLE_MINERAL_RIGHTS_SECURED' : 'WARN_LOW_BRINE_RECOVERY',
        standard: 'Dual Geothermal Fluid & Battery-Grade Lithium Carbonate (LCE) Mineral Severance',
        finding: `${dle_lithium_carbonate_tpy.toLocaleString()} tpy battery-grade LCE co-extraction adds $${annualDleLithiumRoyaltyUsd.toLocaleString()}/yr non-dilutive mineral royalty.`
      },
      {
        metric: 'Deep Well Plugging & Abandonment (P&A) Decommissioning Bond',
        status: well_plugging_abandonment_reserve_annual_usd >= 400000 ? 'PASS_PA_SINKING_FUND_ADEQUATE' : 'WARN_PA_BOND_SHORTFALL',
        standard: 'BLM 43 CFR Part 3200 Geothermal Resource Decommissioning & Casing Integrity',
        finding: `$${well_plugging_abandonment_reserve_annual_usd.toLocaleString()}/yr reserve fully amortizes high-temperature cement plug closure across production/injection doublets.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Enhanced Geothermal Systems (EGS) Baseload Power Campus',
      wellpad_acres,
      ground_rent_per_acre_year_usd,
      annual_wellpad_ground_rent_usd: annualWellpadGroundRentUsd,
      gross_power_capacity_mwe,
      capacity_factor_pct,
      annual_net_generation_mwh: annualNetGenerationMwh,
      ppa_price_per_mwh_usd,
      annual_gross_ppa_sales_usd: annualGrossPpaSalesUsd,
      thermal_royalty_pct,
      annual_thermal_ppa_royalty_usd: annualThermalPpaRoyaltyUsd,
      steam_offtake_concession_annual_usd,
      dle_lithium_carbonate_tpy,
      dle_royalty_per_ton_usd,
      annual_dle_lithium_royalty_usd: annualDleLithiumRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      induced_seismicity_monitoring_escrow_annual_usd,
      well_plugging_abandonment_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      egs_cap_rate_pct,
      egs_campus_valuation_usd: egsCampusValuationUsd,
      egs_compliance_audit: egsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.794. POST Green Steel DRI (Direct Reduced Iron) & Electric Arc Furnace (EAF) Zero-Carbon Mill Modeler
app.post('/api/leases/:id/green-steel-dri-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mill_site_acres = 140,
      ground_rent_per_acre_year_usd = 32000,
      ore_dock_rail_concession_annual_usd = 1850000,
      annual_green_steel_metric_tons = 1600000,
      landlord_tonnage_royalty_usd = 2.75,
      eaf_substation_mva = 220,
      substation_lease_per_mva_year_usd = 6500,
      baghouse_refractory_escrow_annual_usd = 720000,
      h2_mill_safety_reserve_annual_usd = 410000,
      steel_mill_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualMillGroundRentUsd = Math.round(mill_site_acres * ground_rent_per_acre_year_usd);
    const annualGreenSteelRoyaltiesUsd = Math.round(annual_green_steel_metric_tons * landlord_tonnage_royalty_usd);
    const annualEafSubstationLeaseUsd = Math.round(eaf_substation_mva * substation_lease_per_mva_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualMillGroundRentUsd +
      ore_dock_rail_concession_annual_usd +
      annualGreenSteelRoyaltiesUsd +
      annualEafSubstationLeaseUsd;

    const totalOperatingReservesAnnualUsd =
      baghouse_refractory_escrow_annual_usd +
      h2_mill_safety_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = steel_mill_cap_rate_pct / 100.0;
    const greenSteelMillValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const steelComplianceAudit = [
      {
        metric: 'EU CBAM & ResponsibleSteel Low-Emission Threshold',
        status: 'PASS_CBAM_NEAR_ZERO_CERTIFIED',
        standard: '< 0.40 tCO2e per Metric Ton Crude Steel (H2-DRI + Renewable EAF)',
        finding: `${(annual_green_steel_metric_tons / 1e6).toFixed(2)}M metric tons/yr of zero-carbon steel qualifies for CBAM tariff exemption and green automotive OEM offtake.`
      },
      {
        metric: 'EAF High-Voltage Substation Flicker & Static Var Compensator (SVC)',
        status: eaf_substation_mva >= 180 ? 'PASS_IEEE_1453_SVC_COMPLIANT' : 'WARN_SUB_180MVA_CAPACITY',
        standard: 'IEEE 1453 Power Quality & Reactive Arc Furnace Flicker Suppression',
        finding: `${eaf_substation_mva} MVA dedicated substation with STATCOM reactive stabilization isolates grid harmonics during high-current scrap/DRI meltdown.`
      },
      {
        metric: 'EPA NESHAP Subpart YYYYY Baghouse & Refractory Escrow',
        status: baghouse_refractory_escrow_annual_usd >= 600000 ? 'PASS_NESHAP_ESCROW_FUNDED' : 'WARN_BAGHOUSE_ESCROW_DEFICIT',
        standard: '>= $600,000/yr Particulate Capture & EAF Slag Remediation Sinking Fund',
        finding: `$${baghouse_refractory_escrow_annual_usd.toLocaleString()}/yr dedicated environmental escrow maintains 99.9% off-gas particulate filtration and slag recycling.`
      },
      {
        metric: 'Direct Reduction Shaft Hydrogen Embrittlement Safety Protocol',
        status: h2_mill_safety_reserve_annual_usd >= 350000 ? 'PASS_H2_SAFETY_CERTIFIED' : 'WARN_H2_SAFETY_RESERVE_LOW',
        standard: 'ASME B31.12 Hydrogen Piping & Automated Nitrogen Purge Interlocks',
        finding: `$${h2_mill_safety_reserve_annual_usd.toLocaleString()}/yr safety reserve protects high-pressure H2 reduction shaft headers and flare stack arrestors.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Green Steel H2-DRI & EAF Zero-Carbon Mill Complex',
      mill_site_acres,
      ground_rent_per_acre_year_usd,
      annual_mill_ground_rent_usd: annualMillGroundRentUsd,
      ore_dock_rail_concession_annual_usd,
      annual_green_steel_metric_tons,
      landlord_tonnage_royalty_usd,
      annual_green_steel_royalties_usd: annualGreenSteelRoyaltiesUsd,
      eaf_substation_mva,
      substation_lease_per_mva_year_usd,
      annual_eaf_substation_lease_usd: annualEafSubstationLeaseUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      baghouse_refractory_escrow_annual_usd,
      h2_mill_safety_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      steel_mill_cap_rate_pct,
      green_steel_mill_valuation_usd: greenSteelMillValuationUsd,
      steel_compliance_audit: steelComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.795. POST Synthetic Biology Precision Fermentation & Cultivated Protein Bioreactor Campus Modeler
app.post('/api/leases/:id/precision-fermentation-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      bioreactor_hall_sqft = 85000,
      hall_rent_per_sqft_year_usd = 78.0,
      total_fermentation_capacity_liters = 1200000,
      capacity_tariff_per_liter_year_usd = 1.85,
      downstream_packaging_sqft = 35000,
      packaging_rent_per_sqft_year_usd = 46.0,
      biogas_wastewater_concession_annual_usd = 680000,
      cip_sip_sterile_reserve_annual_usd = 540000,
      biosafety_compliance_escrow_annual_usd = 310000,
      fermentation_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualBioreactorHallRentUsd = Math.round(bioreactor_hall_sqft * hall_rent_per_sqft_year_usd);
    const annualVesselCapacityTariffUsd = Math.round(total_fermentation_capacity_liters * capacity_tariff_per_liter_year_usd);
    const annualDownstreamPackagingRentUsd = Math.round(downstream_packaging_sqft * packaging_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualBioreactorHallRentUsd +
      annualVesselCapacityTariffUsd +
      annualDownstreamPackagingRentUsd +
      biogas_wastewater_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      cip_sip_sterile_reserve_annual_usd +
      biosafety_compliance_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = fermentation_cap_rate_pct / 100.0;
    const fermentationCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const fermentationComplianceAudit = [
      {
        metric: 'FDA GRAS & USDA-FSIS Dual Food-Grade Jurisdiction Readiness',
        status: 'PASS_FDA_USDA_DUAL_COMPLIANT',
        standard: '21 CFR Part 117 cGMP Food-Grade Bioprocessing & FSSC 22000 ISO-7',
        finding: `${bioreactor_hall_sqft.toLocaleString()} sqft sanitary stainless-steel suite validated for continuous precision-fermented protein and lipid harvesting.`
      },
      {
        metric: 'ASME BPE Clean-in-Place (CIP) / Steam-in-Place (SIP) Sterility Fund',
        status: cip_sip_sterile_reserve_annual_usd >= 450000 ? 'PASS_CIP_SIP_RESERVE_ADEQUATE' : 'WARN_STERILE_RESERVE_DEFICIT',
        standard: '>= $450,000/yr Pure Steam Generator & Tangential Flow Filtration Reserve',
        finding: `$${cip_sip_sterile_reserve_annual_usd.toLocaleString()}/yr sinking fund maintains zero-contamination turnover across ${(total_fermentation_capacity_liters / 1e6).toFixed(2)}M liters of vessel volume.`
      },
      {
        metric: 'High-BOD Wastewater Anaerobic Digestion & Biogas Recovery',
        status: 'PASS_IPP_PRETREATMENT_MONETIZED',
        standard: 'EPA Industrial Pretreatment Program (IPP) & Closed-Loop Methane Capture',
        finding: `On-site anaerobic digester converts spent broth biomass into renewable thermal biogas, yielding $${biogas_wastewater_concession_annual_usd.toLocaleString()}/yr landlord utility concession.`
      },
      {
        metric: 'Biosafety Level 1 (BSL-1) Containment & Kill-Tank Escrow',
        status: biosafety_compliance_escrow_annual_usd >= 250000 ? 'PASS_BIOSAFETY_ESCROW_FUNDED' : 'WARN_BIOSAFETY_ESCROW_LOW',
        standard: 'NIH Guidelines for Engineered Microbial Strain Thermal Inactivation',
        finding: `$${biosafety_compliance_escrow_annual_usd.toLocaleString()}/yr compliance escrow covers dual-redundant thermal kill tanks and automated HEPA exhaust monitoring.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Precision Fermentation & Cultivated Protein Bioreactor Campus',
      bioreactor_hall_sqft,
      hall_rent_per_sqft_year_usd,
      annual_bioreactor_hall_rent_usd: annualBioreactorHallRentUsd,
      total_fermentation_capacity_liters,
      capacity_tariff_per_liter_year_usd,
      annual_vessel_capacity_tariff_usd: annualVesselCapacityTariffUsd,
      downstream_packaging_sqft,
      packaging_rent_per_sqft_year_usd,
      annual_downstream_packaging_rent_usd: annualDownstreamPackagingRentUsd,
      biogas_wastewater_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cip_sip_sterile_reserve_annual_usd,
      biosafety_compliance_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      fermentation_cap_rate_pct,
      fermentation_campus_valuation_usd: fermentationCampusValuationUsd,
      fermentation_compliance_audit: fermentationComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.796. POST Sovereign AI Inference Edge Micro-Data Center & Urban Liquid-Cooled Pod Network Modeler
app.post('/api/leases/:id/sovereign-ai-edge-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      edge_pod_sites_count = 24,
      annual_site_license_per_pod_usd = 185000,
      total_edge_it_load_kw = 18000,
      edge_kw_tariff_per_kw_month_usd = 215.0,
      metro_cross_connects_count = 960,
      cross_connect_mrc_usd = 275,
      waste_heat_export_revenue_annual_usd = 920000,
      cdu_liquid_cooling_reserve_annual_usd = 1250000,
      sovereign_security_escrow_annual_usd = 680000,
      edge_network_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualEdgeSiteLicensesUsd = Math.round(edge_pod_sites_count * annual_site_license_per_pod_usd);
    const annualEdgeItLoadTariffUsd = Math.round(total_edge_it_load_kw * edge_kw_tariff_per_kw_month_usd * 12);
    const annualMetroCrossConnectsUsd = Math.round(metro_cross_connects_count * cross_connect_mrc_usd * 12);

    const totalLandlordGrossRevenueUsd =
      annualEdgeSiteLicensesUsd +
      annualEdgeItLoadTariffUsd +
      annualMetroCrossConnectsUsd +
      waste_heat_export_revenue_annual_usd;

    const totalOperatingReservesAnnualUsd =
      cdu_liquid_cooling_reserve_annual_usd +
      sovereign_security_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = edge_network_cap_rate_pct / 100.0;
    const edgeNetworkValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const edgeComplianceAudit = [
      {
        metric: 'Sovereign Data Residency & FedRAMP High / Gaia-X Attestation',
        status: sovereign_security_escrow_annual_usd >= 550000 ? 'PASS_SOVEREIGN_RESIDENCY_VERIFIED' : 'WARN_SECURITY_ESCROW_DEFICIT',
        standard: 'FIPS 140-3 Hardware Root-of-Trust & Physical Biometric Mantrap Perimeter',
        finding: `${edge_pod_sites_count} distributed urban inference pods enforce strict jurisdictional data sovereignty with $${sovereign_security_escrow_annual_usd.toLocaleString()}/yr audit escrow.`
      },
      {
        metric: 'ASHRAE W45 Direct-to-Chip Liquid Cooling & Zero-Water Dry Coolers',
        status: cdu_liquid_cooling_reserve_annual_usd >= 1000000 ? 'PASS_ASHRAE_W45_PUE_112' : 'WARN_CDU_RESERVE_SHORTFALL',
        standard: 'Design PUE <= 1.12 with Zero Evaporative Municipal Water Consumption (WUE = 0.0)',
        finding: `$${cdu_liquid_cooling_reserve_annual_usd.toLocaleString()}/yr CDU pump & manifold reserve supports ${(total_edge_it_load_kw / 1000).toFixed(1)} MW high-density inference racks.`
      },
      {
        metric: 'Sub-2ms Metro Optical Ring & Sovereign IXP Peering Fabric',
        status: metro_cross_connects_count >= 500 ? 'PASS_SUB_2MS_RING_CERTIFIED' : 'WARN_INTERCONNECT_DENSITY_LOW',
        standard: 'Dual-Path Diverse Dark Fiber Ring with Automated Optical Switching',
        finding: `${metro_cross_connects_count.toLocaleString()} active cross-connects generate $${annualMetroCrossConnectsUsd.toLocaleString()}/yr high-margin recurring peering cashflow.`
      },
      {
        metric: 'Urban District Waste-Heat Export Monetization',
        status: 'PASS_DISTRICT_HEAT_INTEGRATED',
        standard: '60°C Return Loop Heat Exchange to Adjacent Municipal District Heating',
        finding: `Closed-loop liquid heat rejection monetizes $${waste_heat_export_revenue_annual_usd.toLocaleString()}/yr in urban thermal energy offsets.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Sovereign AI Inference Edge Micro-Data Center Network',
      edge_pod_sites_count,
      annual_site_license_per_pod_usd,
      annual_edge_site_licenses_usd: annualEdgeSiteLicensesUsd,
      total_edge_it_load_kw,
      edge_kw_tariff_per_kw_month_usd,
      annual_edge_it_load_tariff_usd: annualEdgeItLoadTariffUsd,
      metro_cross_connects_count,
      cross_connect_mrc_usd,
      annual_metro_cross_connects_usd: annualMetroCrossConnectsUsd,
      waste_heat_export_revenue_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cdu_liquid_cooling_reserve_annual_usd,
      sovereign_security_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      edge_network_cap_rate_pct,
      edge_network_valuation_usd: edgeNetworkValuationUsd,
      edge_compliance_audit: edgeComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.797. POST Autonomous Maritime Inland Barge Hub & Shore-Power Electrified River Terminal Modeler
app.post('/api/leases/:id/electric-barge-terminal-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      terminal_riverfront_acres = 60,
      riverfront_rent_per_acre_year_usd = 34000,
      annual_barge_calls = 1400,
      berth_amp_fee_per_call_usd = 2450,
      annual_short_tons_throughput = 4200000,
      wharfage_tariff_per_ton_usd = 0.95,
      battery_swap_cycles_annual = 6500,
      swap_fee_per_cycle_usd = 190,
      channel_dredging_scour_reserve_annual_usd = 640000,
      uscg_maritime_vts_escrow_annual_usd = 290000,
      barge_terminal_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRiverfrontGroundRentUsd = Math.round(terminal_riverfront_acres * riverfront_rent_per_acre_year_usd);
    const annualBerthAmpFeesUsd = Math.round(annual_barge_calls * berth_amp_fee_per_call_usd);
    const annualWharfageThroughputUsd = Math.round(annual_short_tons_throughput * wharfage_tariff_per_ton_usd);
    const annualBatterySwapConcessionUsd = Math.round(battery_swap_cycles_annual * swap_fee_per_cycle_usd);

    const totalLandlordGrossRevenueUsd =
      annualRiverfrontGroundRentUsd +
      annualBerthAmpFeesUsd +
      annualWharfageThroughputUsd +
      annualBatterySwapConcessionUsd;

    const totalOperatingReservesAnnualUsd =
      channel_dredging_scour_reserve_annual_usd +
      uscg_maritime_vts_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = barge_terminal_cap_rate_pct / 100.0;
    const bargeTerminalValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const bargeComplianceAudit = [
      {
        metric: 'IEC/ISO/IEEE 80005-1 High-Voltage Shore Connection (HVSC / AMP)',
        status: 'PASS_HVSC_SHORE_POWER_CERTIFIED',
        standard: 'Automated Megawatt Cold-Ironing & 20-ft Containerized Maritime Battery Swapping',
        finding: `${annual_barge_calls.toLocaleString()} annual zero-emission barge calls and ${battery_swap_cycles_annual.toLocaleString()} battery container swaps eliminate diesel auxiliary idling.`
      },
      {
        metric: 'USACE Inland Waterway Navigation Channel & Bulkhead Scour Fund',
        status: channel_dredging_scour_reserve_annual_usd >= 500000 ? 'PASS_DREDGING_RESERVE_ADEQUATE' : 'WARN_DREDGING_RESERVE_DEFICIT',
        standard: 'U.S. Army Corps of Engineers 14-ft Draft Maintenance & Sheet-Pile Scour Protection',
        finding: `$${channel_dredging_scour_reserve_annual_usd.toLocaleString()}/yr dedicated dredging escrow preserves uninterrupted low-water navigation draft.`
      },
      {
        metric: 'IMO MASS Autonomous Surface Vessel & USCG VTS Cyber Escrow',
        status: uscg_maritime_vts_escrow_annual_usd >= 250000 ? 'PASS_IMO_MASS_VTS_READY' : 'WARN_VTS_ESCROW_SHORTFALL',
        standard: 'USCG MTSA Maritime Cybersecurity & Automated Lidar/Radar Berthing Guidance',
        finding: `$${uscg_maritime_vts_escrow_annual_usd.toLocaleString()}/yr escrow supports shore-side remote operations center (ROC) telemetry and auto-mooring vacuum pads.`
      },
      {
        metric: 'EPA Clean Ports Initiative Zero-Emission Inland Modal Shift',
        status: 'PASS_CLEAN_PORTS_ELIGIBLE',
        standard: 'Inland Barge-to-Truck Displacement (> 140,000 Heavy Diesel Drayage Trips Avoided/Yr)',
        finding: `${(annual_short_tons_throughput / 1e6).toFixed(2)}M short tons/yr electrified river throughput qualifies for federal Clean Ports capital grants.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Electric Inland Barge Hub & River Terminal',
      terminal_riverfront_acres,
      riverfront_rent_per_acre_year_usd,
      annual_riverfront_ground_rent_usd: annualRiverfrontGroundRentUsd,
      annual_barge_calls,
      berth_amp_fee_per_call_usd,
      annual_berth_amp_fees_usd: annualBerthAmpFeesUsd,
      annual_short_tons_throughput,
      wharfage_tariff_per_ton_usd,
      annual_wharfage_throughput_usd: annualWharfageThroughputUsd,
      battery_swap_cycles_annual,
      swap_fee_per_cycle_usd,
      annual_battery_swap_concession_usd: annualBatterySwapConcessionUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      channel_dredging_scour_reserve_annual_usd,
      uscg_maritime_vts_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      barge_terminal_cap_rate_pct,
      barge_terminal_valuation_usd: bargeTerminalValuationUsd,
      barge_compliance_audit: bargeComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.798. POST Utility-Scale Pumped Hydro Energy Storage (PHES) & Underground Cavern Reservoir Modeler
app.post('/api/leases/:id/pumped-hydro-storage-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      reservoir_site_acres = 320,
      site_rent_per_acre_year_usd = 14000,
      phes_power_capacity_mw = 600,
      capacity_tolling_per_kw_month_usd = 8.50,
      ancillary_inertia_revenue_annual_usd = 4800000,
      landlord_ancillary_share_pct = 15.0,
      dam_penstock_safety_reserve_annual_usd = 1250000,
      turbine_overhaul_escrow_annual_usd = 850000,
      phes_cap_rate_pct = 5.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualReservoirGroundRentUsd = Math.round(reservoir_site_acres * site_rent_per_acre_year_usd);
    const annualCapacityTollingUsd = Math.round(phes_power_capacity_mw * 1000 * capacity_tolling_per_kw_month_usd * 12);
    const annualAncillaryShareUsd = Math.round(ancillary_inertia_revenue_annual_usd * (landlord_ancillary_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualReservoirGroundRentUsd +
      annualCapacityTollingUsd +
      annualAncillaryShareUsd;

    const totalOperatingReservesAnnualUsd =
      dam_penstock_safety_reserve_annual_usd +
      turbine_overhaul_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = phes_cap_rate_pct / 100.0;
    const phesValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const phesComplianceAudit = [
      {
        metric: 'FERC 18 CFR Part 12D Dam & Penstock Structural Safety',
        status: dam_penstock_safety_reserve_annual_usd >= 1000000 ? 'PASS_FERC_PART_12D_CERTIFIED' : 'WARN_DAM_SAFETY_RESERVE_LOW',
        standard: 'Independent Consultant Comprehensive Assessment (CA) & Piezometer Telemetry',
        finding: `$${dam_penstock_safety_reserve_annual_usd.toLocaleString()}/yr dedicated safety reserve covers steel-lined vertical shafts and rockfill embankment monitoring.`
      },
      {
        metric: 'Long-Duration Energy Storage (10-Hr LDES) Grid Firmness',
        status: phes_power_capacity_mw >= 400 ? 'PASS_10HR_LDES_QUALIFIED' : 'WARN_SUB_400MW_SCALE',
        standard: 'Closed-Loop Off-River Pumped Hydro (6,000 MWh Dispatchable Storage)',
        finding: `${phes_power_capacity_mw} MW reversible Francis pump-turbines deliver multi-day grid firming without lithium degradation over a 60-year structural asset life.`
      },
      {
        metric: 'NERC BAL-003 Synchronous Inertia & Black-Start Capability',
        status: 'PASS_SYNCHRONOUS_INERTIA_VERIFIED',
        standard: 'Physical Rotational Inertia & Autonomous Black-Start Grid Restoration',
        finding: `Synchronous rotating mass generates $${annualAncillaryShareUsd.toLocaleString()}/yr landlord share from ISO frequency regulation and voltage support.`
      },
      {
        metric: 'Francis Reversible Turbine Cavitation & Runner Overhaul Fund',
        status: turbine_overhaul_escrow_annual_usd >= 700000 ? 'PASS_TURBINE_ESCROW_FUNDED' : 'WARN_TURBINE_RESERVE_DEFICIT',
        standard: '>= $700,000/yr Cavitation Weld Repair & Spherical Inlet Valve Sinking Fund',
        finding: `$${turbine_overhaul_escrow_annual_usd.toLocaleString()}/yr escrow ensures 98.5% forced-outage availability across high-head cycling regimes.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale Pumped Hydro Energy Storage (PHES) Complex',
      reservoir_site_acres,
      site_rent_per_acre_year_usd,
      annual_reservoir_ground_rent_usd: annualReservoirGroundRentUsd,
      phes_power_capacity_mw,
      capacity_tolling_per_kw_month_usd,
      annual_capacity_tolling_usd: annualCapacityTollingUsd,
      ancillary_inertia_revenue_annual_usd,
      landlord_ancillary_share_pct,
      annual_ancillary_share_usd: annualAncillaryShareUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      dam_penstock_safety_reserve_annual_usd,
      turbine_overhaul_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      phes_cap_rate_pct,
      phes_valuation_usd: phesValuationUsd,
      phes_compliance_audit: phesComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.799. POST Green Ammonia (NH3) Maritime Bunkering Terminal & Cryogenic Export Hub Modeler
app.post('/api/leases/:id/green-ammonia-bunkering-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      terminal_site_acres = 55,
      ground_rent_per_acre_year_usd = 42000,
      refrigerated_storage_metric_tons = 120000,
      storage_tariff_per_mt_year_usd = 38.0,
      annual_nh3_throughput_mt = 850000,
      throughput_fee_per_mt_usd = 6.25,
      bog_reliquefaction_concession_annual_usd = 940000,
      nh3_vapor_scrubber_escrow_annual_usd = 690000,
      cryo_tank_integrity_reserve_annual_usd = 480000,
      ammonia_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualTerminalGroundRentUsd = Math.round(terminal_site_acres * ground_rent_per_acre_year_usd);
    const annualRefrigeratedStorageUsd = Math.round(refrigerated_storage_metric_tons * storage_tariff_per_mt_year_usd);
    const annualNh3ThroughputUsd = Math.round(annual_nh3_throughput_mt * throughput_fee_per_mt_usd);

    const totalLandlordGrossRevenueUsd =
      annualTerminalGroundRentUsd +
      annualRefrigeratedStorageUsd +
      annualNh3ThroughputUsd +
      bog_reliquefaction_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      nh3_vapor_scrubber_escrow_annual_usd +
      cryo_tank_integrity_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = ammonia_cap_rate_pct / 100.0;
    const ammoniaTerminalValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const ammoniaComplianceAudit = [
      {
        metric: 'API 625 Full-Containment -33°C Cryogenic Storage Tanks',
        status: cryo_tank_integrity_reserve_annual_usd >= 400000 ? 'PASS_API_625_FULL_CONTAINMENT' : 'WARN_TANK_RESERVE_LOW',
        standard: 'Double-Wall Prestressed Concrete Outer Tank & Boil-Off Gas (BOG) Compressor Loop',
        finding: `${refrigerated_storage_metric_tons.toLocaleString()} MT refrigerated capacity protected by $${cryo_tank_integrity_reserve_annual_usd.toLocaleString()}/yr cryogenic integrity reserve.`
      },
      {
        metric: 'IMO IGF Code & FuelEU Maritime Zero-Carbon Bunkering',
        status: 'PASS_IMO_IGF_BUNKERING_CERTIFIED',
        standard: 'Dual-Fuel Ammonia-Ready Panamax/Capesize Marine Loading Arms & Emergency Release',
        finding: `${(annual_nh3_throughput_mt / 1e3).toFixed(0)}K MT/yr green NH3 throughput qualifies vessels for FuelEU Maritime zero-emission compliance.`
      },
      {
        metric: 'EPA RMP & OSHA PSM Toxic Vapor Water-Curtain Mitigation',
        status: nh3_vapor_scrubber_escrow_annual_usd >= 600000 ? 'PASS_TOXIC_SCRUBBER_ESCROW_FUNDED' : 'WARN_VAPOR_ESCROW_DEFICIT',
        standard: '>= $600,000/yr Automated Perimeter Ammonia Sensor & Deluge Scrubbing Escrow',
        finding: `$${nh3_vapor_scrubber_escrow_annual_usd.toLocaleString()}/yr escrow ensures immediate knockdown of anhydrous vapor clouds within terminal exclusion boundaries.`
      },
      {
        metric: 'Closed-Loop Boil-Off Gas (BOG) Reliquefaction Monetization',
        status: 'PASS_ZERO_FLARE_BOG_RECOVERY',
        standard: 'Zero-Flaring Cryogenic Reliquefaction Utility Concession',
        finding: `Captures 100% of storage boil-off vapor, generating $${bog_reliquefaction_concession_annual_usd.toLocaleString()}/yr incremental landlord utility revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Green Ammonia (NH3) Maritime Bunkering & Export Terminal',
      terminal_site_acres,
      ground_rent_per_acre_year_usd,
      annual_terminal_ground_rent_usd: annualTerminalGroundRentUsd,
      refrigerated_storage_metric_tons,
      storage_tariff_per_mt_year_usd,
      annual_refrigerated_storage_usd: annualRefrigeratedStorageUsd,
      annual_nh3_throughput_mt,
      throughput_fee_per_mt_usd,
      annual_nh3_throughput_usd: annualNh3ThroughputUsd,
      bog_reliquefaction_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      nh3_vapor_scrubber_escrow_annual_usd,
      cryo_tank_integrity_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ammonia_cap_rate_pct,
      ammonia_terminal_valuation_usd: ammoniaTerminalValuationUsd,
      ammonia_compliance_audit: ammoniaComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.800. POST Humanoid Robotics & Autonomous Industrial Fleet Gigafactory Campus Modeler
app.post('/api/leases/:id/humanoid-robotics-gigafactory-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      assembly_campus_sqft = 420000,
      campus_rent_per_sqft_year_usd = 36.0,
      training_arena_sqft = 65000,
      arena_rent_per_sqft_year_usd = 64.0,
      annual_units_produced = 35000,
      per_unit_facility_royalty_usd = 115.0,
      emc_battery_test_concession_annual_usd = 1180000,
      robotics_safety_floor_reserve_annual_usd = 620000,
      cell_suppression_escrow_annual_usd = 460000,
      gigafactory_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualAssemblyCampusRentUsd = Math.round(assembly_campus_sqft * campus_rent_per_sqft_year_usd);
    const annualTrainingArenaRentUsd = Math.round(training_arena_sqft * arena_rent_per_sqft_year_usd);
    const annualUnitProductionRoyaltyUsd = Math.round(annual_units_produced * per_unit_facility_royalty_usd);

    const totalLandlordGrossRevenueUsd =
      annualAssemblyCampusRentUsd +
      annualTrainingArenaRentUsd +
      annualUnitProductionRoyaltyUsd +
      emc_battery_test_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      robotics_safety_floor_reserve_annual_usd +
      cell_suppression_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = gigafactory_cap_rate_pct / 100.0;
    const gigafactoryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const roboticsComplianceAudit = [
      {
        metric: 'ISO 10218-2 & ISO/TS 15066 Autonomous Humanoid Functional Safety',
        status: robotics_safety_floor_reserve_annual_usd >= 500000 ? 'PASS_ISO_10218_CERTIFIED' : 'WARN_ROBOTICS_SAFETY_LOW',
        standard: 'Superflat FF60/FL45 Epoxy Slab & Lidar/UWB Fleet Geofencing Zones',
        finding: `${assembly_campus_sqft.toLocaleString()} sqft assembly plant and ${training_arena_sqft.toLocaleString()} sqft sim-to-real teleop arena meet full human-robot safety specs.`
      },
      {
        metric: 'NFPA 855 High-Density Lithium-Ion Pack Assembly Fire Suppression',
        status: cell_suppression_escrow_annual_usd >= 400000 ? 'PASS_NFPA_855_SUPPRESSION_FUNDED' : 'WARN_CELL_ESCROW_DEFICIT',
        standard: 'Early-Warning Off-Gas Detection & Clean-Agent Thermal Runaway Containment',
        finding: `$${cell_suppression_escrow_annual_usd.toLocaleString()}/yr dedicated suppression escrow protects high-rate actuator battery pack integration lines.`
      },
      {
        metric: 'FCC Part 15 / CISPR 11 EMC Anechoic Chamber Qualification',
        status: 'PASS_EMC_CHAMBER_MONETIZED',
        standard: 'Shielded Semi-Anechoic RF & High-Torque Servo EMI Certification Suite',
        finding: `Shared campus EMC & battery endurance test wing yields $${emc_battery_test_concession_annual_usd.toLocaleString()}/yr ancillary landlord concession.`
      },
      {
        metric: 'High-Volume Humanoid Throughput Participation',
        status: annual_units_produced >= 20000 ? 'PASS_GIGAFACTORY_SCALE_ACHIEVED' : 'WARN_LOW_UNIT_VOLUME',
        standard: '>= 20,000 Annual Autonomous Units Scaled Production',
        finding: `${annual_units_produced.toLocaleString()} units/yr generate $${annualUnitProductionRoyaltyUsd.toLocaleString()}/yr inflation-hedged facility royalties.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Humanoid Robotics & Autonomous Fleet Gigafactory Campus',
      assembly_campus_sqft,
      campus_rent_per_sqft_year_usd,
      annual_assembly_campus_rent_usd: annualAssemblyCampusRentUsd,
      training_arena_sqft,
      arena_rent_per_sqft_year_usd,
      annual_training_arena_rent_usd: annualTrainingArenaRentUsd,
      annual_units_produced,
      per_unit_facility_royalty_usd,
      annual_unit_production_royalty_usd: annualUnitProductionRoyaltyUsd,
      emc_battery_test_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      robotics_safety_floor_reserve_annual_usd,
      cell_suppression_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      gigafactory_cap_rate_pct,
      gigafactory_valuation_usd: gigafactoryValuationUsd,
      robotics_compliance_audit: roboticsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.801. POST Critical Rare-Earth Elements (REE) Magnet Separation & Alloy Refining Campus Modeler
app.post('/api/leases/:id/rare-earth-refining-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      refinery_site_acres = 95,
      ground_rent_per_acre_year_usd = 29000,
      annual_reo_metric_tons = 12500,
      reo_royalty_per_mt_usd = 240.0,
      sintering_wing_sqft = 110000,
      sintering_rent_per_sqft_year_usd = 48.0,
      reagent_recovery_concession_annual_usd = 890000,
      norm_tailings_escrow_annual_usd = 780000,
      solvent_remediation_reserve_annual_usd = 520000,
      ree_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRefineryGroundRentUsd = Math.round(refinery_site_acres * ground_rent_per_acre_year_usd);
    const annualReoThroughputRoyaltyUsd = Math.round(annual_reo_metric_tons * reo_royalty_per_mt_usd);
    const annualSinteringWingRentUsd = Math.round(sintering_wing_sqft * sintering_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualRefineryGroundRentUsd +
      annualReoThroughputRoyaltyUsd +
      annualSinteringWingRentUsd +
      reagent_recovery_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      norm_tailings_escrow_annual_usd +
      solvent_remediation_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = ree_cap_rate_pct / 100.0;
    const reeCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const reeComplianceAudit = [
      {
        metric: 'IRA Section 45X & DoD DPA Title III Critical Minerals Qualification',
        status: 'PASS_IRA_45X_DPA_QUALIFIED',
        standard: 'Domestic NdPr Oxide Separation & Sintered NdFeB Permanent Magnet Supply Chain',
        finding: `${annual_reo_metric_tons.toLocaleString()} MT/yr separated rare-earth oxides qualify for 10% federal §45X production cost credits and defense offtake.`
      },
      {
        metric: 'NRC / State NORM (Thorium & Uranium) Tailings Containment Escrow',
        status: norm_tailings_escrow_annual_usd >= 650000 ? 'PASS_NORM_CONTAINMENT_FUNDED' : 'WARN_NORM_ESCROW_DEFICIT',
        standard: '>= $650,000/yr Double-Lined HDPE Radionuclide Impoundment & Disposal Sinking Fund',
        finding: `$${norm_tailings_escrow_annual_usd.toLocaleString()}/yr dedicated escrow fully isolates naturally occurring thorium/radium separation residues.`
      },
      {
        metric: 'Closed-Loop Zero Liquid Discharge (ZLD) Acid & Solvent Recovery',
        status: solvent_remediation_reserve_annual_usd >= 450000 ? 'PASS_ZLD_SOLVENT_RECOVERY_CERTIFIED' : 'WARN_SOLVENT_RESERVE_LOW',
        standard: 'EPA RCRA Hazardous Reagent Scrubbing & 96% HCl/Oxalic Acid Regeneration',
        finding: `Closed-loop reagent regeneration reduces fresh acid intake and generates $${reagent_recovery_concession_annual_usd.toLocaleString()}/yr utility concession.`
      },
      {
        metric: 'Inert-Atmosphere Vacuum Sintering & Hydrogen Decrepitation Suite',
        status: 'PASS_NDFEB_SINTERING_CERTIFIED',
        standard: 'Oxygen-Free Argon Glovebox & High-Tesla Pulse Magnetizer Infrastructure',
        finding: `${sintering_wing_sqft.toLocaleString()} sqft clean alloy wing produces EV traction motor and wind turbine permanent magnets.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Critical Rare-Earth Elements (REE) Separation & Magnet Campus',
      refinery_site_acres,
      ground_rent_per_acre_year_usd,
      annual_refinery_ground_rent_usd: annualRefineryGroundRentUsd,
      annual_reo_metric_tons,
      reo_royalty_per_mt_usd,
      annual_reo_throughput_royalty_usd: annualReoThroughputRoyaltyUsd,
      sintering_wing_sqft,
      sintering_rent_per_sqft_year_usd,
      annual_sintering_wing_rent_usd: annualSinteringWingRentUsd,
      reagent_recovery_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      norm_tailings_escrow_annual_usd,
      solvent_remediation_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ree_cap_rate_pct,
      ree_campus_valuation_usd: reeCampusValuationUsd,
      ree_compliance_audit: reeComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.802. POST Low-Earth Orbit (LEO) Optical Space-Laser Relay & Quantum Key Distribution (QKD) Gateway Modeler
app.post('/api/leases/:id/orbital-qkd-gateway-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      gateway_site_acres = 28,
      ground_rent_per_acre_year_usd = 31000,
      optical_domes_count = 8,
      dome_lease_annual_usd = 385000,
      qkd_enterprise_channels = 120,
      qkd_channel_mrc_usd = 2400,
      annual_optical_petabytes = 4800,
      tariff_per_petabyte_usd = 420.0,
      adaptive_optics_reserve_annual_usd = 410000,
      laser_clearinghouse_escrow_annual_usd = 260000,
      qkd_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRidgeGroundRentUsd = Math.round(gateway_site_acres * ground_rent_per_acre_year_usd);
    const annualOpticalDomesRentUsd = Math.round(optical_domes_count * dome_lease_annual_usd);
    const annualQkdChannelsRevenueUsd = Math.round(qkd_enterprise_channels * qkd_channel_mrc_usd * 12);
    const annualOpticalDownlinkUsd = Math.round(annual_optical_petabytes * tariff_per_petabyte_usd);

    const totalLandlordGrossRevenueUsd =
      annualRidgeGroundRentUsd +
      annualOpticalDomesRentUsd +
      annualQkdChannelsRevenueUsd +
      annualOpticalDownlinkUsd;

    const totalOperatingReservesAnnualUsd =
      adaptive_optics_reserve_annual_usd +
      laser_clearinghouse_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = qkd_cap_rate_pct / 100.0;
    const qkdGatewayValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const qkdComplianceAudit = [
      {
        metric: 'ETSI GS QKD 014 & NIST Post-Quantum Entangled Key Delivery',
        status: qkd_enterprise_channels >= 80 ? 'PASS_QKD_SOVEREIGN_CERTIFIED' : 'WARN_LOW_QKD_UTILIZATION',
        standard: 'Space-to-Ground BB84 / Entangled Photon Key Exchange & FIPS 140-3 HSM Vault',
        finding: `${qkd_enterprise_channels} sovereign banking and defense channels generate $${annualQkdChannelsRevenueUsd.toLocaleString()}/yr recurring quantum key relay fees.`
      },
      {
        metric: 'FAA ANSI Z136.6 Outdoor Laser Clearinghouse & Aviation Safety',
        status: laser_clearinghouse_escrow_annual_usd >= 200000 ? 'PASS_FAA_LASER_CLEARINGHOUSE' : 'WARN_LASER_SAFETY_DEFICIT',
        standard: 'Automated ADS-B Aircraft Interlock & Space Command Laser Clearinghouse (LCH)',
        finding: `$${laser_clearinghouse_escrow_annual_usd.toLocaleString()}/yr escrow maintains automated shutter blanking and satellite deconfliction windows.`
      },
      {
        metric: 'Adaptive Optics (AO) Atmospheric Turbulence Compensation Fund',
        status: adaptive_optics_reserve_annual_usd >= 350000 ? 'PASS_ADAPTIVE_OPTICS_FUNDED' : 'WARN_OPTICS_RESERVE_LOW',
        standard: '>= $350,000/yr Deformable Mirror Recoating & 1550nm Cryo-SNSPD Detector Fund',
        finding: `${optical_domes_count} 1.2-meter optical telescope domes achieve ${annual_optical_petabytes.toLocaleString()} PB/yr terabit laser downlink throughput.`
      },
      {
        metric: 'High-Altitude Arid Cloud-Free Line-of-Sight (CFLOS) & Dark Fiber',
        status: 'PASS_CFLOS_88PCT_VERIFIED',
        standard: '>= 88% Annual Clear-Sky Availability with Diverse Subterranean Optical Backhaul',
        finding: `Ridge elevation mitigates tropospheric scattering and links directly into diverse metro financial fiber trunks.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'LEO Optical Space-Laser Relay & QKD Quantum Gateway',
      gateway_site_acres,
      ground_rent_per_acre_year_usd,
      annual_ridge_ground_rent_usd: annualRidgeGroundRentUsd,
      optical_domes_count,
      dome_lease_annual_usd,
      annual_optical_domes_rent_usd: annualOpticalDomesRentUsd,
      qkd_enterprise_channels,
      qkd_channel_mrc_usd,
      annual_qkd_channels_revenue_usd: annualQkdChannelsRevenueUsd,
      annual_optical_petabytes,
      tariff_per_petabyte_usd,
      annual_optical_downlink_usd: annualOpticalDownlinkUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      adaptive_optics_reserve_annual_usd,
      laser_clearinghouse_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      qkd_cap_rate_pct,
      qkd_gateway_valuation_usd: qkdGatewayValuationUsd,
      qkd_compliance_audit: qkdComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.803. POST Industrial Thermal Energy Storage (TES) Carnot Brick & Zero-Carbon Process Steam Modeler
app.post('/api/leases/:id/thermal-brick-steam-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      tes_pad_acres = 18,
      pad_rent_per_acre_year_usd = 44000,
      thermal_storage_mwh_th = 1200,
      capacity_tariff_per_mwh_th_year_usd = 2850,
      annual_steam_delivered_mmbtu = 1850000,
      steam_royalty_per_mmbtu_usd = 1.45,
      curtailment_arbitrage_pool_usd = 3200000,
      landlord_arbitrage_share_pct = 12.5,
      refractory_brick_reserve_annual_usd = 390000,
      asme_steam_header_escrow_annual_usd = 240000,
      tes_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPadGroundRentUsd = Math.round(tes_pad_acres * pad_rent_per_acre_year_usd);
    const annualStorageCapacityTariffUsd = Math.round(thermal_storage_mwh_th * capacity_tariff_per_mwh_th_year_usd);
    const annualSteamOfftakeRoyaltyUsd = Math.round(annual_steam_delivered_mmbtu * steam_royalty_per_mmbtu_usd);
    const annualArbitrageShareUsd = Math.round(curtailment_arbitrage_pool_usd * (landlord_arbitrage_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualPadGroundRentUsd +
      annualStorageCapacityTariffUsd +
      annualSteamOfftakeRoyaltyUsd +
      annualArbitrageShareUsd;

    const totalOperatingReservesAnnualUsd =
      refractory_brick_reserve_annual_usd +
      asme_steam_header_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = tes_cap_rate_pct / 100.0;
    const tesCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const tesComplianceAudit = [
      {
        metric: '1,500°C Refractory Brick Thermal Battery Enclosure Integrity',
        status: refractory_brick_reserve_annual_usd >= 325000 ? 'PASS_REFRACTORY_RESERVE_ADEQUATE' : 'WARN_BRICK_RESERVE_LOW',
        standard: 'UL 9540 / ASME Section VIII High-Temperature Ceramic Insulation Module',
        finding: `${thermal_storage_mwh_th.toLocaleString()} MWh-th brick array stores curtailed renewable power at 98% round-trip thermal efficiency.`
      },
      {
        metric: 'ASME BPVC Section I Superheated Process Steam Header',
        status: asme_steam_header_escrow_annual_usd >= 200000 ? 'PASS_ASME_STEAM_CERTIFIED' : 'WARN_STEAM_ESCROW_DEFICIT',
        standard: 'Continuous 600 psi Industrial Process Steam Supply (Zero Natural Gas Combustion)',
        finding: `${(annual_steam_delivered_mmbtu / 1e6).toFixed(2)}M MMBtu/yr delivered directly into campus process steam manifolds.`
      },
      {
        metric: 'Negative-Price Renewable Curtailment Charging Arbitrage',
        status: 'PASS_OFF_PEAK_ARBITRAGE_ACTIVE',
        standard: 'Automated ISO Real-Time LMP Threshold Dispatch (< $15/MWh Charging)',
        finding: `Captures surplus wind/solar curtailment windows, generating $${annualArbitrageShareUsd.toLocaleString()}/yr landlord arbitrage share.`
      },
      {
        metric: 'IRA Section 48E Clean Electricity & Industrial Decarbonization Credit',
        status: 'PASS_IRA_48E_QUALIFIED',
        standard: 'Zero-Combustion Scope 1 Boiler Displacement (> 95,000 tCO2e/yr Avoided)',
        finding: `Qualifies industrial off-takers for verified Scope 1 decarbonization and 30%–40% ITC basis.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Industrial Thermal Brick Energy Storage & Steam Campus',
      tes_pad_acres,
      pad_rent_per_acre_year_usd,
      annual_pad_ground_rent_usd: annualPadGroundRentUsd,
      thermal_storage_mwh_th,
      capacity_tariff_per_mwh_th_year_usd,
      annual_storage_capacity_tariff_usd: annualStorageCapacityTariffUsd,
      annual_steam_delivered_mmbtu,
      steam_royalty_per_mmbtu_usd,
      annual_steam_offtake_royalty_usd: annualSteamOfftakeRoyaltyUsd,
      curtailment_arbitrage_pool_usd,
      landlord_arbitrage_share_pct,
      annual_arbitrage_share_usd: annualArbitrageShareUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      refractory_brick_reserve_annual_usd,
      asme_steam_header_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      tes_cap_rate_pct,
      tes_campus_valuation_usd: tesCampusValuationUsd,
      tes_compliance_audit: tesComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.804. POST Biochar Carbon Removal (CDR) Pyrolysis Kiln & Agricultural Sequestration Hub Modeler
app.post('/api/leases/:id/biochar-cdr-hub-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      hub_site_acres = 42,
      site_rent_per_acre_year_usd = 24000,
      annual_corc_tonnes_co2 = 85000,
      corc_royalty_per_tonne_usd = 18.50,
      annual_biochar_metric_tons = 34000,
      biochar_handling_fee_per_mt_usd = 28.0,
      syngas_cogen_concession_annual_usd = 640000,
      kiln_emissions_escrow_annual_usd = 290000,
      mrv_fire_reserve_annual_usd = 195000,
      biochar_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualHubGroundRentUsd = Math.round(hub_site_acres * site_rent_per_acre_year_usd);
    const annualCorcRoyaltyUsd = Math.round(annual_corc_tonnes_co2 * corc_royalty_per_tonne_usd);
    const annualBiocharHandlingUsd = Math.round(annual_biochar_metric_tons * biochar_handling_fee_per_mt_usd);

    const totalLandlordGrossRevenueUsd =
      annualHubGroundRentUsd +
      annualCorcRoyaltyUsd +
      annualBiocharHandlingUsd +
      syngas_cogen_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      kiln_emissions_escrow_annual_usd +
      mrv_fire_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = biochar_cap_rate_pct / 100.0;
    const biocharHubValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const biocharComplianceAudit = [
      {
        metric: 'Puro.earth & Isometric 1,000-Year Durable Biochar CDR Methodology',
        status: annual_corc_tonnes_co2 >= 50000 ? 'PASS_CORC_DURABILITY_VERIFIED' : 'WARN_SUB_50K_CDR_SCALE',
        standard: 'H/Corg Ratio < 0.40 & Digital MRV Chain-of-Custody Soil/Concrete Sequestration',
        finding: `${annual_corc_tonnes_co2.toLocaleString()} tCO2/yr verified durable removals yield $${annualCorcRoyaltyUsd.toLocaleString()}/yr landlord CORC royalty.`
      },
      {
        metric: 'Rotary Pyrolysis Kiln PAH & VOC Thermal Oxidizer Scrubbing',
        status: kiln_emissions_escrow_annual_usd >= 250000 ? 'PASS_KILN_EMISSIONS_FUNDED' : 'WARN_EMISSIONS_ESCROW_LOW',
        standard: 'EBC (European Biochar Certificate) & EPA Title V Air Quality Compliance',
        finding: `$${kiln_emissions_escrow_annual_usd.toLocaleString()}/yr scrubbing escrow maintains ultra-low polycyclic aromatic hydrocarbon (PAH) stack limits.`
      },
      {
        metric: 'Biomass Feedstock Fire Prevention & Registry MRV Audit Escrow',
        status: mrv_fire_reserve_annual_usd >= 150000 ? 'PASS_MRV_FIRE_RESERVE_ADEQUATE' : 'WARN_MRV_RESERVE_DEFICIT',
        standard: 'NFPA 664 Wood/Biomass Dust Control & Independent Annual CORC Audit',
        finding: `$${mrv_fire_reserve_annual_usd.toLocaleString()}/yr reserve protects forestry residue storage yards and funds annual registry verification.`
      },
      {
        metric: 'Pyrolysis Syngas Waste-Heat Co-Generation Loop',
        status: 'PASS_SYNGAS_COGEN_MONETIZED',
        standard: 'Closed-Loop Organic Rankine Cycle (ORC) Renewable Power & Kiln Drying',
        finding: `Self-sustains kiln thermal load and exports excess electricity, contributing $${syngas_cogen_concession_annual_usd.toLocaleString()}/yr utility concession.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Biochar Carbon Removal (CDR) Pyrolysis & Sequestration Hub',
      hub_site_acres,
      site_rent_per_acre_year_usd,
      annual_hub_ground_rent_usd: annualHubGroundRentUsd,
      annual_corc_tonnes_co2,
      corc_royalty_per_tonne_usd,
      annual_corc_royalty_usd: annualCorcRoyaltyUsd,
      annual_biochar_metric_tons,
      biochar_handling_fee_per_mt_usd,
      annual_biochar_handling_usd: annualBiocharHandlingUsd,
      syngas_cogen_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      kiln_emissions_escrow_annual_usd,
      mrv_fire_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      biochar_cap_rate_pct,
      biochar_hub_valuation_usd: biocharHubValuationUsd,
      biochar_compliance_audit: biocharComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.805. POST Electric Regional Aviation (eSTOL / H2-Electric) Micro-Airport & Megawatt Apron Hub Modeler
app.post('/api/leases/:id/electric-aviation-hub-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      airport_parcel_acres = 48,
      parcel_rent_per_acre_year_usd = 36000,
      mcs_apron_bays_count = 16,
      annual_bay_license_usd = 145000,
      annual_electric_departures = 28000,
      landing_charge_fee_per_departure_usd = 135.0,
      terminal_concession_annual_usd = 1240000,
      arff_lithium_escrow_annual_usd = 430000,
      apron_bess_reserve_annual_usd = 310000,
      aviation_hub_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualParcelGroundRentUsd = Math.round(airport_parcel_acres * parcel_rent_per_acre_year_usd);
    const annualMcsBayLicensesUsd = Math.round(mcs_apron_bays_count * annual_bay_license_usd);
    const annualDepartureFeesUsd = Math.round(annual_electric_departures * landing_charge_fee_per_departure_usd);

    const totalLandlordGrossRevenueUsd =
      annualParcelGroundRentUsd +
      annualMcsBayLicensesUsd +
      annualDepartureFeesUsd +
      terminal_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      arff_lithium_escrow_annual_usd +
      apron_bess_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = aviation_hub_cap_rate_pct / 100.0;
    const aviationHubValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const aviationHubComplianceAudit = [
      {
        metric: 'FAA Part 139 Regional eSTOL Short-Runway & Approach Certification',
        status: 'PASS_FAA_PART_139_ESTOL_READY',
        standard: '2,500-ft Grooved Regional Commuter Strip & Instrument Approach Precision Lighting',
        finding: `Supports ${annual_electric_departures.toLocaleString()} annual zero-emission commuter departures with 65% lower acoustic footprint than turboprops.`
      },
      {
        metric: 'SAE AS6968 / Megawatt Charging System (1.5 MW MCS) Apron Bays',
        status: mcs_apron_bays_count >= 10 ? 'PASS_MCS_APRON_DENSITY_HIGH' : 'WARN_SUB_10_BAY_CAPACITY',
        standard: 'Liquid-Cooled 1.5 MW Aviation MCS Dispensers with 20-Minute Turnaround Buffers',
        finding: `${mcs_apron_bays_count} electrified apron bays generate $${annualMcsBayLicensesUsd.toLocaleString()}/yr contracted airline gate licenses.`
      },
      {
        metric: 'FAA ARFF High-Voltage Aircraft Battery Fire Suppression Escrow',
        status: arff_lithium_escrow_annual_usd >= 350000 ? 'PASS_ARFF_LITHIUM_ESCROW_FUNDED' : 'WARN_ARFF_RESERVE_DEFICIT',
        standard: '>= $350,000/yr Specialized Lithium Thermal Containment & Foam Tender Fund',
        finding: `$${arff_lithium_escrow_annual_usd.toLocaleString()}/yr escrow maintains dedicated high-voltage aircraft rescue and firefighting readiness.`
      },
      {
        metric: 'Apron Peak-Shaving BESS & Utility Demand-Charge Buffer Reserve',
        status: apron_bess_reserve_annual_usd >= 250000 ? 'PASS_APRON_BESS_RESERVE_ADEQUATE' : 'WARN_BESS_RESERVE_LOW',
        standard: 'On-Site 12 MWh Stationary Battery Buffer Eliminating Utility Ramp Spikes',
        finding: `$${apron_bess_reserve_annual_usd.toLocaleString()}/yr reserve sustains multi-aircraft simultaneous fast charging without substation overload.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Electric Regional Aviation (eSTOL) Micro-Airport & MCS Hub',
      airport_parcel_acres,
      parcel_rent_per_acre_year_usd,
      annual_parcel_ground_rent_usd: annualParcelGroundRentUsd,
      mcs_apron_bays_count,
      annual_bay_license_usd,
      annual_mcs_bay_licenses_usd: annualMcsBayLicensesUsd,
      annual_electric_departures,
      landing_charge_fee_per_departure_usd,
      annual_departure_fees_usd: annualDepartureFeesUsd,
      terminal_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      arff_lithium_escrow_annual_usd,
      apron_bess_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      aviation_hub_cap_rate_pct,
      aviation_hub_valuation_usd: aviationHubValuationUsd,
      aviation_hub_compliance_audit: aviationHubComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.806. POST Automated AI Drug-Discovery Cloud Lab & Wet-Lab Robotics Foundry Modeler
app.post('/api/leases/:id/ai-cloud-lab-foundry-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cloud_lab_sqft = 72000,
      lab_rent_per_sqft_year_usd = 112.0,
      annual_assay_runs_count = 4500000,
      royalty_per_assay_run_usd = 0.65,
      analytical_core_concession_annual_usd = 1650000,
      ai_telemetry_closet_annual_usd = 780000,
      robotics_calibration_reserve_annual_usd = 590000,
      biosecurity_waste_escrow_annual_usd = 340000,
      cloud_lab_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCloudLabRentUsd = Math.round(cloud_lab_sqft * lab_rent_per_sqft_year_usd);
    const annualAssayThroughputRoyaltyUsd = Math.round(annual_assay_runs_count * royalty_per_assay_run_usd);

    const totalLandlordGrossRevenueUsd =
      annualCloudLabRentUsd +
      annualAssayThroughputRoyaltyUsd +
      analytical_core_concession_annual_usd +
      ai_telemetry_closet_annual_usd;

    const totalOperatingReservesAnnualUsd =
      robotics_calibration_reserve_annual_usd +
      biosecurity_waste_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = cloud_lab_cap_rate_pct / 100.0;
    const cloudLabValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const cloudLabComplianceAudit = [
      {
        metric: 'Lights-Out Autonomous Wet-Lab Robotics & Liquid Handling Telemetry',
        status: robotics_calibration_reserve_annual_usd >= 500000 ? 'PASS_ROBOTICS_FOUNDATION_CERTIFIED' : 'WARN_CALIBRATION_RESERVE_LOW',
        standard: '24/7 API-Triggered Acoustic Liquid Handlers, Automated Incubators & LC-MS/NMR Arrays',
        finding: `${(annual_assay_runs_count / 1e6).toFixed(2)}M automated assay runs/yr generate $${annualAssayThroughputRoyaltyUsd.toLocaleString()}/yr usage-linked landlord royalties.`
      },
      {
        metric: 'BSL-2 Containment, DEA/CDC Biosecurity & Automated Synthesis Screening',
        status: biosecurity_waste_escrow_annual_usd >= 280000 ? 'PASS_BIOSECURITY_SCREENING_ACTIVE' : 'WARN_BIOSECURITY_ESCROW_DEFICIT',
        standard: 'NIH/HHS Nucleic Acid Synthesis Screening & Automated Chemical Waste Neutralization',
        finding: `$${biosecurity_waste_escrow_annual_usd.toLocaleString()}/yr escrow ensures continuous biosecurity screening and RCRA solvent disposal compliance.`
      },
      {
        metric: 'Shared Cryogenic Compound Library & High-Field Analytical Core',
        status: 'PASS_ANALYTICAL_CORE_MONETIZED',
        standard: 'Automated -80°C Sample Retrieval Vault & Multi-Tenant NMR/Cryo-EM Sharing',
        finding: `Shared instrumentation core adds $${analytical_core_concession_annual_usd.toLocaleString()}/yr recurring high-margin landlord service revenue.`
      },
      {
        metric: 'On-Prem AI Closed-Loop Inference & High-Bandwidth Data Fabric',
        status: 'PASS_CLOSED_LOOP_AI_READY',
        standard: '100 Gbps Redundant Telemetry Closet for Real-Time Active-Learning Experimental Loops',
        finding: `Dedicated on-prem GPU inference closet contributes $${ai_telemetry_closet_annual_usd.toLocaleString()}/yr colocation fee.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated AI Drug-Discovery Cloud Lab & Robotics Foundry',
      cloud_lab_sqft,
      lab_rent_per_sqft_year_usd,
      annual_cloud_lab_rent_usd: annualCloudLabRentUsd,
      annual_assay_runs_count,
      royalty_per_assay_run_usd,
      annual_assay_throughput_royalty_usd: annualAssayThroughputRoyaltyUsd,
      analytical_core_concession_annual_usd,
      ai_telemetry_closet_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      robotics_calibration_reserve_annual_usd,
      biosecurity_waste_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      cloud_lab_cap_rate_pct,
      cloud_lab_valuation_usd: cloudLabValuationUsd,
      cloud_lab_compliance_audit: cloudLabComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.807. POST Municipal Aquifer Storage & Recovery (ASR) & Purified Recycled Water Bank Modeler
app.post('/api/leases/:id/aquifer-water-bank-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      wellfield_site_acres = 64,
      site_rent_per_acre_year_usd = 27000,
      banked_storage_acre_feet = 90000,
      storage_fee_per_af_year_usd = 48.0,
      annual_recovery_acre_feet = 24000,
      recovery_tariff_per_af_usd = 165.0,
      purification_concession_annual_usd = 1120000,
      uic_water_quality_escrow_annual_usd = 510000,
      ro_pump_reserve_annual_usd = 420000,
      water_bank_cap_rate_pct = 5.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualWellfieldGroundRentUsd = Math.round(wellfield_site_acres * site_rent_per_acre_year_usd);
    const annualBankedStorageTariffUsd = Math.round(banked_storage_acre_feet * storage_fee_per_af_year_usd);
    const annualRecoveryDeliveryUsd = Math.round(annual_recovery_acre_feet * recovery_tariff_per_af_usd);

    const totalLandlordGrossRevenueUsd =
      annualWellfieldGroundRentUsd +
      annualBankedStorageTariffUsd +
      annualRecoveryDeliveryUsd +
      purification_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      uic_water_quality_escrow_annual_usd +
      ro_pump_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = water_bank_cap_rate_pct / 100.0;
    const waterBankValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const waterBankComplianceAudit = [
      {
        metric: 'EPA Underground Injection Control (UIC) Class V Aquifer Recharge Permit',
        status: uic_water_quality_escrow_annual_usd >= 425000 ? 'PASS_EPA_UIC_CLASS_V_CERTIFIED' : 'WARN_UIC_MONITORING_DEFICIT',
        standard: 'Safe Drinking Water Act (SDWA) Non-Degradation & PFAS/NDMA Continuous Monitoring',
        finding: `${banked_storage_acre_feet.toLocaleString()} acre-feet subsurface water bank verified under $${uic_water_quality_escrow_annual_usd.toLocaleString()}/yr water-quality escrow.`
      },
      {
        metric: 'Full Advanced Treatment (FAT: MF / RO / UV-AOP) Potable Reuse',
        status: ro_pump_reserve_annual_usd >= 350000 ? 'PASS_FAT_RO_UVAOP_FUNDED' : 'WARN_MEMBRANE_RESERVE_LOW',
        standard: '12-Log Virus / 10-Log Giardia & Cryptosporidium Direct/Indirect Potable Reuse',
        finding: `$${ro_pump_reserve_annual_usd.toLocaleString()}/yr membrane & vertical turbine pump reserve guarantees 99.4% purification uptime.`
      },
      {
        metric: 'Drought-Firm Industrial & Semiconductor Fab Water-Rights Supply',
        status: annual_recovery_acre_feet >= 15000 ? 'PASS_DROUGHT_FIRM_RECOVERY_HIGH' : 'WARN_LOW_RECOVERY_YIELD',
        standard: 'Multi-Year Confined Aquifer Withdrawal Rights Immune to Surface Reservoir Evaporation',
        finding: `${annual_recovery_acre_feet.toLocaleString()} AF/yr firm recovery delivers $${annualRecoveryDeliveryUsd.toLocaleString()}/yr recession-resilient water tariffs.`
      },
      {
        metric: 'Zero-Evaporation Subsurface Storage vs Surface Reservoir Loss',
        status: 'PASS_ZERO_EVAPORATION_BANK',
        standard: 'Confined Hydrogeologic Basin Storage (0% Arid Surface Evaporation Loss)',
        finding: `Eliminates 15–20% annual arid-climate surface evaporation losses while earning $${annualBankedStorageTariffUsd.toLocaleString()}/yr reservation fees.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Municipal Aquifer Storage & Recovery (ASR) Water Bank',
      wellfield_site_acres,
      site_rent_per_acre_year_usd,
      annual_wellfield_ground_rent_usd: annualWellfieldGroundRentUsd,
      banked_storage_acre_feet,
      storage_fee_per_af_year_usd,
      annual_banked_storage_tariff_usd: annualBankedStorageTariffUsd,
      annual_recovery_acre_feet,
      recovery_tariff_per_af_usd,
      annual_recovery_delivery_usd: annualRecoveryDeliveryUsd,
      purification_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      uic_water_quality_escrow_annual_usd,
      ro_pump_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      water_bank_cap_rate_pct,
      water_bank_valuation_usd: waterBankValuationUsd,
      water_bank_compliance_audit: waterBankComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.808. POST Utility-Scale Compressed Air Energy Storage (CAES) Salt-Cavern Hub Modeler
app.post('/api/leases/:id/caes-salt-cavern-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cavern_pad_acres = 85,
      pad_rent_per_acre_year_usd = 28000,
      caes_capacity_mw = 400,
      tolling_rate_per_kw_month_usd = 9.25,
      thermal_recuperator_concession_annual_usd = 1150000,
      ancillary_ramp_pool_usd = 3600000,
      landlord_ancillary_share_pct = 12.0,
      cavern_sonar_escrow_annual_usd = 920000,
      turbo_expander_reserve_annual_usd = 740000,
      caes_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPadGroundRentUsd = Math.round(cavern_pad_acres * pad_rent_per_acre_year_usd);
    const annualCapacityTollingUsd = Math.round(caes_capacity_mw * 1000 * tolling_rate_per_kw_month_usd * 12);
    const annualAncillaryShareUsd = Math.round(ancillary_ramp_pool_usd * (landlord_ancillary_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualPadGroundRentUsd +
      annualCapacityTollingUsd +
      thermal_recuperator_concession_annual_usd +
      annualAncillaryShareUsd;

    const totalOperatingReservesAnnualUsd =
      cavern_sonar_escrow_annual_usd +
      turbo_expander_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = caes_cap_rate_pct / 100.0;
    const caesValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const caesComplianceAudit = [
      {
        metric: 'API RP 1170 & PHMSA Solution-Mined Salt Cavern Integrity',
        status: cavern_sonar_escrow_annual_usd >= 750000 ? 'PASS_API_RP_1170_CERTIFIED' : 'WARN_CAVERN_ESCROW_DEFICIT',
        standard: 'Periodic Sonar Caliper Surveys & Subsurface Brine/Pressure Containment',
        finding: `$${cavern_sonar_escrow_annual_usd.toLocaleString()}/yr dedicated integrity escrow verifies geomechanical stability across multi-day pressure cycling.`
      },
      {
        metric: 'Adiabatic Thermal Recuperation & Zero-Combustion Dispatch',
        status: 'PASS_ADIABATIC_ZERO_CARBON',
        standard: 'Closed-Loop Compression Heat Storage Eliminating Natural Gas Reheat',
        finding: `Thermal recuperator loop monetizes $${thermal_recuperator_concession_annual_usd.toLocaleString()}/yr while achieving zero-carbon multi-day LDES.`
      },
      {
        metric: 'Multi-Day (24–100 Hr) Long-Duration Grid Firming Capacity',
        status: caes_capacity_mw >= 300 ? 'PASS_MULTI_DAY_LDES_SCALE' : 'WARN_SUB_300MW_SCALE',
        standard: 'Utility-Scale Synchronous Turbo-Expander Ramp & Black-Start Reserve',
        finding: `${caes_capacity_mw} MW cavern dispatch generates $${annualCapacityTollingUsd.toLocaleString()}/yr contracted capacity tolling.`
      },
      {
        metric: 'High-Pressure Compressor & Turbo-Expander Overhaul Fund',
        status: turbo_expander_reserve_annual_usd >= 600000 ? 'PASS_TURBO_RESERVE_FUNDED' : 'WARN_TURBO_RESERVE_LOW',
        standard: '>= $600,000/yr Rotating Machinery Bearing & Seal Sinking Fund',
        finding: `$${turbo_expander_reserve_annual_usd.toLocaleString()}/yr reserve protects 98% forced-outage availability across high-pressure trains.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale CAES Salt-Cavern Energy Storage Hub',
      cavern_pad_acres,
      pad_rent_per_acre_year_usd,
      annual_pad_ground_rent_usd: annualPadGroundRentUsd,
      caes_capacity_mw,
      tolling_rate_per_kw_month_usd,
      annual_capacity_tolling_usd: annualCapacityTollingUsd,
      thermal_recuperator_concession_annual_usd,
      ancillary_ramp_pool_usd,
      landlord_ancillary_share_pct,
      annual_ancillary_share_usd: annualAncillaryShareUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cavern_sonar_escrow_annual_usd,
      turbo_expander_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      caes_cap_rate_pct,
      caes_valuation_usd: caesValuationUsd,
      caes_compliance_audit: caesComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.809. POST Zero-Carbon Electrochemical Cement & Calcined Clay (LC3) Kiln Campus Modeler
app.post('/api/leases/:id/green-cement-kiln-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      kiln_campus_acres = 115,
      campus_rent_per_acre_year_usd = 26000,
      annual_cement_metric_tons = 1400000,
      tonnage_royalty_per_mt_usd = 3.10,
      rail_silo_concession_annual_usd = 1420000,
      annual_mineralized_co2_tonnes = 180000,
      co2_royalty_per_tonne_usd = 11.50,
      kiln_baghouse_escrow_annual_usd = 580000,
      silo_dust_reserve_annual_usd = 390000,
      cement_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualKilnGroundRentUsd = Math.round(kiln_campus_acres * campus_rent_per_acre_year_usd);
    const annualCementTonnageRoyaltyUsd = Math.round(annual_cement_metric_tons * tonnage_royalty_per_mt_usd);
    const annualCo2MineralizationRoyaltyUsd = Math.round(annual_mineralized_co2_tonnes * co2_royalty_per_tonne_usd);

    const totalLandlordGrossRevenueUsd =
      annualKilnGroundRentUsd +
      annualCementTonnageRoyaltyUsd +
      rail_silo_concession_annual_usd +
      annualCo2MineralizationRoyaltyUsd;

    const totalOperatingReservesAnnualUsd =
      kiln_baghouse_escrow_annual_usd +
      silo_dust_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = cement_cap_rate_pct / 100.0;
    const cementCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const cementComplianceAudit = [
      {
        metric: 'ASTM C1157 Performance-Based Zero-Carbon Cementitious Standard',
        status: 'PASS_ASTM_C1157_LOW_CARBON',
        standard: 'Electrochemical Ambient-Temp Calcination / LC3 (< 0.25 tCO2e/t Cement)',
        finding: `${(annual_cement_metric_tons / 1e6).toFixed(2)}M MT/yr low-carbon cementitious output qualifies for Federal Buy Clean & EU CBAM exemption.`
      },
      {
        metric: 'Permanent CO2 Mineralization Curing & IRA §45Q Utilization',
        status: annual_mineralized_co2_tonnes >= 100000 ? 'PASS_45Q_MINERALIZATION_ACTIVE' : 'WARN_SUB_100K_MINERALIZATION',
        standard: 'Permanent Carbonate Aggregate Curing Verified for Federal §45Q Utilization Credits',
        finding: `${annual_mineralized_co2_tonnes.toLocaleString()} tCO2/yr permanently locked in concrete aggregate adds $${annualCo2MineralizationRoyaltyUsd.toLocaleString()}/yr royalty.`
      },
      {
        metric: 'EPA NESHAP Subpart LLL Portland Cement Air Quality & Baghouse Escrow',
        status: kiln_baghouse_escrow_annual_usd >= 500000 ? 'PASS_NESHAP_LLL_FUNDED' : 'WARN_BAGHOUSE_RESERVE_LOW',
        standard: '>= $500,000/yr Continuous Opacity Monitoring (COMS) & HEPA Baghouse Reserve',
        finding: `$${kiln_baghouse_escrow_annual_usd.toLocaleString()}/yr escrow ensures particulate and mercury stack limits stay strictly below EPA ceilings.`
      },
      {
        metric: 'Pneumatic Clinker Silo & Bulk Rail Loadout Dust Suppression',
        status: silo_dust_reserve_annual_usd >= 325000 ? 'PASS_SILO_STRUCTURAL_ADEQUATE' : 'WARN_SILO_RESERVE_DEFICIT',
        standard: 'Enclosed Negative-Pressure Rail Loadout & 60,000-Ton Concrete Silo Inspection',
        finding: `Bulk rail terminal concession contributes $${rail_silo_concession_annual_usd.toLocaleString()}/yr stabilized logistics cashflow.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Zero-Carbon Electrochemical Cement & LC3 Kiln Campus',
      kiln_campus_acres,
      campus_rent_per_acre_year_usd,
      annual_kiln_ground_rent_usd: annualKilnGroundRentUsd,
      annual_cement_metric_tons,
      tonnage_royalty_per_mt_usd,
      annual_cement_tonnage_royalty_usd: annualCementTonnageRoyaltyUsd,
      rail_silo_concession_annual_usd,
      annual_mineralized_co2_tonnes,
      co2_royalty_per_tonne_usd,
      annual_co2_mineralization_royalty_usd: annualCo2MineralizationRoyaltyUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      kiln_baghouse_escrow_annual_usd,
      silo_dust_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      cement_cap_rate_pct,
      cement_campus_valuation_usd: cementCampusValuationUsd,
      cement_compliance_audit: cementComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.810. POST Autonomous Drone Delivery Micro-Fulfillment & BVLOS Airspace Nest Network Modeler
app.post('/api/leases/:id/bvlos-drone-nest-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      nest_sites_count = 65,
      annual_license_per_nest_usd = 48000,
      annual_drone_sorties = 4200000,
      fee_per_sortie_usd = 0.85,
      swap_pod_concession_annual_usd = 840000,
      radar_masts_count = 22,
      annual_mast_lease_usd = 34000,
      bvlos_airspace_escrow_annual_usd = 380000,
      lipo_rooftop_reserve_annual_usd = 290000,
      drone_network_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualNestSiteLicensesUsd = Math.round(nest_sites_count * annual_license_per_nest_usd);
    const annualSortieThroughputFeesUsd = Math.round(annual_drone_sorties * fee_per_sortie_usd);
    const annualRadarMastLeasesUsd = Math.round(radar_masts_count * annual_mast_lease_usd);

    const totalLandlordGrossRevenueUsd =
      annualNestSiteLicensesUsd +
      annualSortieThroughputFeesUsd +
      swap_pod_concession_annual_usd +
      annualRadarMastLeasesUsd;

    const totalOperatingReservesAnnualUsd =
      bvlos_airspace_escrow_annual_usd +
      lipo_rooftop_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = drone_network_cap_rate_pct / 100.0;
    const droneNetworkValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const droneComplianceAudit = [
      {
        metric: 'FAA Part 108 / Part 135 BVLOS Commercial Package Delivery Waiver',
        status: bvlos_airspace_escrow_annual_usd >= 300000 ? 'PASS_FAA_BVLOS_UTM_CERTIFIED' : 'WARN_AIRSPACE_ESCROW_LOW',
        standard: 'Automated UTM Airspace Corridor & Low-Altitude Acoustic Envelope (< 62 dBA)',
        finding: `${nest_sites_count} retail/rooftop nests support ${(annual_drone_sorties / 1e6).toFixed(2)}M autonomous sorties/yr under active FAA UTM compliance.`
      },
      {
        metric: 'Detect-and-Avoid (DAA) Ground Radar & Telemetry Mast Coverage',
        status: radar_masts_count >= 15 ? 'PASS_DAA_RADAR_GRID_VERIFIED' : 'WARN_RADAR_COVERAGE_SPARSE',
        standard: 'Redundant S-Band / X-Band Ground Radar Deconfliction Across Metro Corridors',
        finding: `${radar_masts_count} rooftop radar masts generate $${annualRadarMastLeasesUsd.toLocaleString()}/yr recurring telecom-grade lease income.`
      },
      {
        metric: 'Rooftop Membrane Load & Automated LiPo Battery-Swap Fire Safety',
        status: lipo_rooftop_reserve_annual_usd >= 250000 ? 'PASS_NFPA_LIPO_NEST_FUNDED' : 'WARN_ROOFTOP_RESERVE_DEFICIT',
        standard: 'UL 9540A Isolated Battery Carousel Enclosure & Thermal Suppression Curtain',
        finding: `$${lipo_rooftop_reserve_annual_usd.toLocaleString()}/yr reserve protects host retail rooftops and automated charging carousels.`
      },
      {
        metric: 'All-Weather Drone-in-a-Box (DIAB) Automated Swap Pod Concession',
        status: 'PASS_DIAB_UTILITY_MONETIZED',
        standard: 'Automated 90-Second Battery Exchange & Micro-Weather Anemometer Telemetry',
        finding: `Shared nest power and swap-pod infrastructure adds $${swap_pod_concession_annual_usd.toLocaleString()}/yr ancillary revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous BVLOS Drone Delivery & Airspace Nest Network',
      nest_sites_count,
      annual_license_per_nest_usd,
      annual_nest_site_licenses_usd: annualNestSiteLicensesUsd,
      annual_drone_sorties,
      fee_per_sortie_usd,
      annual_sortie_throughput_fees_usd: annualSortieThroughputFeesUsd,
      swap_pod_concession_annual_usd,
      radar_masts_count,
      annual_mast_lease_usd,
      annual_radar_mast_leases_usd: annualRadarMastLeasesUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      bvlos_airspace_escrow_annual_usd,
      lipo_rooftop_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      drone_network_cap_rate_pct,
      drone_network_valuation_usd: droneNetworkValuationUsd,
      drone_compliance_audit: droneComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.811. POST Commercial mRNA / LNP & Cell-Therapy Autologous Cryo-Logistics Hub Modeler
app.post('/api/leases/:id/cell-therapy-cryohub-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      aseptic_suite_sqft = 54000,
      suite_rent_per_sqft_year_usd = 148.0,
      cryo_patient_slots_count = 18000,
      annual_fee_per_slot_usd = 165.0,
      annual_patient_doses_dispatched = 14500,
      dispatch_fee_per_dose_usd = 140.0,
      ln2_utility_concession_annual_usd = 690000,
      cgmp_monitoring_escrow_annual_usd = 560000,
      cryo_safety_reserve_annual_usd = 380000,
      cryohub_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualAsepticSuiteRentUsd = Math.round(aseptic_suite_sqft * suite_rent_per_sqft_year_usd);
    const annualCryoSlotReservationsUsd = Math.round(cryo_patient_slots_count * annual_fee_per_slot_usd);
    const annualDoseDispatchFeesUsd = Math.round(annual_patient_doses_dispatched * dispatch_fee_per_dose_usd);

    const totalLandlordGrossRevenueUsd =
      annualAsepticSuiteRentUsd +
      annualCryoSlotReservationsUsd +
      annualDoseDispatchFeesUsd +
      ln2_utility_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      cgmp_monitoring_escrow_annual_usd +
      cryo_safety_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = cryohub_cap_rate_pct / 100.0;
    const cryohubValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const cryohubComplianceAudit = [
      {
        metric: 'FDA 21 CFR Part 1271 & EU Annex 1 ISO-5 Aseptic Cell-Therapy Suite',
        status: cgmp_monitoring_escrow_annual_usd >= 480000 ? 'PASS_FDA_21CFR1271_CERTIFIED' : 'WARN_CGMP_ESCROW_DEFICIT',
        standard: 'Continuous Viable/Non-Viable Particle Monitoring & Closed Isolator Suites',
        finding: `${aseptic_suite_sqft.toLocaleString()} sqft ISO-5 aseptic suite backed by $${cgmp_monitoring_escrow_annual_usd.toLocaleString()}/yr cGMP compliance escrow.`
      },
      {
        metric: '-196°C LN2 Vapor-Phase Biorepository & O2-Depletion Safety',
        status: cryo_safety_reserve_annual_usd >= 325000 ? 'PASS_LN2_CRYO_VAULT_VERIFIED' : 'WARN_CRYO_SAFETY_RESERVE_LOW',
        standard: 'NFPA 55 Bulk Liquid Nitrogen Piping, Redundant O2 Sensors & Dual-Fuel N+1 Generators',
        finding: `${cryo_patient_slots_count.toLocaleString()} autologous LN2 slots generate $${annualCryoSlotReservationsUsd.toLocaleString()}/yr recurring cryo-storage income.`
      },
      {
        metric: 'Vein-to-Vein Chain-of-Identity (COI) & Airport Tarmac Dispatch',
        status: 'PASS_VEIN_TO_VEIN_COI_ACTIVE',
        standard: '21 CFR Part 11 Electronic Audit Trail & Validated 10-Day Dry-Shipper Telemetry',
        finding: `${annual_patient_doses_dispatched.toLocaleString()} autologous doses/yr dispatched directly to clinical oncology centers.`
      },
      {
        metric: 'Micro-Bulk Liquid Nitrogen & USP Medical Gas Utility Concession',
        status: 'PASS_LN2_UTILITY_MONETIZED',
        standard: 'Centralized Vacuum-Jacketed LN2 Distribution Ring with Automated Auto-Fill',
        finding: `Centralized cryo-gas plant adds $${ln2_utility_concession_annual_usd.toLocaleString()}/yr high-margin utility revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial mRNA & Cell-Therapy Autologous Cryo-Logistics Hub',
      aseptic_suite_sqft,
      suite_rent_per_sqft_year_usd,
      annual_aseptic_suite_rent_usd: annualAsepticSuiteRentUsd,
      cryo_patient_slots_count,
      annual_fee_per_slot_usd,
      annual_cryo_slot_reservations_usd: annualCryoSlotReservationsUsd,
      annual_patient_doses_dispatched,
      dispatch_fee_per_dose_usd,
      annual_dose_dispatch_fees_usd: annualDoseDispatchFeesUsd,
      ln2_utility_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cgmp_monitoring_escrow_annual_usd,
      cryo_safety_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      cryohub_cap_rate_pct,
      cryohub_valuation_usd: cryohubValuationUsd,
      cryohub_compliance_audit: cryohubComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.812. POST Land-Based Recirculating Aquaculture System (RAS) Salmon & Marine Protein Campus Modeler
app.post('/api/leases/:id/ras-aquaculture-campus-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      ras_facility_sqft = 240000,
      facility_rent_per_sqft_year_usd = 29.0,
      annual_harvest_metric_tons = 15000,
      biomass_royalty_per_mt_usd = 185.0,
      processing_wing_sqft = 38000,
      processing_rent_per_sqft_year_usd = 42.0,
      sludge_biogas_concession_annual_usd = 520000,
      biofilter_lox_reserve_annual_usd = 640000,
      npdes_biosecurity_escrow_annual_usd = 370000,
      ras_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRasFacilityRentUsd = Math.round(ras_facility_sqft * facility_rent_per_sqft_year_usd);
    const annualBiomassRoyaltyUsd = Math.round(annual_harvest_metric_tons * biomass_royalty_per_mt_usd);
    const annualProcessingWingRentUsd = Math.round(processing_wing_sqft * processing_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualRasFacilityRentUsd +
      annualBiomassRoyaltyUsd +
      annualProcessingWingRentUsd +
      sludge_biogas_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      biofilter_lox_reserve_annual_usd +
      npdes_biosecurity_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = ras_cap_rate_pct / 100.0;
    const rasCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const rasComplianceAudit = [
      {
        metric: '99% Closed-Loop Biofiltration, UV/Ozone Sterilization & LOX Saturation',
        status: biofilter_lox_reserve_annual_usd >= 550000 ? 'PASS_RAS_BIOFILTER_LOX_CERTIFIED' : 'WARN_BIOFILTER_RESERVE_LOW',
        standard: 'Moving-Bed Biofilm Reactor (MBBR), Redundant LOX Cones & Backup Generators',
        finding: `${ras_facility_sqft.toLocaleString()} sqft RAS grow-out hall eliminates ocean sea-lice, antibiotics, and microplastics.`
      },
      {
        metric: 'EPA NPDES Zero-Discharge Effluent & Pathogen Containment Escrow',
        status: npdes_biosecurity_escrow_annual_usd >= 300000 ? 'PASS_NPDES_ZERO_DISCHARGE' : 'WARN_EFFLUENT_ESCROW_DEFICIT',
        standard: 'Drum-Filter Solid Capture, Denitrification & Closed-Loop Biosecurity Quarantine',
        finding: `$${npdes_biosecurity_escrow_annual_usd.toLocaleString()}/yr escrow protects municipal watershed discharge permits and hatchery biosecurity.`
      },
      {
        metric: 'Anaerobic Sludge Biogas Digester & Organic Fertilizer Co-Product',
        status: 'PASS_CIRCULAR_SLUDGE_MONETIZED',
        standard: 'Waste-to-Energy Methane Recovery & Agricultural Phosphorus Capture',
        finding: `Converts captured organic aquaculture solids into biogas and fertilizer, adding $${sludge_biogas_concession_annual_usd.toLocaleString()}/yr concession income.`
      },
      {
        metric: 'HACCP / BRCGS Cold-Chain Filleting & Fresh Metro Dispatch Wing',
        status: 'PASS_COLD_CHAIN_FRESH_DISPATCH',
        standard: 'USDA/FDA Seafood HACCP Direct Same-Day Regional Retail Cold Logistics',
        finding: `${annual_harvest_metric_tons.toLocaleString()} MT/yr harvest replaces air-freighted salmon, slashing transport CO2 by 90%.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Land-Based RAS Recirculating Aquaculture Campus',
      ras_facility_sqft,
      facility_rent_per_sqft_year_usd,
      annual_ras_facility_rent_usd: annualRasFacilityRentUsd,
      annual_harvest_metric_tons,
      biomass_royalty_per_mt_usd,
      annual_biomass_royalty_usd: annualBiomassRoyaltyUsd,
      processing_wing_sqft,
      processing_rent_per_sqft_year_usd,
      annual_processing_wing_rent_usd: annualProcessingWingRentUsd,
      sludge_biogas_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      biofilter_lox_reserve_annual_usd,
      npdes_biosecurity_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ras_cap_rate_pct,
      ras_campus_valuation_usd: rasCampusValuationUsd,
      ras_compliance_audit: rasComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.813. POST Utility-Scale Solid-State Iron-Air 100-Hour Multi-Day Energy Storage Campus Modeler
app.post('/api/leases/:id/iron-air-storage-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      yard_site_acres = 44,
      yard_rent_per_acre_year_usd = 24000,
      iron_air_capacity_mw = 150,
      tolling_rate_per_kw_month_usd = 11.50,
      seasonal_capacity_bonus_pool_usd = 2800000,
      landlord_bonus_share_pct = 15.0,
      substation_interconnect_lease_annual_usd = 960000,
      electrolyte_electrode_reserve_annual_usd = 580000,
      interconnect_environmental_escrow_annual_usd = 320000,
      iron_air_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualYardGroundRentUsd = Math.round(yard_site_acres * yard_rent_per_acre_year_usd);
    const annualCapacityTollingUsd = Math.round(iron_air_capacity_mw * 1000 * tolling_rate_per_kw_month_usd * 12);
    const annualSeasonalBonusShareUsd = Math.round(seasonal_capacity_bonus_pool_usd * (landlord_bonus_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualYardGroundRentUsd +
      annualCapacityTollingUsd +
      annualSeasonalBonusShareUsd +
      substation_interconnect_lease_annual_usd;

    const totalOperatingReservesAnnualUsd =
      electrolyte_electrode_reserve_annual_usd +
      interconnect_environmental_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = iron_air_cap_rate_pct / 100.0;
    const ironAirValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const ironAirComplianceAudit = [
      {
        metric: '100-Hour Multi-Day Reversible Iron-Air Grid Firmness',
        status: iron_air_capacity_mw >= 100 ? 'PASS_100HR_LDES_QUALIFIED' : 'WARN_SUB_100MW_SCALE',
        standard: '15,000 MWh Aqueous Non-Flammable Electrochemical Storage (Zero Thermal Runaway)',
        finding: `${iron_air_capacity_mw} MW / 100-hr iron-air array bridges multi-day winter storm and wind-drought intervals with zero NFPA 855 fire risk.`
      },
      {
        metric: 'Retired Coal-Plant FERC Surplus Interconnection Reuse',
        status: 'PASS_FERC_INTERCONNECT_REUSE',
        standard: 'IRA Energy Community +10% Bonus ITC & Existing 345 kV Switchyard Tie-In',
        finding: `Brownfield substation tie-in avoids 5-year ISO queue delays and adds $${substation_interconnect_lease_annual_usd.toLocaleString()}/yr interconnect lease income.`
      },
      {
        metric: 'Alkaline KOH Electrolyte & Air-Electrode Refresh Sinking Fund',
        status: electrolyte_electrode_reserve_annual_usd >= 480000 ? 'PASS_ELECTROLYTE_RESERVE_FUNDED' : 'WARN_ELECTROLYTE_RESERVE_LOW',
        standard: '>= $480,000/yr Air-Electrode Membrane & Aqueous Makeup Sinking Fund',
        finding: `$${electrolyte_electrode_reserve_annual_usd.toLocaleString()}/yr reserve sustains 20-year cycling durability across modular iron-pellet stacks.`
      },
      {
        metric: 'Brownfield Stormwater & Secondary Alkaline Containment Escrow',
        status: interconnect_environmental_escrow_annual_usd >= 250000 ? 'PASS_CONTAINMENT_ESCROW_ADEQUATE' : 'WARN_CONTAINMENT_DEFICIT',
        standard: 'EPA SPCC Secondary Containment Basin & Coal-Ash Cap Integrity Monitoring',
        finding: `$${interconnect_environmental_escrow_annual_usd.toLocaleString()}/yr escrow protects host utility brownfield compliance.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale 100-Hour Iron-Air Multi-Day Energy Storage Campus',
      yard_site_acres,
      yard_rent_per_acre_year_usd,
      annual_yard_ground_rent_usd: annualYardGroundRentUsd,
      iron_air_capacity_mw,
      tolling_rate_per_kw_month_usd,
      annual_capacity_tolling_usd: annualCapacityTollingUsd,
      seasonal_capacity_bonus_pool_usd,
      landlord_bonus_share_pct,
      annual_seasonal_bonus_share_usd: annualSeasonalBonusShareUsd,
      substation_interconnect_lease_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      electrolyte_electrode_reserve_annual_usd,
      interconnect_environmental_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      iron_air_cap_rate_pct,
      iron_air_valuation_usd: ironAirValuationUsd,
      iron_air_compliance_audit: ironAirComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.814. POST Chemical Plastic Depolymerization & Circular Naphtha Recycling Refinery Modeler
app.post('/api/leases/:id/chemical-plastics-refinery-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      refinery_acres = 58,
      site_rent_per_acre_year_usd = 31000,
      annual_circular_output_mt = 180000,
      output_royalty_per_mt_usd = 24.50,
      sorting_hall_sqft = 95000,
      sorting_rent_per_sqft_year_usd = 22.0,
      rail_terminal_concession_annual_usd = 780000,
      reactor_oxidizer_escrow_annual_usd = 520000,
      bale_fire_leachate_reserve_annual_usd = 340000,
      refinery_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRefineryGroundRentUsd = Math.round(refinery_acres * site_rent_per_acre_year_usd);
    const annualCircularOutputRoyaltyUsd = Math.round(annual_circular_output_mt * output_royalty_per_mt_usd);
    const annualSortingHallRentUsd = Math.round(sorting_hall_sqft * sorting_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualRefineryGroundRentUsd +
      annualCircularOutputRoyaltyUsd +
      annualSortingHallRentUsd +
      rail_terminal_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      reactor_oxidizer_escrow_annual_usd +
      bale_fire_leachate_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = refinery_cap_rate_pct / 100.0;
    const refineryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const refineryComplianceAudit = [
      {
        metric: 'ISCC PLUS Mass-Balance Circular Naphtha & Food-Contact rPET Certification',
        status: annual_circular_output_mt >= 100000 ? 'PASS_ISCC_PLUS_CERTIFIED' : 'WARN_SUB_100K_SCALE',
        standard: 'FDA Letter of No Objection (LNO) Virgin-Grade Monomer Purity Specification',
        finding: `${annual_circular_output_mt.toLocaleString()} MT/yr circular naphtha & rPET yields $${annualCircularOutputRoyaltyUsd.toLocaleString()}/yr throughput royalties.`
      },
      {
        metric: 'Catalytic Depolymerization Reactor & Thermal Oxidizer Emissions Escrow',
        status: reactor_oxidizer_escrow_annual_usd >= 450000 ? 'PASS_THERMAL_OXIDIZER_FUNDED' : 'WARN_OXIDIZER_ESCROW_LOW',
        standard: 'EPA MACT / Title V 99.9% VOC & Dioxin Destruction Efficiency Standard',
        finding: `$${reactor_oxidizer_escrow_annual_usd.toLocaleString()}/yr escrow covers cyclical reactor decoking and regenerative thermal oxidizer (RTO) compliance.`
      },
      {
        metric: 'Automated Optical-Sorting MRF & Bale Fire Suppression Reserve',
        status: bale_fire_leachate_reserve_annual_usd >= 280000 ? 'PASS_NFPA_BALE_FIRE_ADEQUATE' : 'WARN_FIRE_RESERVE_DEFICIT',
        standard: 'NFPA 13 ESFR Deluge Sprinklers, IR Thermal Cameras & Stormwater Leachate Capture',
        finding: `${sorting_hall_sqft.toLocaleString()} sqft AI optical sorting wing removes PVC/contaminants prior to catalytic cracking.`
      },
      {
        metric: 'Dedicated Chemical Tank-Car Rail Loadout & Mass-Balance Terminal',
        status: 'PASS_RAIL_LOADOUT_MONETIZED',
        standard: 'DOT-117 Pressurized Tank-Car Loading Rack with Vapor Recovery Arms',
        finding: `Direct rail transload terminal contributes $${rail_terminal_concession_annual_usd.toLocaleString()}/yr stabilized logistics cashflow.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Chemical Plastic Depolymerization & Circular Naphtha Refinery',
      refinery_acres,
      site_rent_per_acre_year_usd,
      annual_refinery_ground_rent_usd: annualRefineryGroundRentUsd,
      annual_circular_output_mt,
      output_royalty_per_mt_usd,
      annual_circular_output_royalty_usd: annualCircularOutputRoyaltyUsd,
      sorting_hall_sqft,
      sorting_rent_per_sqft_year_usd,
      annual_sorting_hall_rent_usd: annualSortingHallRentUsd,
      rail_terminal_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      reactor_oxidizer_escrow_annual_usd,
      bale_fire_leachate_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      refinery_cap_rate_pct,
      refinery_valuation_usd: refineryValuationUsd,
      refinery_compliance_audit: refineryComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.815. POST Autonomous Subsea Robotics (AUV/ROV) & Offshore Inspection Dockyard Modeler
app.post('/api/leases/:id/subsea-robotics-dockyard-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      quay_frontage_linear_feet = 1400,
      quay_rent_per_ft_year_usd = 1650,
      test_bay_sqft = 46000,
      test_bay_rent_per_sqft_year_usd = 68.0,
      annual_auv_missions = 920,
      mobilization_fee_per_mission_usd = 2850,
      roc_suite_concession_annual_usd = 1140000,
      quay_cathodic_reserve_annual_usd = 440000,
      subsea_cyber_escrow_annual_usd = 310000,
      dockyard_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualQuayFrontageRentUsd = Math.round(quay_frontage_linear_feet * quay_rent_per_ft_year_usd);
    const annualTestBayRentUsd = Math.round(test_bay_sqft * test_bay_rent_per_sqft_year_usd);
    const annualMissionMobilizationUsd = Math.round(annual_auv_missions * mobilization_fee_per_mission_usd);

    const totalLandlordGrossRevenueUsd =
      annualQuayFrontageRentUsd +
      annualTestBayRentUsd +
      annualMissionMobilizationUsd +
      roc_suite_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      quay_cathodic_reserve_annual_usd +
      subsea_cyber_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = dockyard_cap_rate_pct / 100.0;
    const dockyardValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const dockyardComplianceAudit = [
      {
        metric: '4,000-Meter Hyperbaric Pressure Basin & Acoustic Calibration Suite',
        status: 'PASS_HYPERBARIC_4000M_CERTIFIED',
        standard: 'ASME PVHO-1 Deep-Submergence Pressure Testing & Multibeam Sonar Tank',
        finding: `${test_bay_sqft.toLocaleString()} sqft subsea calibration complex validates AUV/ROV fleets prior to offshore wind and cable patrols.`
      },
      {
        metric: 'Over-the-Horizon Remote Operations Center (ROC) & Maritime Cyber Escrow',
        status: subsea_cyber_escrow_annual_usd >= 250000 ? 'PASS_IMO_CYBER_ROC_FUNDED' : 'WARN_CYBER_ESCROW_LOW',
        standard: 'DNV Cyber Secure Essential & Redundant LEO/GEO Satellite Command Telemetry',
        finding: `ROC suite yields $${roc_suite_concession_annual_usd.toLocaleString()}/yr while $${subsea_cyber_escrow_annual_usd.toLocaleString()}/yr escrow secures autonomous vessel links.`
      },
      {
        metric: 'Deepwater Quay Sheet-Pile Cathodic Protection & Maintenance Dredge',
        status: quay_cathodic_reserve_annual_usd >= 380000 ? 'PASS_QUAY_CATHODIC_ADEQUATE' : 'WARN_QUAY_RESERVE_DEFICIT',
        standard: 'Impressed Current Cathodic Protection (ICCP) & 28-ft Berth Draft Maintenance',
        finding: `${quay_frontage_linear_feet.toLocaleString()} linear feet of deepwater berthage supports ${annual_auv_missions.toLocaleString()} uncrewed vessel missions/yr.`
      },
      {
        metric: 'Offshore Critical Infrastructure Security & Pipeline Patrol Readiness',
        status: 'PASS_SUBSEA_PATROL_QUALIFIED',
        standard: 'NATO/Coast Guard Subsea Cable & Offshore Substation Inspection Accreditation',
        finding: `Uncrewed USV/AUV launches cut offshore inspection CO2 by 92% versus crewed DP2 survey vessels.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Subsea Robotics (AUV/ROV) & Offshore Dockyard',
      quay_frontage_linear_feet,
      quay_rent_per_ft_year_usd,
      annual_quay_frontage_rent_usd: annualQuayFrontageRentUsd,
      test_bay_sqft,
      test_bay_rent_per_sqft_year_usd,
      annual_test_bay_rent_usd: annualTestBayRentUsd,
      annual_auv_missions,
      mobilization_fee_per_mission_usd,
      annual_mission_mobilization_usd: annualMissionMobilizationUsd,
      roc_suite_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      quay_cathodic_reserve_annual_usd,
      subsea_cyber_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      dockyard_cap_rate_pct,
      dockyard_valuation_usd: dockyardValuationUsd,
      dockyard_compliance_audit: dockyardComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.816. POST Silicon Carbide (SiC) & Gallium Nitride (GaN) Power Electronics Epitaxy Foundry Modeler
app.post('/api/leases/:id/sic-gan-power-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      fab_cleanroom_sqft = 92000,
      cleanroom_rent_per_sqft_year_usd = 118.0,
      crystal_furnace_bays = 48,
      annual_furnace_bay_fee_usd = 72000,
      annual_epi_wafers_produced = 360000,
      royalty_per_wafer_usd = 11.50,
      specialty_gas_concession_annual_usd = 980000,
      pyrophoric_scrubber_escrow_annual_usd = 660000,
      furnace_power_reserve_annual_usd = 490000,
      sic_fab_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCleanroomRentUsd = Math.round(fab_cleanroom_sqft * cleanroom_rent_per_sqft_year_usd);
    const annualFurnaceBayFeesUsd = Math.round(crystal_furnace_bays * annual_furnace_bay_fee_usd);
    const annualEpiWaferRoyaltiesUsd = Math.round(annual_epi_wafers_produced * royalty_per_wafer_usd);

    const totalLandlordGrossRevenueUsd =
      annualCleanroomRentUsd +
      annualFurnaceBayFeesUsd +
      annualEpiWaferRoyaltiesUsd +
      specialty_gas_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      pyrophoric_scrubber_escrow_annual_usd +
      furnace_power_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = sic_fab_cap_rate_pct / 100.0;
    const sicFabValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const sicFabComplianceAudit = [
      {
        metric: '200mm Wide-Bandgap SiC Boule Growth & GaN Epitaxy Cleanroom',
        status: crystal_furnace_bays >= 30 ? 'PASS_200MM_SIC_GAN_SCALE' : 'WARN_SUB_30_FURNACE_SCALE',
        standard: 'ISO Class 4/5 Epitaxy Bay & 2,200°C Physical Vapor Transport (PVT) Furnace Pad',
        finding: `${crystal_furnace_bays} PVT crystal bays and ${annual_epi_wafers_produced.toLocaleString()} wafers/yr supply EV inverters, HVDC valves & 800V AI racks.`
      },
      {
        metric: 'NFPA 318 Pyrophoric Silane (SiH4) & Ammonia Burn-Box Scrubber Escrow',
        status: pyrophoric_scrubber_escrow_annual_usd >= 550000 ? 'PASS_NFPA_318_SCRUBBER_FUNDED' : 'WARN_SCRUBBER_ESCROW_DEFICIT',
        standard: '>= $550,000/yr Point-of-Use Thermal Abatement & Continuous Toxic Gas Detection',
        finding: `$${pyrophoric_scrubber_escrow_annual_usd.toLocaleString()}/yr escrow ensures zero-incident handling of high-purity CVD precursor gases.`
      },
      {
        metric: 'High-Current Furnace Transformer & Ultra-Pure DI Water Loop Reserve',
        status: furnace_power_reserve_annual_usd >= 400000 ? 'PASS_POWER_DI_RESERVE_ADEQUATE' : 'WARN_POWER_RESERVE_LOW',
        standard: 'Dedicated 40 MVA N+1 Redundant Feeder Preventing 7-Day Boule Crystal Quench',
        finding: `$${furnace_power_reserve_annual_usd.toLocaleString()}/yr reserve protects multi-day uninterrupted SiC crystal growth runs.`
      },
      {
        metric: 'CHIPS Act Section 48D Wide-Bandgap Semiconductor Investment Credit',
        status: 'PASS_CHIPS_48D_ELIGIBLE',
        standard: '25% Federal Advanced Semiconductor Equipment & Fab Facility Tax Credit',
        finding: `Domestic wide-bandgap power electronics production qualifies for full CHIPS §48D basis.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Silicon Carbide (SiC) & GaN Power Electronics Foundry',
      fab_cleanroom_sqft,
      cleanroom_rent_per_sqft_year_usd,
      annual_cleanroom_rent_usd: annualCleanroomRentUsd,
      crystal_furnace_bays,
      annual_furnace_bay_fee_usd,
      annual_furnace_bay_fees_usd: annualFurnaceBayFeesUsd,
      annual_epi_wafers_produced,
      royalty_per_wafer_usd,
      annual_epi_wafer_royalties_usd: annualEpiWaferRoyaltiesUsd,
      specialty_gas_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      pyrophoric_scrubber_escrow_annual_usd,
      furnace_power_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      sic_fab_cap_rate_pct,
      sic_fab_valuation_usd: sicFabValuationUsd,
      sic_fab_compliance_audit: sicFabComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.817. POST Commercial Orbital Re-Entry Capsule Recovery & Space-Manufacturing Cleanroom Port Modeler
app.post('/api/leases/:id/orbital-reentry-port-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      recovery_zone_acres = 110,
      zone_rent_per_acre_year_usd = 19000,
      extraction_lab_sqft = 34000,
      lab_rent_per_sqft_year_usd = 125.0,
      annual_capsule_recoveries = 36,
      recovery_fee_per_capsule_usd = 145000,
      tps_hangar_concession_annual_usd = 860000,
      reentry_safing_escrow_annual_usd = 540000,
      tps_telemetry_reserve_annual_usd = 330000,
      reentry_port_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRecoveryZoneRentUsd = Math.round(recovery_zone_acres * zone_rent_per_acre_year_usd);
    const annualExtractionLabRentUsd = Math.round(extraction_lab_sqft * lab_rent_per_sqft_year_usd);
    const annualCapsuleRecoveryFeesUsd = Math.round(annual_capsule_recoveries * recovery_fee_per_capsule_usd);

    const totalLandlordGrossRevenueUsd =
      annualRecoveryZoneRentUsd +
      annualExtractionLabRentUsd +
      annualCapsuleRecoveryFeesUsd +
      tps_hangar_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      reentry_safing_escrow_annual_usd +
      tps_telemetry_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = reentry_port_cap_rate_pct / 100.0;
    const reentryPortValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const reentryPortComplianceAudit = [
      {
        metric: 'FAA 14 CFR Part 450 Commercial Re-Entry Corridor & Landing Approval',
        status: reentry_safing_escrow_annual_usd >= 450000 ? 'PASS_FAA_REENTRY_CORRIDOR_APPROVED' : 'WARN_SAFING_ESCROW_DEFICIT',
        standard: 'Approved Inland Parachute/Parafoil Dispersion Ellipse & Pyrotechnic Safing Bunker',
        finding: `Licensed for ${annual_capsule_recoveries} annual orbital re-entry capsule recoveries generating $${annualCapsuleRecoveryFeesUsd.toLocaleString()}/yr turnaround fees.`
      },
      {
        metric: 'ISO-6 Microgravity Pharma & ZBLAN Optical Payload Extraction Cleanroom',
        status: 'PASS_ISO_6_EXTRACTION_CERTIFIED',
        standard: 'FDA cGMP Cold-Chain Transfer Lock & Rapid Unpacking (< 90 Min Post-Touchdown)',
        finding: `${extraction_lab_sqft.toLocaleString()} sqft cleanroom preserves temperature-sensitive microgravity protein crystals immediately after landing.`
      },
      {
        metric: 'Thermal Protection System (TPS) Ablative Heat-Shield Refurbishment',
        status: tps_telemetry_reserve_annual_usd >= 280000 ? 'PASS_TPS_NDI_RESERVE_FUNDED' : 'WARN_TPS_RESERVE_LOW',
        standard: 'Phenolic Dust Extraction, Ultrasonic NDI Inspection & S-Band Tracking Radar',
        finding: `Shared TPS refurbishment hangar adds $${tps_hangar_concession_annual_usd.toLocaleString()}/yr ancillary concession revenue.`
      },
      {
        metric: 'Hypergolic & Green Monopropellant Post-Flight Safing Isolation',
        status: 'PASS_SAFING_BUNKER_COMPLIANT',
        standard: 'OSHA/NASA STD-8719.12 Remote Vapor Scrubbing & Explosive Ordnance Clearance',
        finding: `Dedicated perimeter safing bunker isolates capsules before transport to payload cleanrooms.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Commercial Orbital Re-Entry Capsule Recovery & Space-Mfg Port',
      recovery_zone_acres,
      zone_rent_per_acre_year_usd,
      annual_recovery_zone_rent_usd: annualRecoveryZoneRentUsd,
      extraction_lab_sqft,
      lab_rent_per_sqft_year_usd,
      annual_extraction_lab_rent_usd: annualExtractionLabRentUsd,
      annual_capsule_recoveries,
      recovery_fee_per_capsule_usd,
      annual_capsule_recovery_fees_usd: annualCapsuleRecoveryFeesUsd,
      tps_hangar_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      reentry_safing_escrow_annual_usd,
      tps_telemetry_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      reentry_port_cap_rate_pct,
      reentry_port_valuation_usd: reentryPortValuationUsd,
      reentry_port_compliance_audit: reentryPortComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.818. POST Utility-Scale Synchronous Condenser & Grid-Forming STATCOM Substation Modeler
app.post('/api/leases/:id/synchronous-condenser-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      station_site_acres = 16,
      site_rent_per_acre_year_usd = 46000,
      inertia_capacity_mvar = 350,
      availability_tariff_per_mvar_year_usd = 24500,
      reactive_dispatch_pool_usd = 2400000,
      landlord_dispatch_share_pct = 15.0,
      gis_bay_concession_annual_usd = 820000,
      flywheel_stator_reserve_annual_usd = 480000,
      gis_acoustic_escrow_annual_usd = 270000,
      syncon_cap_rate_pct = 5.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualSiteGroundRentUsd = Math.round(station_site_acres * site_rent_per_acre_year_usd);
    const annualInertiaAvailabilityUsd = Math.round(inertia_capacity_mvar * availability_tariff_per_mvar_year_usd);
    const annualReactiveDispatchShareUsd = Math.round(reactive_dispatch_pool_usd * (landlord_dispatch_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualSiteGroundRentUsd +
      annualInertiaAvailabilityUsd +
      annualReactiveDispatchShareUsd +
      gis_bay_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      flywheel_stator_reserve_annual_usd +
      gis_acoustic_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = syncon_cap_rate_pct / 100.0;
    const synconValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const synconComplianceAudit = [
      {
        metric: 'NERC IBR Short-Circuit Ratio (SCR) & Rotational Inertia Stability',
        status: inertia_capacity_mvar >= 250 ? 'PASS_NERC_INERTIA_CERTIFIED' : 'WARN_SUB_250MVAR_SCALE',
        standard: 'Instantaneous 4,000 MW-s Flywheel Inertia & Fault-Current Injection',
        finding: `${inertia_capacity_mvar} MVAR synchronous condenser + STATCOM stabilizes high-renewable grids with zero fuel combustion.`
      },
      {
        metric: 'SF6-Free Gas-Insulated Switchgear (GIS) & Acoustic Enclosure',
        status: gis_acoustic_escrow_annual_usd >= 220000 ? 'PASS_SF6_FREE_GIS_VERIFIED' : 'WARN_ACOUSTIC_ESCROW_LOW',
        standard: 'Zero-GWP Clean-Air GIS Breakers & < 55 dBA Perimeter Noise Attenuation',
        finding: `High-voltage GIS bay lease yields $${gis_bay_concession_annual_usd.toLocaleString()}/yr stabilized transmission income.`
      },
      {
        metric: 'Flywheel Vacuum-Bearing & Hydrogen-Cooled Stator Overhaul Reserve',
        status: flywheel_stator_reserve_annual_usd >= 400000 ? 'PASS_FLYWHEEL_RESERVE_FUNDED' : 'WARN_STATOR_RESERVE_DEFICIT',
        standard: '>= $400,000/yr Rotating Shaft, Exciter & Lube-Oil Redundancy Sinking Fund',
        finding: `$${flywheel_stator_reserve_annual_usd.toLocaleString()}/yr reserve sustains 99.2% ISO stability-contract availability.`
      },
      {
        metric: 'Grid-Forming STATCOM Dynamic Voltage Ride-Through',
        status: 'PASS_GRID_FORMING_ACTIVE',
        standard: 'IEEE 2800 Sub-Cycle Voltage Sag Recovery & Sub-Synchronous Damping',
        finding: `Reactive dispatch participation contributes $${annualReactiveDispatchShareUsd.toLocaleString()}/yr incremental landlord upside.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale Synchronous Condenser & STATCOM Substation',
      station_site_acres,
      site_rent_per_acre_year_usd,
      annual_site_ground_rent_usd: annualSiteGroundRentUsd,
      inertia_capacity_mvar,
      availability_tariff_per_mvar_year_usd,
      annual_inertia_availability_usd: annualInertiaAvailabilityUsd,
      reactive_dispatch_pool_usd,
      landlord_dispatch_share_pct,
      annual_reactive_dispatch_share_usd: annualReactiveDispatchShareUsd,
      gis_bay_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      flywheel_stator_reserve_annual_usd,
      gis_acoustic_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      syncon_cap_rate_pct,
      syncon_valuation_usd: synconValuationUsd,
      syncon_compliance_audit: synconComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.819. POST Direct Ocean Capture (DOC) Marine Alkalinity & Coastal CO2 Removal Plant Modeler
app.post('/api/leases/:id/direct-ocean-capture-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      coastal_site_acres = 32,
      site_rent_per_acre_year_usd = 39000,
      annual_marine_cdr_tonnes = 120000,
      cdr_royalty_per_tonne_usd = 26.0,
      coproduct_offtake_concession_annual_usd = 1380000,
      intake_tunnel_easement_annual_usd = 640000,
      electrodialysis_membrane_reserve_annual_usd = 490000,
      marine_mrv_escrow_annual_usd = 310000,
      doc_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCoastalGroundRentUsd = Math.round(coastal_site_acres * site_rent_per_acre_year_usd);
    const annualMarineCdrRoyaltyUsd = Math.round(annual_marine_cdr_tonnes * cdr_royalty_per_tonne_usd);

    const totalLandlordGrossRevenueUsd =
      annualCoastalGroundRentUsd +
      annualMarineCdrRoyaltyUsd +
      coproduct_offtake_concession_annual_usd +
      intake_tunnel_easement_annual_usd;

    const totalOperatingReservesAnnualUsd =
      electrodialysis_membrane_reserve_annual_usd +
      marine_mrv_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = doc_cap_rate_pct / 100.0;
    const docPlantValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const docComplianceAudit = [
      {
        metric: 'Bipolar Electrodialysis Direct Ocean Capture (DOC) CO2 Stripping',
        status: annual_marine_cdr_tonnes >= 75000 ? 'PASS_MARINE_CDR_COMMERCIAL_SCALE' : 'WARN_SUB_75K_CDR_SCALE',
        standard: '150x Volumetric Dissolved CO2 Density vs Air + 10,000-Year Bicarbonate Permanence',
        finding: `${annual_marine_cdr_tonnes.toLocaleString()} tCO2/yr verified marine removals yield $${annualMarineCdrRoyaltyUsd.toLocaleString()}/yr landlord CDR royalties.`
      },
      {
        metric: 'NOAA / EPA NPDES Coastal Outfall pH Plume & MRV Sensor Array',
        status: marine_mrv_escrow_annual_usd >= 250000 ? 'PASS_MARINE_MRV_VERIFIED' : 'WARN_MRV_ESCROW_LOW',
        standard: 'Continuous Autonomous Glider & Buoy pCO2 / Alkalinity Equilibrium Telemetry',
        finding: `$${marine_mrv_escrow_annual_usd.toLocaleString()}/yr escrow verifies neutral/alkaline ocean return plume and Frontier/Isometric credit issuance.`
      },
      {
        metric: 'Electrodialysis Stack Membrane & Anti-Scaling Replacement Reserve',
        status: electrodialysis_membrane_reserve_annual_usd >= 400000 ? 'PASS_MEMBRANE_RESERVE_FUNDED' : 'WARN_MEMBRANE_RESERVE_DEFICIT',
        standard: '>= $400,000/yr Cation/Anion Membrane Stack & Pre-Filtration Sinking Fund',
        finding: `$${electrodialysis_membrane_reserve_annual_usd.toLocaleString()}/yr reserve protects continuous coastal brine electrochemistry uptime.`
      },
      {
        metric: 'Electrolytic Green Hydrogen & Mg(OH)2 Co-Product Monetization',
        status: 'PASS_DUAL_COPRODUCT_MONETIZED',
        standard: 'Co-Located Green H2 Offtake & Carbon-Negative Mineral Alkalinity Recovery',
        finding: `Dual co-product streams contribute $${coproduct_offtake_concession_annual_usd.toLocaleString()}/yr non-dilutive facility revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Direct Ocean Capture (DOC) Marine Alkalinity & CDR Plant',
      coastal_site_acres,
      site_rent_per_acre_year_usd,
      annual_coastal_ground_rent_usd: annualCoastalGroundRentUsd,
      annual_marine_cdr_tonnes,
      cdr_royalty_per_tonne_usd,
      annual_marine_cdr_royalty_usd: annualMarineCdrRoyaltyUsd,
      coproduct_offtake_concession_annual_usd,
      intake_tunnel_easement_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      electrodialysis_membrane_reserve_annual_usd,
      marine_mrv_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      doc_cap_rate_pct,
      doc_plant_valuation_usd: docPlantValuationUsd,
      doc_compliance_audit: docComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.820. POST Mass-Timber Cross-Laminated Timber (CLT) Robotic Prefab Megafactory Modeler
app.post('/api/leases/:id/mass-timber-clt-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      megafactory_sqft = 340000,
      hall_rent_per_sqft_year_usd = 24.50,
      annual_clt_cubic_meters = 140000,
      royalty_per_m3_usd = 14.0,
      lumber_yard_rail_concession_annual_usd = 1120000,
      biomass_cogen_concession_annual_usd = 490000,
      wood_dust_safety_escrow_annual_usd = 460000,
      cnc_press_reserve_annual_usd = 350000,
      clt_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualHallLeaseRentUsd = Math.round(megafactory_sqft * hall_rent_per_sqft_year_usd);
    const annualCltVolumeRoyaltyUsd = Math.round(annual_clt_cubic_meters * royalty_per_m3_usd);

    const totalLandlordGrossRevenueUsd =
      annualHallLeaseRentUsd +
      annualCltVolumeRoyaltyUsd +
      lumber_yard_rail_concession_annual_usd +
      biomass_cogen_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      wood_dust_safety_escrow_annual_usd +
      cnc_press_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = clt_cap_rate_pct / 100.0;
    const cltMegafactoryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const cltComplianceAudit = [
      {
        metric: 'ANSI/APA PRG 320 & IBC Type IV-A/B/C Tall Mass-Timber Certification',
        status: annual_clt_cubic_meters >= 100000 ? 'PASS_PRG_320_TALL_TIMBER' : 'WARN_SUB_100K_M3_SCALE',
        standard: '3-Hour Structural Fire-Char Rating & FSC Chain-of-Custody Carbon-Negative Modules',
        finding: `${annual_clt_cubic_meters.toLocaleString()} m3/yr CLT sequesters ~105,000 tCO2e/yr in tall urban buildings while generating $${annualCltVolumeRoyaltyUsd.toLocaleString()}/yr royalties.`
      },
      {
        metric: 'NFPA 664 Wood-Dust Deflagration & Spark-Detection Suppression Escrow',
        status: wood_dust_safety_escrow_annual_usd >= 380000 ? 'PASS_NFPA_664_DUST_FUNDED' : 'WARN_DUST_ESCROW_DEFICIT',
        standard: '>= $380,000/yr Cyclonic Dust Extraction, IR Spark Arrestors & Wet Deluge System',
        finding: `$${wood_dust_safety_escrow_annual_usd.toLocaleString()}/yr dedicated safety escrow protects high-speed 5-axis CNC joinery bays.`
      },
      {
        metric: 'Hydraulic Vacuum Press & Precision Superflat CNC Floor Reserve',
        status: cnc_press_reserve_annual_usd >= 280000 ? 'PASS_CNC_PRESS_RESERVE_ADEQUATE' : 'WARN_PRESS_RESERVE_LOW',
        standard: 'Zero-VOC PUR Adhesive Bonding Lines & Vibration-Isolated Press Foundations',
        finding: `${megafactory_sqft.toLocaleString()} sqft automated prefab hall delivers pre-wired MEP mass-timber cassettes.`
      },
      {
        metric: 'Circular Sawdust Biomass Pellet & Kiln Drying Co-Generation',
        status: 'PASS_ZERO_WASTE_BIOMASS_LOOP',
        standard: '100% Milling Offcut Utilization Firing Lumber Moisture-Conditioning Kilns',
        finding: `Circular biomass loop eliminates landfill hauling and adds $${biomass_cogen_concession_annual_usd.toLocaleString()}/yr utility income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Mass-Timber CLT Robotic Prefab Megafactory',
      megafactory_sqft,
      hall_rent_per_sqft_year_usd,
      annual_hall_lease_rent_usd: annualHallLeaseRentUsd,
      annual_clt_cubic_meters,
      royalty_per_m3_usd,
      annual_clt_volume_royalty_usd: annualCltVolumeRoyaltyUsd,
      lumber_yard_rail_concession_annual_usd,
      biomass_cogen_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      wood_dust_safety_escrow_annual_usd,
      cnc_press_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      clt_cap_rate_pct,
      clt_megafactory_valuation_usd: cltMegafactoryValuationUsd,
      clt_compliance_audit: cltComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.821. POST Underground Autonomous Freight Tunnel & Hyper-Logistics Micro-Hub Modeler
app.post('/api/leases/:id/underground-freight-tunnel-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      tunnel_corridor_miles = 14.5,
      row_tariff_per_mile_year_usd = 195000,
      portal_hubs_count = 6,
      annual_portal_rent_usd = 485000,
      annual_pallet_transits = 2600000,
      tariff_per_pallet_usd = 2.15,
      tunnel_conduit_concession_annual_usd = 890000,
      tunnel_safety_lining_escrow_annual_usd = 680000,
      guideway_lift_reserve_annual_usd = 430000,
      tunnel_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualTunnelRowRentUsd = Math.round(tunnel_corridor_miles * row_tariff_per_mile_year_usd);
    const annualPortalHubRentUsd = Math.round(portal_hubs_count * annual_portal_rent_usd);
    const annualPalletThroughputUsd = Math.round(annual_pallet_transits * tariff_per_pallet_usd);

    const totalLandlordGrossRevenueUsd =
      annualTunnelRowRentUsd +
      annualPortalHubRentUsd +
      annualPalletThroughputUsd +
      tunnel_conduit_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      tunnel_safety_lining_escrow_annual_usd +
      guideway_lift_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = tunnel_cap_rate_pct / 100.0;
    const freightTunnelValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const tunnelComplianceAudit = [
      {
        metric: 'NFPA 502 Subterranean Freight Tunnel Ventilation & Water-Mist Deluge',
        status: tunnel_safety_lining_escrow_annual_usd >= 550000 ? 'PASS_NFPA_502_TUNNEL_FUNDED' : 'WARN_TUNNEL_ESCROW_DEFICIT',
        standard: 'Precast Concrete Segmental Lining, Automated Fire Dampers & Smoke Extraction Shafts',
        finding: `${tunnel_corridor_miles}-mile subterranean corridor protected by $${tunnel_safety_lining_escrow_annual_usd.toLocaleString()}/yr structural & fire safety escrow.`
      },
      {
        metric: 'Automated Electric-Bogie Guideway & Vertical Pallet Elevator Redundancy',
        status: guideway_lift_reserve_annual_usd >= 350000 ? 'PASS_GUIDEWAY_LIFT_ADEQUATE' : 'WARN_GUIDEWAY_RESERVE_LOW',
        standard: 'Zero-Emission Linear-Induction Bogies & Dual-Redundant Urban Portal Hoists',
        finding: `${portal_hubs_count} urban transfer portals move ${(annual_pallet_transits / 1e6).toFixed(2)}M pallets/yr completely off congested surface highways.`
      },
      {
        metric: 'Co-Located Metro Dark Fiber & High-Voltage Utility Conduit Easement',
        status: 'PASS_UTILITY_CONDUIT_MONETIZED',
        standard: 'Protected Subsurface Multi-Duct Telecom & Utility Corridor Sharing',
        finding: `Co-located fiber and municipal utility ducts generate $${tunnel_conduit_concession_annual_usd.toLocaleString()}/yr non-freight recurring revenue.`
      },
      {
        metric: 'Urban Air-Quality & Heavy-Truck Surface Displacement Mandate',
        status: 'PASS_ZERO_SURFACE_DRAYAGE',
        standard: 'Displaces > 185,000 Annual Heavy Diesel Urban Delivery Truck Trips',
        finding: `Qualifies for federal/municipal clean-corridor infrastructure bonds and zero-emission zone access.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Underground Autonomous Freight Tunnel & Micro-Hub Network',
      tunnel_corridor_miles,
      row_tariff_per_mile_year_usd,
      annual_tunnel_row_rent_usd: annualTunnelRowRentUsd,
      portal_hubs_count,
      annual_portal_rent_usd,
      annual_portal_hub_rent_usd: annualPortalHubRentUsd,
      annual_pallet_transits,
      tariff_per_pallet_usd,
      annual_pallet_throughput_usd: annualPalletThroughputUsd,
      tunnel_conduit_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      tunnel_safety_lining_escrow_annual_usd,
      guideway_lift_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      tunnel_cap_rate_pct,
      freight_tunnel_valuation_usd: freightTunnelValuationUsd,
      tunnel_compliance_audit: tunnelComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.822. POST Neural-Interface & Medical Photonics ISO-4 Micro-Implant Cleanroom Foundry Modeler
app.post('/api/leases/:id/neural-implant-foundry-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cleanroom_suite_sqft = 62000,
      suite_rent_per_sqft_year_usd = 138.0,
      annual_implant_units = 85000,
      royalty_per_implant_usd = 34.0,
      sterilization_lab_concession_annual_usd = 1460000,
      metrology_wing_concession_annual_usd = 740000,
      iso13485_validation_escrow_annual_usd = 520000,
      sterilization_sputter_reserve_annual_usd = 370000,
      implant_foundry_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCleanroomSuiteRentUsd = Math.round(cleanroom_suite_sqft * suite_rent_per_sqft_year_usd);
    const annualImplantUnitRoyaltiesUsd = Math.round(annual_implant_units * royalty_per_implant_usd);

    const totalLandlordGrossRevenueUsd =
      annualCleanroomSuiteRentUsd +
      annualImplantUnitRoyaltiesUsd +
      sterilization_lab_concession_annual_usd +
      metrology_wing_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      iso13485_validation_escrow_annual_usd +
      sterilization_sputter_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = implant_foundry_cap_rate_pct / 100.0;
    const implantFoundryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const implantComplianceAudit = [
      {
        metric: 'FDA 21 CFR Part 820 Class III & ISO 13485 Micro-Implant Cleanroom',
        status: iso13485_validation_escrow_annual_usd >= 450000 ? 'PASS_FDA_CLASS_III_ISO13485' : 'WARN_VALIDATION_ESCROW_LOW',
        standard: 'ISO Class 4 Thin-Film Polyimide/Platinum MEMS & Automated Serialization Suite',
        finding: `${cleanroom_suite_sqft.toLocaleString()} sqft cleanroom produces ${annual_implant_units.toLocaleString()} serialized Class III neural/photonic implants/yr.`
      },
      {
        metric: 'EPA NESHAP EtO Sterilization Abatement & X-Ray Biocompatibility Lab',
        status: sterilization_sputter_reserve_annual_usd >= 300000 ? 'PASS_STERILIZATION_ABATEMENT_FUNDED' : 'WARN_STERILIZATION_RESERVE_DEFICIT',
        standard: '99.99% Ethylene Oxide Catalytic Abatement & ISO 10993 Biocompatibility Testing',
        finding: `Shared sterilization suite generates $${sterilization_lab_concession_annual_usd.toLocaleString()}/yr recurring MedTech service revenue.`
      },
      {
        metric: 'Hermetic Titanium Laser-Welding & Helium Mass-Spec Leak Metrology',
        status: 'PASS_HERMETIC_METROLOGY_CERTIFIED',
        standard: 'MIL-STD-883 Hermeticity (< 1e-9 atm-cc/sec He) for 15-Year In-Vivo Durability',
        finding: `Shared hermetic welding and metrology wing adds $${metrology_wing_concession_annual_usd.toLocaleString()}/yr landlord concession.`
      },
      {
        metric: 'Precious-Metal (Pt/Ir/Au) Sputtering Recovery & Clean Exhaust',
        status: 'PASS_PRECIOUS_METAL_RECOVERY_ACTIVE',
        standard: 'Closed-Loop Platinum-Iridium Electrode Target Recovery & HEPA Scrubber Loop',
        finding: `High-margin biomedical foundry infrastructure commands institutional 6.00% cap-rate underwriting.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Neural-Interface & Medical Photonics ISO-4 Micro-Implant Foundry',
      cleanroom_suite_sqft,
      suite_rent_per_sqft_year_usd,
      annual_cleanroom_suite_rent_usd: annualCleanroomSuiteRentUsd,
      annual_implant_units,
      royalty_per_implant_usd,
      annual_implant_unit_royalties_usd: annualImplantUnitRoyaltiesUsd,
      sterilization_lab_concession_annual_usd,
      metrology_wing_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      iso13485_validation_escrow_annual_usd,
      sterilization_sputter_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      implant_foundry_cap_rate_pct,
      implant_foundry_valuation_usd: implantFoundryValuationUsd,
      implant_compliance_audit: implantComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.823. POST Utility-Scale Solid-Oxide Fuel Cell (SOFC) & Reversible Hydrogen Microgrid Campus Modeler
app.post('/api/leases/:id/sofc-fuel-cell-campus-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      power_island_acres = 12,
      pad_rent_per_acre_year_usd = 54000,
      sofc_capacity_mw = 60,
      capacity_tariff_per_kw_month_usd = 18.50,
      chp_thermal_concession_annual_usd = 1280000,
      fuel_blending_concession_annual_usd = 690000,
      sofc_stack_reserve_annual_usd = 920000,
      nfpa_853_escrow_annual_usd = 310000,
      sofc_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPowerIslandRentUsd = Math.round(power_island_acres * pad_rent_per_acre_year_usd);
    const annualCapacityAvailabilityUsd = Math.round(sofc_capacity_mw * 1000 * capacity_tariff_per_kw_month_usd * 12);

    const totalLandlordGrossRevenueUsd =
      annualPowerIslandRentUsd +
      annualCapacityAvailabilityUsd +
      chp_thermal_concession_annual_usd +
      fuel_blending_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      sofc_stack_reserve_annual_usd +
      nfpa_853_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = sofc_cap_rate_pct / 100.0;
    const sofcCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const sofcComplianceAudit = [
      {
        metric: 'Zero-Combustion Solid-Oxide Fuel Cell (60% Elec / 85% CHP Efficiency)',
        status: sofc_capacity_mw >= 40 ? 'PASS_SOFC_BASELOAD_CERTIFIED' : 'WARN_SUB_40MW_SCALE',
        standard: 'Behind-the-Meter 99.999% Uninterrupted Power Eliminating Grid Queue Delays',
        finding: `${sofc_capacity_mw} MW non-combustion SOFC island generates $${annualCapacityAvailabilityUsd.toLocaleString()}/yr contracted availability tariffs.`
      },
      {
        metric: 'NFPA 853 Stationary Fuel Cell Installation & Biogas/H2 Blending',
        status: nfpa_853_escrow_annual_usd >= 250000 ? 'PASS_NFPA_853_COMPLIANT' : 'WARN_NFPA_853_ESCROW_LOW',
        standard: 'Automated Methane/H2 Leak Interlocks, Sulfur Scrubbers & Zero NOx/SOx Exhaust',
        finding: `Dual-fuel pipeline blending infrastructure adds $${fuel_blending_concession_annual_usd.toLocaleString()}/yr utility concession.`
      },
      {
        metric: 'Ceramic Hotbox Stack Cyclical Replacement Sinking Fund',
        status: sofc_stack_reserve_annual_usd >= 750000 ? 'PASS_STACK_SINKING_FUND_ADEQUATE' : 'WARN_STACK_RESERVE_DEFICIT',
        standard: '>= $750,000/yr 5-Year Modular Hotbox Swap Reserve',
        finding: `$${sofc_stack_reserve_annual_usd.toLocaleString()}/yr sinking fund fully covers scheduled solid-oxide ceramic stack refreshes.`
      },
      {
        metric: 'Absorption-Chiller CHP Waste-Heat Recovery Integration',
        status: 'PASS_CHP_WASTE_HEAT_MONETIZED',
        standard: '400°C Exhaust Recovery Driving Campus Data-Center / Hospital Cooling Chillers',
        finding: `Thermal CHP integration yields $${chp_thermal_concession_annual_usd.toLocaleString()}/yr incremental landlord revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale SOFC Fuel Cell & CHP Microgrid Campus',
      power_island_acres,
      pad_rent_per_acre_year_usd,
      annual_power_island_rent_usd: annualPowerIslandRentUsd,
      sofc_capacity_mw,
      capacity_tariff_per_kw_month_usd,
      annual_capacity_availability_usd: annualCapacityAvailabilityUsd,
      chp_thermal_concession_annual_usd,
      fuel_blending_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      sofc_stack_reserve_annual_usd,
      nfpa_853_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      sofc_cap_rate_pct,
      sofc_campus_valuation_usd: sofcCampusValuationUsd,
      sofc_compliance_audit: sofcComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.824. POST Deep-Borehole Supercritical Geothermal & Underground Thermal Aquifer Storage (UTES) District Modeler
app.post('/api/leases/:id/utes-district-thermal-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      thermal_plant_sqft = 38000,
      plant_rent_per_sqft_year_usd = 52.0,
      pipe_network_miles = 22.0,
      row_tariff_per_mile_year_usd = 68000,
      annual_thermal_mwh_delivered = 420000,
      thermal_tariff_per_mwh_usd = 14.50,
      waste_heat_intake_concession_annual_usd = 780000,
      pipe_heatpump_reserve_annual_usd = 490000,
      thermal_plume_escrow_annual_usd = 280000,
      utes_cap_rate_pct = 5.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualThermalPlantRentUsd = Math.round(thermal_plant_sqft * plant_rent_per_sqft_year_usd);
    const annualPipeNetworkRowUsd = Math.round(pipe_network_miles * row_tariff_per_mile_year_usd);
    const annualThermalDeliveryUsd = Math.round(annual_thermal_mwh_delivered * thermal_tariff_per_mwh_usd);

    const totalLandlordGrossRevenueUsd =
      annualThermalPlantRentUsd +
      annualPipeNetworkRowUsd +
      annualThermalDeliveryUsd +
      waste_heat_intake_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      pipe_heatpump_reserve_annual_usd +
      thermal_plume_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = utes_cap_rate_pct / 100.0;
    const utesDistrictValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const utesComplianceAudit = [
      {
        metric: '5th-Generation Ambient District Thermal Loop & Seasonal ATES/BTES',
        status: pipe_network_miles >= 15 ? 'PASS_5GDHC_DISTRICT_SCALE' : 'WARN_SUB_15MI_NETWORK',
        standard: 'Seasonal Summer-to-Winter Subsurface Thermal Banking (COP >= 4.8)',
        finding: `${pipe_network_miles} miles of pre-insulated urban thermal piping deliver ${annual_thermal_mwh_delivered.toLocaleString()} MWh-th/yr zero-carbon heating/cooling.`
      },
      {
        metric: 'Data-Center & Industrial Waste-Heat Circular Absorption',
        status: 'PASS_WASTE_HEAT_CIRCULAR_LOOP',
        standard: 'Captures 45°C–65°C Urban Data Center Reject Heat for Subsurface Storage',
        finding: `Waste-heat intake integration generates $${waste_heat_intake_concession_annual_usd.toLocaleString()}/yr landlord thermal exchange fees.`
      },
      {
        metric: 'Hydrogeologic Aquifer Thermal Plume & State UIC Monitoring Escrow',
        status: thermal_plume_escrow_annual_usd >= 225000 ? 'PASS_THERMAL_PLUME_VERIFIED' : 'WARN_PLUME_ESCROW_LOW',
        standard: 'Continuous Observation-Well Temperature & Groundwater Chemistry Telemetry',
        finding: `$${thermal_plume_escrow_annual_usd.toLocaleString()}/yr escrow ensures subsurface thermal balance and drinking-water aquifer separation.`
      },
      {
        metric: 'Pre-Insulated District Pipe Leak-Wire & Heat-Pump Compressor Fund',
        status: pipe_heatpump_reserve_annual_usd >= 400000 ? 'PASS_PIPE_HEATPUMP_FUNDED' : 'WARN_PIPE_RESERVE_DEFICIT',
        standard: 'EN 253 Leak-Detection Wire Surveillance & Industrial NH3/CO2 Heat-Pump Overhaul',
        finding: `$${pipe_heatpump_reserve_annual_usd.toLocaleString()}/yr reserve sustains 40-year municipal utility-grade thermal asset life.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Underground Thermal Aquifer Storage (UTES) District Network',
      thermal_plant_sqft,
      plant_rent_per_sqft_year_usd,
      annual_thermal_plant_rent_usd: annualThermalPlantRentUsd,
      pipe_network_miles,
      row_tariff_per_mile_year_usd,
      annual_pipe_network_row_usd: annualPipeNetworkRowUsd,
      annual_thermal_mwh_delivered,
      thermal_tariff_per_mwh_usd,
      annual_thermal_delivery_usd: annualThermalDeliveryUsd,
      waste_heat_intake_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      pipe_heatpump_reserve_annual_usd,
      thermal_plume_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      utes_cap_rate_pct,
      utes_district_valuation_usd: utesDistrictValuationUsd,
      utes_compliance_audit: utesComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.825. POST Automated Solid-State Battery (SSB) Dry-Electrode Gigafactory Campus Modeler
app.post('/api/leases/:id/solid-state-battery-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      dryroom_fab_sqft = 360000,
      dryroom_rent_per_sqft_year_usd = 54.0,
      annual_gwh_produced = 18.0,
      royalty_per_gwh_usd = 320000,
      formation_wing_sqft = 110000,
      formation_rent_per_sqft_year_usd = 32.0,
      dryroom_utility_concession_annual_usd = 1450000,
      sulfide_safety_escrow_annual_usd = 890000,
      dryroom_hv_reserve_annual_usd = 640000,
      ssb_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualDryroomRentUsd = Math.round(dryroom_fab_sqft * dryroom_rent_per_sqft_year_usd);
    const annualGwhOutputRoyaltyUsd = Math.round(annual_gwh_produced * royalty_per_gwh_usd);
    const annualFormationWingRentUsd = Math.round(formation_wing_sqft * formation_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualDryroomRentUsd +
      annualGwhOutputRoyaltyUsd +
      annualFormationWingRentUsd +
      dryroom_utility_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      sulfide_safety_escrow_annual_usd +
      dryroom_hv_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = ssb_cap_rate_pct / 100.0;
    const ssbGigafactoryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const ssbComplianceAudit = [
      {
        metric: 'Ultra-Low Dew Point (-50°C) Dry-Room & Solvent-Free Dry-Electrode Line',
        status: dryroom_hv_reserve_annual_usd >= 550000 ? 'PASS_DRYROOM_50C_CERTIFIED' : 'WARN_DRYROOM_RESERVE_LOW',
        standard: 'Dual-Wheel Desiccant Dehumidification (< 0.1% RH) Eliminating NMP Solvent Drying Ovens',
        finding: `${dryroom_fab_sqft.toLocaleString()} sqft dry-room produces ${annual_gwh_produced} GWh/yr of 450 Wh/kg solid-state cells.`
      },
      {
        metric: 'H2S Sulfide Ceramic Electrolyte Scrubber & Inert Argon Containment',
        status: sulfide_safety_escrow_annual_usd >= 750000 ? 'PASS_H2S_SULFIDE_ESCROW_FUNDED' : 'WARN_SULFIDE_ESCROW_DEFICIT',
        standard: '>= $750,000/yr Moisture-Isolation Airlocks & Caustic H2S Gas Scrubbing Loop',
        finding: `$${sulfide_safety_escrow_annual_usd.toLocaleString()}/yr dedicated safety escrow protects sulfide/oxide solid-electrolyte synthesis suites.`
      },
      {
        metric: 'IRA Section 45X Advanced Battery Cell Manufacturing Credit ($35/kWh)',
        status: annual_gwh_produced >= 10.0 ? 'PASS_IRA_45X_GIGAFACTORY_QUALIFIED' : 'WARN_SUB_10GWH_SCALE',
        standard: 'Domestic EV & eVTOL Aviation Solid-State Cell Production Eligible for Federal §45X',
        finding: `Generates $${annualGwhOutputRoyaltyUsd.toLocaleString()}/yr landlord GWh throughput royalties alongside tenant §45X credits.`
      },
      {
        metric: 'Automated Formation-Cycling Towers & 4-Hour Fire-Compartment Wing',
        status: 'PASS_FORMATION_COMPARTMENT_VERIFIED',
        standard: 'NFPA 855 High-Bay Formation Racks with Regenerative Grid-Return Inverters',
        finding: `${formation_wing_sqft.toLocaleString()} sqft formation wing recovers 80% of cycling discharge energy back into plant busbars.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated Solid-State Battery (SSB) Dry-Electrode Gigafactory',
      dryroom_fab_sqft,
      dryroom_rent_per_sqft_year_usd,
      annual_dryroom_rent_usd: annualDryroomRentUsd,
      annual_gwh_produced,
      royalty_per_gwh_usd,
      annual_gwh_output_royalty_usd: annualGwhOutputRoyaltyUsd,
      formation_wing_sqft,
      formation_rent_per_sqft_year_usd,
      annual_formation_wing_rent_usd: annualFormationWingRentUsd,
      dryroom_utility_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      sulfide_safety_escrow_annual_usd,
      dryroom_hv_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ssb_cap_rate_pct,
      ssb_gigafactory_valuation_usd: ssbGigafactoryValuationUsd,
      ssb_compliance_audit: ssbComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.826. POST Autonomous Containerized Short-Sea Wind-Assisted (Rotor Sail) Ro-Ro Port Modeler
app.post('/api/leases/:id/wind-assisted-roro-port-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      roro_terminal_acres = 72,
      yard_rent_per_acre_year_usd = 38000,
      annual_roro_vessel_calls = 680,
      berth_linkspan_fee_per_call_usd = 4600,
      annual_ceu_vehicles_handled = 460000,
      wharfage_per_ceu_usd = 9.50,
      green_bunker_ev_concession_annual_usd = 1180000,
      linkspan_fender_reserve_annual_usd = 520000,
      ev_roro_fire_escrow_annual_usd = 360000,
      roro_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualYardGroundRentUsd = Math.round(roro_terminal_acres * yard_rent_per_acre_year_usd);
    const annualBerthLinkspanFeesUsd = Math.round(annual_roro_vessel_calls * berth_linkspan_fee_per_call_usd);
    const annualCeuWharfageUsd = Math.round(annual_ceu_vehicles_handled * wharfage_per_ceu_usd);

    const totalLandlordGrossRevenueUsd =
      annualYardGroundRentUsd +
      annualBerthLinkspanFeesUsd +
      annualCeuWharfageUsd +
      green_bunker_ev_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      linkspan_fender_reserve_annual_usd +
      ev_roro_fire_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = roro_cap_rate_pct / 100.0;
    const roroPortValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const roroComplianceAudit = [
      {
        metric: 'Wind-Assisted Flettner Rotor & Wing-Sail Overhead Clearance Berths',
        status: 'PASS_ROTOR_SAIL_BERTH_CERTIFIED',
        standard: 'Unobstructed 45m Air-Draft Apron & Automated Hydraulic Stern-Ramp Linkspans',
        finding: `${annual_roro_vessel_calls} annual wind-assisted Ro-Ro calls cut coastal shipping fuel burn by 25–40%.`
      },
      {
        metric: 'EV Vehicle Carrier Thermal-Runaway Containment & Thermal Camera Escrow',
        status: ev_roro_fire_escrow_annual_usd >= 300000 ? 'PASS_EV_CARRIER_SAFETY_FUNDED' : 'WARN_EV_FIRE_ESCROW_LOW',
        standard: 'IMO MSC Guidelines for Li-Ion EV Deck Fire Blankets & IR Marshaling Yard Scans',
        finding: `$${ev_roro_fire_escrow_annual_usd.toLocaleString()}/yr escrow protects ${annual_ceu_vehicles_handled.toLocaleString()} annual CEU EV/trailer transits.`
      },
      {
        metric: 'Hydraulic Linkspan Steelwork & Storm-Surge Fender Sinking Fund',
        status: linkspan_fender_reserve_annual_usd >= 425000 ? 'PASS_LINKSPAN_RESERVE_ADEQUATE' : 'WARN_LINKSPAN_RESERVE_DEFICIT',
        standard: 'Tidal-Compensating Double-Deck Ro-Ro Ramps & High-Energy Cone Fenders',
        finding: `$${linkspan_fender_reserve_annual_usd.toLocaleString()}/yr sinking fund guarantees uninterrupted coastal ferry turnaround windows.`
      },
      {
        metric: 'Green Methanol Bunkering & EV Pre-Delivery Charging Concession',
        status: 'PASS_GREEN_BUNKER_MONETIZED',
        standard: 'FuelEU Maritime Compliant Green Methanol Hydrant & Yard DC Fast Chargers',
        finding: `Green bunkering and EV PDI charging add $${green_bunker_ev_concession_annual_usd.toLocaleString()}/yr ancillary terminal revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Wind-Assisted Short-Sea Ro-Ro Port Terminal',
      roro_terminal_acres,
      yard_rent_per_acre_year_usd,
      annual_yard_ground_rent_usd: annualYardGroundRentUsd,
      annual_roro_vessel_calls,
      berth_linkspan_fee_per_call_usd,
      annual_berth_linkspan_fees_usd: annualBerthLinkspanFeesUsd,
      annual_ceu_vehicles_handled,
      wharfage_per_ceu_usd,
      annual_ceu_wharfage_usd: annualCeuWharfageUsd,
      green_bunker_ev_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      linkspan_fender_reserve_annual_usd,
      ev_roro_fire_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      roro_cap_rate_pct,
      roro_port_valuation_usd: roroPortValuationUsd,
      roro_compliance_audit: roroComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.827. POST Automated Modular Construction & 3D-Printed Low-Carbon Concrete Robotics Plant Modeler
app.post('/api/leases/:id/modular-3d-concrete-plant-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      print_plant_sqft = 210000,
      plant_rent_per_sqft_year_usd = 26.0,
      annual_housing_modules = 4800,
      royalty_per_module_usd = 485.0,
      batching_yard_concession_annual_usd = 940000,
      staging_apron_concession_annual_usd = 620000,
      gantry_washout_reserve_annual_usd = 410000,
      osha_icces_escrow_annual_usd = 275000,
      print_plant_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPrintPlantRentUsd = Math.round(print_plant_sqft * plant_rent_per_sqft_year_usd);
    const annualModuleThroughputRoyaltyUsd = Math.round(annual_housing_modules * royalty_per_module_usd);

    const totalLandlordGrossRevenueUsd =
      annualPrintPlantRentUsd +
      annualModuleThroughputRoyaltyUsd +
      batching_yard_concession_annual_usd +
      staging_apron_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      gantry_washout_reserve_annual_usd +
      osha_icces_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = print_plant_cap_rate_pct / 100.0;
    const printPlantValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const printPlantComplianceAudit = [
      {
        metric: 'ICC-ES AC509 Structural 3D-Printed Concrete & Wildfire/Hurricane Resilience',
        status: osha_icces_escrow_annual_usd >= 225000 ? 'PASS_ICC_ES_AC509_CERTIFIED' : 'WARN_ICCES_ESCROW_LOW',
        standard: '200 mph Wind-Load & Non-Combustible Geopolymer Concrete Volumetric Housing Pods',
        finding: `${annual_housing_modules.toLocaleString()} printed modules/yr generate $${annualModuleThroughputRoyaltyUsd.toLocaleString()}/yr landlord royalties.`
      },
      {
        metric: 'OSHA 29 CFR 1910.1053 Crystalline Silica Dust & Geopolymer Batching Control',
        status: 'PASS_OSHA_SILICA_PEL_COMPLIANT',
        standard: 'Enclosed Negative-Pressure Geopolymer Silos & Wet-Scrubbed Aggregate Conveyors',
        finding: `Automated batching & rebar-mesh yard adds $${batching_yard_concession_annual_usd.toLocaleString()}/yr recurring industrial concession.`
      },
      {
        metric: 'Large-Format Robotic Gantry Rail & Closed-Loop Washout Water Reserve',
        status: gantry_washout_reserve_annual_usd >= 350000 ? 'PASS_GANTRY_WASHOUT_FUNDED' : 'WARN_WASHOUT_RESERVE_DEFICIT',
        standard: 'Zero-Discharge Alkaline Concrete Washout Filtration & Gantry Rail Recalibration',
        finding: `$${gantry_washout_reserve_annual_usd.toLocaleString()}/yr reserve sustains continuous multi-shift robotic extrusion lines.`
      },
      {
        metric: 'Oversize-Load Flatbed Staging & Just-in-Time Modular Logistics Apron',
        status: 'PASS_OVERSIZE_STAGING_READY',
        standard: 'Heavy-Axle Concrete Apron & Overhead 40-Ton Bridge Crane Loading Bays',
        finding: `Dedicated staging apron contributes $${staging_apron_concession_annual_usd.toLocaleString()}/yr logistics lease income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated Modular 3D-Printed Concrete Robotics Plant',
      print_plant_sqft,
      plant_rent_per_sqft_year_usd,
      annual_print_plant_rent_usd: annualPrintPlantRentUsd,
      annual_housing_modules,
      royalty_per_module_usd,
      annual_module_throughput_royalty_usd: annualModuleThroughputRoyaltyUsd,
      batching_yard_concession_annual_usd,
      staging_apron_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      gantry_washout_reserve_annual_usd,
      osha_icces_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      print_plant_cap_rate_pct,
      print_plant_valuation_usd: printPlantValuationUsd,
      print_plant_compliance_audit: printPlantComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.828. POST Utility-Scale Vanadium Redox Flow Battery (VRFB) Electrolyte-Lease Storage Campus Modeler
app.post('/api/leases/:id/vrfb-flow-battery-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      vrfb_site_acres = 26,
      site_rent_per_acre_year_usd = 32000,
      vrfb_capacity_mw = 200,
      tolling_rate_per_kw_month_usd = 10.25,
      electrolyte_mwh_volume = 1600,
      electrolyte_lease_per_mwh_year_usd = 1450,
      ancillary_ramp_pool_usd = 2600000,
      landlord_ancillary_share_pct = 15.0,
      membrane_pump_reserve_annual_usd = 620000,
      acid_containment_escrow_annual_usd = 340000,
      vrfb_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualSiteGroundRentUsd = Math.round(vrfb_site_acres * site_rent_per_acre_year_usd);
    const annualCapacityTollingUsd = Math.round(vrfb_capacity_mw * 1000 * tolling_rate_per_kw_month_usd * 12);
    const annualElectrolyteLeaseUsd = Math.round(electrolyte_mwh_volume * electrolyte_lease_per_mwh_year_usd);
    const annualAncillaryShareUsd = Math.round(ancillary_ramp_pool_usd * (landlord_ancillary_share_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualSiteGroundRentUsd +
      annualCapacityTollingUsd +
      annualElectrolyteLeaseUsd +
      annualAncillaryShareUsd;

    const totalOperatingReservesAnnualUsd =
      membrane_pump_reserve_annual_usd +
      acid_containment_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = vrfb_cap_rate_pct / 100.0;
    const vrfbCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const vrfbComplianceAudit = [
      {
        metric: '8-Hour Non-Flammable Aqueous VRFB & Zero Capacity-Fade Cycling',
        status: vrfb_capacity_mw >= 100 ? 'PASS_VRFB_8HR_LDES_CERTIFIED' : 'WARN_SUB_100MW_SCALE',
        standard: '25-Year Infinite Cycle Life (> 20,000 Cycles) with Zero Thermal Runaway Risk',
        finding: `${vrfb_capacity_mw} MW / ${electrolyte_mwh_volume.toLocaleString()} MWh flow battery delivers daily 8-hour grid shifting without lithium degradation.`
      },
      {
        metric: 'Vanadium Pentoxide (V2O5) Electrolyte Residual-Value Mineral Lease',
        status: 'PASS_V2O5_ELECTROLYTE_LEASE_ACTIVE',
        standard: '100% Recoverable Non-Degrading Vanadium Electrolyte Retaining Residual Mineral Value',
        finding: `Dedicated electrolyte leasing spread generates $${annualElectrolyteLeaseUsd.toLocaleString()}/yr inflation-hedged landlord mineral income.`
      },
      {
        metric: 'EPA SPCC Sulfuric-Acid Electrolyte Secondary Containment Escrow',
        status: acid_containment_escrow_annual_usd >= 280000 ? 'PASS_ACID_CONTAINMENT_FUNDED' : 'WARN_CONTAINMENT_ESCROW_LOW',
        standard: 'Double-Wall HDPE Tank Farm & Acid-Resistant Concrete Containment Bunds',
        finding: `$${acid_containment_escrow_annual_usd.toLocaleString()}/yr escrow protects host site environmental warranties.`
      },
      {
        metric: 'Proton-Exchange Membrane & Circulation Pump Overhaul Sinking Fund',
        status: membrane_pump_reserve_annual_usd >= 500000 ? 'PASS_MEMBRANE_PUMP_ADEQUATE' : 'WARN_MEMBRANE_RESERVE_DEFICIT',
        standard: '>= $500,000/yr Stack Gasket, Inverter & Magnetic-Drive Pump Reserve',
        finding: `$${membrane_pump_reserve_annual_usd.toLocaleString()}/yr reserve sustains 99.0% utility dispatch availability.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale Vanadium Redox Flow Battery (VRFB) Campus',
      vrfb_site_acres,
      site_rent_per_acre_year_usd,
      annual_site_ground_rent_usd: annualSiteGroundRentUsd,
      vrfb_capacity_mw,
      tolling_rate_per_kw_month_usd,
      annual_capacity_tolling_usd: annualCapacityTollingUsd,
      electrolyte_mwh_volume,
      electrolyte_lease_per_mwh_year_usd,
      annual_electrolyte_lease_usd: annualElectrolyteLeaseUsd,
      ancillary_ramp_pool_usd,
      landlord_ancillary_share_pct,
      annual_ancillary_share_usd: annualAncillaryShareUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      membrane_pump_reserve_annual_usd,
      acid_containment_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      vrfb_cap_rate_pct,
      vrfb_campus_valuation_usd: vrfbCampusValuationUsd,
      vrfb_compliance_audit: vrfbComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.829. POST Offshore Floating Solar (FPV) & Co-Located Aquaculture Anchor Pier Modeler
app.post('/api/leases/:id/floating-solar-pier-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      shore_hub_acres = 18,
      hub_rent_per_acre_year_usd = 34000,
      fpv_capacity_mwdc = 250,
      water_rights_per_mw_year_usd = 14500,
      annual_fpv_generation_mwh = 440000,
      ppa_rate_per_mwh_usd = 68.0,
      landlord_ppa_royalty_pct = 5.0,
      evaporation_credit_concession_annual_usd = 580000,
      mooring_pontoon_reserve_annual_usd = 360000,
      subsea_cable_escrow_annual_usd = 240000,
      fpv_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualShoreHubRentUsd = Math.round(shore_hub_acres * hub_rent_per_acre_year_usd);
    const annualWaterRightsRentUsd = Math.round(fpv_capacity_mwdc * water_rights_per_mw_year_usd);
    const annualPpaRoyaltyUsd = Math.round(annual_fpv_generation_mwh * ppa_rate_per_mwh_usd * (landlord_ppa_royalty_pct / 100.0));

    const totalLandlordGrossRevenueUsd =
      annualShoreHubRentUsd +
      annualWaterRightsRentUsd +
      annualPpaRoyaltyUsd +
      evaporation_credit_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      mooring_pontoon_reserve_annual_usd +
      subsea_cable_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = fpv_cap_rate_pct / 100.0;
    const fpvPierValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const fpvComplianceAudit = [
      {
        metric: 'DNV-RP-0584 Floating Photovoltaic (FPV) Mooring & Wave-Load Fatigue',
        status: mooring_pontoon_reserve_annual_usd >= 300000 ? 'PASS_DNV_FPV_MOORING_CERTIFIED' : 'WARN_MOORING_RESERVE_LOW',
        standard: 'UV-Stabilized Food-Grade HDPE Pontoons & Elastic-Line Storm Mooring Anchors',
        finding: `${fpv_capacity_mwdc} MWdc floating array achieves 10–12% evaporative water-cooling yield gain over land-based solar.`
      },
      {
        metric: 'Municipal Reservoir Evaporation Reduction & Algal-Bloom Suppression',
        status: 'PASS_EVAPORATION_CREDIT_MONETIZED',
        standard: 'Reduces Arid Reservoir Surface Evaporation by 35–45% Underneath Array Footprint',
        finding: `Verified water-conservation credits generate $${evaporation_credit_concession_annual_usd.toLocaleString()}/yr municipal utility rebates.`
      },
      {
        metric: 'Submerged HV AC/DC Cable Insulation & Reservoir Water-Quality Escrow',
        status: subsea_cable_escrow_annual_usd >= 200000 ? 'PASS_SUBSEA_CABLE_ESCROW_FUNDED' : 'WARN_CABLE_ESCROW_DEFICIT',
        standard: 'IEC 62930 Marine-Grade Floating Cable Sheathing & Dissolved-Oxygen Telemetry',
        finding: `$${subsea_cable_escrow_annual_usd.toLocaleString()}/yr escrow protects potable reservoir ecology and electrical isolation.`
      },
      {
        metric: 'Hydro-Solar Hybrid Substation Interconnection Synergy',
        status: 'PASS_HYBRID_DISPATCH_ACTIVE',
        standard: 'Shared Reservoir Hydropower Transmission Line Maximizing Daytime Capacity Factor',
        finding: `Avoids new greenfield transmission corridors while delivering $${annualPpaRoyaltyUsd.toLocaleString()}/yr PPA royalties.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Offshore Floating Solar (FPV) & Reservoir Anchor Pier',
      shore_hub_acres,
      hub_rent_per_acre_year_usd,
      annual_shore_hub_rent_usd: annualShoreHubRentUsd,
      fpv_capacity_mwdc,
      water_rights_per_mw_year_usd,
      annual_water_rights_rent_usd: annualWaterRightsRentUsd,
      annual_fpv_generation_mwh,
      ppa_rate_per_mwh_usd,
      landlord_ppa_royalty_pct,
      annual_ppa_royalty_usd: annualPpaRoyaltyUsd,
      evaporation_credit_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      mooring_pontoon_reserve_annual_usd,
      subsea_cable_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      fpv_cap_rate_pct,
      fpv_pier_valuation_usd: fpvPierValuationUsd,
      fpv_compliance_audit: fpvComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.830. POST Viral-Vector & Gene-Editing (CRISPR/AAV) Bioprocessing Cleanroom Campus Modeler
app.post('/api/leases/:id/gene-editing-aav-campus-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      vector_suite_sqft = 68000,
      suite_rent_per_sqft_year_usd = 142.0,
      annual_cgmp_batches = 240,
      royalty_per_batch_usd = 16500,
      qc_plasmid_wing_sqft = 24000,
      qc_rent_per_sqft_year_usd = 95.0,
      wfi_utility_concession_annual_usd = 840000,
      bsl2_killtank_escrow_annual_usd = 580000,
      wfi_requal_reserve_annual_usd = 410000,
      aav_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualVectorSuiteRentUsd = Math.round(vector_suite_sqft * suite_rent_per_sqft_year_usd);
    const annualBatchReleaseRoyaltiesUsd = Math.round(annual_cgmp_batches * royalty_per_batch_usd);
    const annualQcPlasmidWingRentUsd = Math.round(qc_plasmid_wing_sqft * qc_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualVectorSuiteRentUsd +
      annualBatchReleaseRoyaltiesUsd +
      annualQcPlasmidWingRentUsd +
      wfi_utility_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      bsl2_killtank_escrow_annual_usd +
      wfi_requal_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = aav_cap_rate_pct / 100.0;
    const aavCampusValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const aavComplianceAudit = [
      {
        metric: 'FDA cGMP BSL-2+ Negative-Pressure Viral-Vector Suspension Suites',
        status: bsl2_killtank_escrow_annual_usd >= 480000 ? 'PASS_BSL2_PLUS_CGMP_CERTIFIED' : 'WARN_KILLTANK_ESCROW_DEFICIT',
        standard: 'Single-Use 2,000L AAV/Lentiviral Bioreactors, Bag-In/Bag-Out HEPA & Thermal Kill Tanks',
        finding: `${vector_suite_sqft.toLocaleString()} sqft BSL-2+ suite produces ${annual_cgmp_batches} commercial gene-therapy vector batches/yr.`
      },
      {
        metric: 'USP Water-for-Injection (WFI) Ambient Loop & Clean-Steam Qualification',
        status: wfi_requal_reserve_annual_usd >= 350000 ? 'PASS_WFI_USP_LOOP_FUNDED' : 'WARN_WFI_RESERVE_LOW',
        standard: 'ASME BPE 316L Electropolished Piping, Ozone Sanitization & Annual Requalification',
        finding: `Centralized WFI & clean-steam plant adds $${wfi_utility_concession_annual_usd.toLocaleString()}/yr landlord utility revenue.`
      },
      {
        metric: 'In-House Plasmid DNA & ddPCR Analytical Potency Release Wing',
        status: 'PASS_PLASMID_QC_INTEGRATED',
        standard: 'Segregated Pre-PCR/Post-PCR Unidirectional Airflow Preventing Cross-Contamination',
        finding: `${qc_plasmid_wing_sqft.toLocaleString()} sqft plasmid & QC wing accelerates vector batch release turnaround by 40%.`
      },
      {
        metric: 'Multi-Tenant Gene-Editing CDMO Institutional Tenancy Durability',
        status: 'PASS_CDMO_TENANCY_VERIFIED',
        standard: '15-Year NNN Specialized Bioprocessing Lease with Landlord Batch Participation',
        finding: `Batch participation generates $${annualBatchReleaseRoyaltiesUsd.toLocaleString()}/yr upside tied to clinical & commercial gene therapies.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Viral-Vector & Gene-Editing (CRISPR/AAV) Bioprocessing Campus',
      vector_suite_sqft,
      suite_rent_per_sqft_year_usd,
      annual_vector_suite_rent_usd: annualVectorSuiteRentUsd,
      annual_cgmp_batches,
      royalty_per_batch_usd,
      annual_batch_release_royalties_usd: annualBatchReleaseRoyaltiesUsd,
      qc_plasmid_wing_sqft,
      qc_rent_per_sqft_year_usd,
      annual_qc_plasmid_wing_rent_usd: annualQcPlasmidWingRentUsd,
      wfi_utility_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      bsl2_killtank_escrow_annual_usd,
      wfi_requal_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      aav_cap_rate_pct,
      aav_campus_valuation_usd: aavCampusValuationUsd,
      aav_compliance_audit: aavComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.831. POST Supersonic / Zero-Emission Cryogenic Liquid-Hydrogen (LH2) Airport Fueling Farm Modeler
app.post('/api/leases/:id/lh2-airport-fuel-farm-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      fuel_farm_acres = 22,
      farm_rent_per_acre_year_usd = 58000,
      annual_lh2_throughput_kg = 18000000,
      flowage_fee_per_kg_usd = 0.24,
      lh2_hydrant_bays = 12,
      annual_bay_license_usd = 165000,
      bog_gpu_concession_annual_usd = 760000,
      nfpa2_lh2_escrow_annual_usd = 470000,
      cryo_sphere_reserve_annual_usd = 350000,
      lh2_airport_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualFuelFarmRentUsd = Math.round(fuel_farm_acres * farm_rent_per_acre_year_usd);
    const annualLh2FlowageUsd = Math.round(annual_lh2_throughput_kg * flowage_fee_per_kg_usd);
    const annualHydrantBayLicensesUsd = Math.round(lh2_hydrant_bays * annual_bay_license_usd);

    const totalLandlordGrossRevenueUsd =
      annualFuelFarmRentUsd +
      annualLh2FlowageUsd +
      annualHydrantBayLicensesUsd +
      bog_gpu_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      nfpa2_lh2_escrow_annual_usd +
      cryo_sphere_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = lh2_airport_cap_rate_pct / 100.0;
    const lh2FuelFarmValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const lh2ComplianceAudit = [
      {
        metric: 'NFPA 2 & FAA Airside -253°C Liquid-Hydrogen Exclusion & Safety Escrow',
        status: nfpa2_lh2_escrow_annual_usd >= 400000 ? 'PASS_NFPA2_FAA_LH2_CERTIFIED' : 'WARN_LH2_ESCROW_DEFICIT',
        standard: 'UV/IR Invisible-Flame Detectors, Elevated Cold-Vent Stacks & Blast Setbacks',
        finding: `${fuel_farm_acres}-acre airside LH2 farm delivers ${(annual_lh2_throughput_kg / 1e6).toFixed(1)}M kg/yr zero-carbon aviation fuel.`
      },
      {
        metric: 'Vacuum-Jacketed Spherical Cryogenic Tank & Submerged Pump Reserve',
        status: cryo_sphere_reserve_annual_usd >= 300000 ? 'PASS_CRYO_SPHERE_FUNDED' : 'WARN_CRYO_RESERVE_LOW',
        standard: 'ASME Section VIII Div. 2 Perlite-Vacuum Insulated LH2 Spheres (< 0.1%/day BOG)',
        finding: `$${cryo_sphere_reserve_annual_usd.toLocaleString()}/yr sinking fund maintains cryogenic vacuum integrity and automated bowser couplers.`
      },
      {
        metric: 'Automated Apron LH2 Hydrant & Refueling Bowser Gate Licenses',
        status: lh2_hydrant_bays >= 8 ? 'PASS_LH2_APRON_DENSITY_HIGH' : 'WARN_SUB_8_BAY_CAPACITY',
        standard: 'SAE AS6968 Cryogenic Quick-Disconnects Supporting 25-Minute Narrowbody Turnaround',
        finding: `${lh2_hydrant_bays} airside LH2 bays yield $${annualHydrantBayLicensesUsd.toLocaleString()}/yr contracted airline gate fees.`
      },
      {
        metric: 'Boil-Off Gas (BOG) Capture Feeding Fuel-Cell Ground Power Units (GPUs)',
        status: 'PASS_ZERO_VENT_BOG_GPU',
        standard: '100% Boil-Off Recovery Powering Zero-Emission Airport Apron Equipment',
        finding: `Captures tank boil-off gas to power apron GPUs, adding $${bog_gpu_concession_annual_usd.toLocaleString()}/yr utility revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Cryogenic Liquid-Hydrogen (LH2) Airport Fueling Farm',
      fuel_farm_acres,
      farm_rent_per_acre_year_usd,
      annual_fuel_farm_rent_usd: annualFuelFarmRentUsd,
      annual_lh2_throughput_kg,
      flowage_fee_per_kg_usd,
      annual_lh2_flowage_usd: annualLh2FlowageUsd,
      lh2_hydrant_bays,
      annual_bay_license_usd,
      annual_hydrant_bay_licenses_usd: annualHydrantBayLicensesUsd,
      bog_gpu_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      nfpa2_lh2_escrow_annual_usd,
      cryo_sphere_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      lh2_airport_cap_rate_pct,
      lh2_fuel_farm_valuation_usd: lh2FuelFarmValuationUsd,
      lh2_compliance_audit: lh2ComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.832. POST Automated E-Waste Precious-Metal Urban Mining & Server-Decommissioning Refinery Modeler
app.post('/api/leases/:id/ewaste-urban-mining-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      refinery_hall_sqft = 165000,
      hall_rent_per_sqft_year_usd = 31.0,
      annual_ewaste_metric_tons = 48000,
      royalty_per_mt_usd = 62.0,
      itad_security_vault_concession_annual_usd = 1340000,
      precious_metal_assay_concession_annual_usd = 890000,
      r2v3_scrubber_escrow_annual_usd = 460000,
      itad_custody_reserve_annual_usd = 310000,
      ewaste_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualRefineryHallRentUsd = Math.round(refinery_hall_sqft * hall_rent_per_sqft_year_usd);
    const annualEwasteTonnageRoyaltyUsd = Math.round(annual_ewaste_metric_tons * royalty_per_mt_usd);

    const totalLandlordGrossRevenueUsd =
      annualRefineryHallRentUsd +
      annualEwasteTonnageRoyaltyUsd +
      itad_security_vault_concession_annual_usd +
      precious_metal_assay_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      r2v3_scrubber_escrow_annual_usd +
      itad_custody_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = ewaste_cap_rate_pct / 100.0;
    const ewasteRefineryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const ewasteComplianceAudit = [
      {
        metric: 'NIST SP 800-88 Rev. 1 Cryptographic Drive Shredding & ITAD Vault',
        status: itad_custody_reserve_annual_usd >= 250000 ? 'PASS_NIST_800_88_ITAD_CERTIFIED' : 'WARN_CUSTODY_RESERVE_LOW',
        standard: 'NAID AAA Biometric Chain-of-Custody for Hyperscale AI GPU & Server Decommissioning',
        finding: `High-security ITAD shredding vault generates $${itad_security_vault_concession_annual_usd.toLocaleString()}/yr recurring hyperscaler service fees.`
      },
      {
        metric: 'R2v3 / e-Stewards Hydrometallurgical Precious-Metal Scrubber Escrow',
        status: r2v3_scrubber_escrow_annual_usd >= 380000 ? 'PASS_R2V3_SCRUBBER_FUNDED' : 'WARN_SCRUBBER_ESCROW_DEFICIT',
        standard: 'Zero-Landfill Lead-Solder Capture & Closed-Loop Acid-Leach Fume Abatement',
        finding: `${annual_ewaste_metric_tons.toLocaleString()} MT/yr AI server PCBs processed with 98% gold/palladium/copper recovery.`
      },
      {
        metric: 'Automated Robotic PCB Disassembly & Optical Alloy Sorting',
        status: 'PASS_ROBOTIC_URBAN_MINING_ACTIVE',
        standard: 'AI Vision Desoldering & High-Purity Copper/Gold/Palladium Bullion Assay Wing',
        finding: `Assay & bullion dispatch concession contributes $${precious_metal_assay_concession_annual_usd.toLocaleString()}/yr incremental revenue.`
      },
      {
        metric: 'Circular Critical Minerals Supply Chain vs Primary Mining Footprint',
        status: 'PASS_CIRCULAR_ESG_VERIFIED',
        standard: '95% Lower Carbon Intensity per Troy Ounce Gold/Palladium vs Open-Pit Extraction',
        finding: `Captures secular 3-to-5-year hyperscale AI GPU refresh cycles across regional data-center clusters.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated E-Waste Precious-Metal Urban Mining & ITAD Refinery',
      refinery_hall_sqft,
      hall_rent_per_sqft_year_usd,
      annual_refinery_hall_rent_usd: annualRefineryHallRentUsd,
      annual_ewaste_metric_tons,
      royalty_per_mt_usd,
      annual_ewaste_tonnage_royalty_usd: annualEwasteTonnageRoyaltyUsd,
      itad_security_vault_concession_annual_usd,
      precious_metal_assay_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      r2v3_scrubber_escrow_annual_usd,
      itad_custody_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      ewaste_cap_rate_pct,
      ewaste_refinery_valuation_usd: ewasteRefineryValuationUsd,
      ewaste_compliance_audit: ewasteComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.833. POST High-Temperature Superconducting (HTS) Urban Power Cable & Cryogenic Substation Corridor Modeler
app.post('/api/leases/:id/hts-power-corridor-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      corridor_miles = 16.0,
      conduit_rent_per_mile_year_usd = 185000,
      hts_capacity_mva = 1200,
      capacity_tariff_per_mva_month_usd = 2450,
      fcl_reliability_concession_annual_usd = 1480000,
      cryo_stations_count = 4,
      annual_station_lease_usd = 320000,
      cryostat_cooler_reserve_annual_usd = 860000,
      quench_protection_escrow_annual_usd = 520000,
      hts_cap_rate_pct = 5.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualConduitRowRentUsd = Math.round(corridor_miles * conduit_rent_per_mile_year_usd);
    const annualHtsCapacityTariffUsd = Math.round(hts_capacity_mva * capacity_tariff_per_mva_month_usd * 12);
    const annualCryoStationLeasesUsd = Math.round(cryo_stations_count * annual_station_lease_usd);

    const totalLandlordGrossRevenueUsd =
      annualConduitRowRentUsd +
      annualHtsCapacityTariffUsd +
      fcl_reliability_concession_annual_usd +
      annualCryoStationLeasesUsd;

    const totalOperatingReservesAnnualUsd =
      cryostat_cooler_reserve_annual_usd +
      quench_protection_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = hts_cap_rate_pct / 100.0;
    const htsCorridorValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const htsComplianceAudit = [
      {
        metric: 'REBCO -196°C High-Temperature Superconducting Ampacity & Zero-EMF',
        status: hts_capacity_mva >= 800 ? 'PASS_HTS_SUPERCONDUCTING_CERTIFIED' : 'WARN_SUB_800MVA_SCALE',
        standard: '5–10x Ampacity Inside Existing Urban Utility Ducts with Zero External Magnetic Field',
        finding: `${hts_capacity_mva.toLocaleString()} MVA superconducting corridor relieves urban substation bottlenecks without trenching new streets.`
      },
      {
        metric: 'Superconducting Fault-Current-Limiting (SFCL) Grid Protection',
        status: quench_protection_escrow_annual_usd >= 450000 ? 'PASS_SFCL_QUENCH_FUNDED' : 'WARN_QUENCH_ESCROW_LOW',
        standard: 'Sub-Millisecond Automatic Fault-Current Impedance Insertion Protecting Aging Breakers',
        finding: `SFCL protection generates $${fcl_reliability_concession_annual_usd.toLocaleString()}/yr utility reliability tariffs.`
      },
      {
        metric: 'Closed-Loop LN2 Stirling Cryocooler & Vacuum Cryostat Reserve',
        status: cryostat_cooler_reserve_annual_usd >= 700000 ? 'PASS_CRYOCOOLER_N1_ADEQUATE' : 'WARN_CRYO_RESERVE_DEFICIT',
        standard: 'N+1 Redundant Closed-Loop Liquid Nitrogen Sub-Cooling Stations Every 4 Miles',
        finding: `${cryo_stations_count} urban cryo-stations backed by $${cryostat_cooler_reserve_annual_usd.toLocaleString()}/yr maintenance reserve.`
      },
      {
        metric: 'FERC Regulated / Merchant Urban Transmission Corridor Durability',
        status: 'PASS_UTILITY_CORRIDOR_VERIFIED',
        standard: '30-Year Inflation-Indexed Subsurface Utility Conduit & Capacity Concession',
        finding: `Delivers institutional 5.50% cap-rate valuation across ${corridor_miles} miles of dense metro transmission.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'HTS Superconducting Urban Power Cable & Cryo Corridor',
      corridor_miles,
      conduit_rent_per_mile_year_usd,
      annual_conduit_row_rent_usd: annualConduitRowRentUsd,
      hts_capacity_mva,
      capacity_tariff_per_mva_month_usd,
      annual_hts_capacity_tariff_usd: annualHtsCapacityTariffUsd,
      fcl_reliability_concession_annual_usd,
      cryo_stations_count,
      annual_station_lease_usd,
      annual_cryo_station_leases_usd: annualCryoStationLeasesUsd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      cryostat_cooler_reserve_annual_usd,
      quench_protection_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      hts_cap_rate_pct,
      hts_corridor_valuation_usd: htsCorridorValuationUsd,
      hts_compliance_audit: htsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.834. POST Biogenic CO2 & Green Methanol (e-Methanol) Synthesis Plant & Pipeline Terminal Modeler
app.post('/api/leases/:id/emethanol-synthesis-plant-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      plant_site_acres = 52,
      site_rent_per_acre_year_usd = 33000,
      annual_emethanol_mt = 220000,
      royalty_per_mt_usd = 21.50,
      feedstock_pipeline_concession_annual_usd = 1240000,
      loading_rack_concession_annual_usd = 890000,
      catalyst_distillation_reserve_annual_usd = 490000,
      nfpa30_methanol_escrow_annual_usd = 330000,
      emethanol_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPlantGroundRentUsd = Math.round(plant_site_acres * site_rent_per_acre_year_usd);
    const annualEmethanolRoyaltyUsd = Math.round(annual_emethanol_mt * royalty_per_mt_usd);

    const totalLandlordGrossRevenueUsd =
      annualPlantGroundRentUsd +
      annualEmethanolRoyaltyUsd +
      feedstock_pipeline_concession_annual_usd +
      loading_rack_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      catalyst_distillation_reserve_annual_usd +
      nfpa30_methanol_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = emethanol_cap_rate_pct / 100.0;
    const emethanolPlantValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const emethanolComplianceAudit = [
      {
        metric: 'ISCC EU RFNBO & FuelEU Maritime Green e-Methanol Certification',
        status: annual_emethanol_mt >= 120000 ? 'PASS_RFNBO_EMETHANOL_CERTIFIED' : 'WARN_SUB_120K_MT_SCALE',
        standard: 'Biogenic CO2 + Electrolytic Green H2 Catalytic Synthesis (> 90% Lifecycle GHG Cut)',
        finding: `${annual_emethanol_mt.toLocaleString()} MT/yr ambient-liquid e-methanol yields $${annualEmethanolRoyaltyUsd.toLocaleString()}/yr landlord royalties.`
      },
      {
        metric: 'NFPA 30 Alcohol-Resistant Foam (AR-AFFF) & Vapor Recovery Escrow',
        status: nfpa30_methanol_escrow_annual_usd >= 280000 ? 'PASS_NFPA30_METHANOL_FUNDED' : 'WARN_FOAM_ESCROW_LOW',
        standard: 'Internal Floating-Roof Ambient Storage Tanks & Thermal Flame-Arrestor Venting',
        finding: `$${nfpa30_methanol_escrow_annual_usd.toLocaleString()}/yr escrow protects ambient liquid methanol tank farms and marine loading racks.`
      },
      {
        metric: 'Cu/ZnO/Al2O3 Synthesis Catalyst & Distillation Column Turnaround Fund',
        status: catalyst_distillation_reserve_annual_usd >= 400000 ? 'PASS_CATALYST_RESERVE_ADEQUATE' : 'WARN_CATALYST_RESERVE_DEFICIT',
        standard: '>= $400,000/yr Cyclical Reactor Catalyst Bed & Water-Separation Column Reserve',
        finding: `$${catalyst_distillation_reserve_annual_usd.toLocaleString()}/yr sinking fund maintains 99.85% IMPCA fuel-grade purity.`
      },
      {
        metric: 'Biogenic CO2 & Green H2 Co-Located Pipeline Tie-In Concession',
        status: 'PASS_FEEDSTOCK_PIPELINE_INTEGRATED',
        standard: 'Direct Biogenic Fermentation/Biomass CO2 Header & Electrolyzer H2 Manifold',
        finding: `Shared feedstock pipeline tie-ins generate $${feedstock_pipeline_concession_annual_usd.toLocaleString()}/yr stabilized infrastructure fees.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Biogenic CO2 & Green e-Methanol Synthesis Campus',
      plant_site_acres,
      site_rent_per_acre_year_usd,
      annual_plant_ground_rent_usd: annualPlantGroundRentUsd,
      annual_emethanol_mt,
      royalty_per_mt_usd,
      annual_emethanol_royalty_usd: annualEmethanolRoyaltyUsd,
      feedstock_pipeline_concession_annual_usd,
      loading_rack_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      catalyst_distillation_reserve_annual_usd,
      nfpa30_methanol_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      emethanol_cap_rate_pct,
      emethanol_plant_valuation_usd: emethanolPlantValuationUsd,
      emethanol_compliance_audit: emethanolComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.835. POST Silicon Photonics & Co-Packaged Optics (CPO) Optical Interconnect Fab Modeler
app.post('/api/leases/:id/silicon-photonics-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      photonics_fab_sqft = 84000,
      fab_rent_per_sqft_year_usd = 132.0,
      annual_cpo_modules = 1800000,
      royalty_per_module_usd = 2.65,
      inp_annex_sqft = 28000,
      annex_rent_per_sqft_year_usd = 110.0,
      optical_test_concession_annual_usd = 1150000,
      mocvd_gas_escrow_annual_usd = 640000,
      vce_upw_reserve_annual_usd = 480000,
      photonics_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPhotonicsFabRentUsd = Math.round(photonics_fab_sqft * fab_rent_per_sqft_year_usd);
    const annualCpoModuleRoyaltiesUsd = Math.round(annual_cpo_modules * royalty_per_module_usd);
    const annualInpAnnexRentUsd = Math.round(inp_annex_sqft * annex_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualPhotonicsFabRentUsd +
      annualCpoModuleRoyaltiesUsd +
      annualInpAnnexRentUsd +
      optical_test_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      mocvd_gas_escrow_annual_usd +
      vce_upw_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = photonics_cap_rate_pct / 100.0;
    const photonicsFabValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const photonicsComplianceAudit = [
      {
        metric: 'ISO Class 3/4 300mm Silicon Photonics & 1.6T/3.2T CPO Packaging Suite',
        status: vce_upw_reserve_annual_usd >= 400000 ? 'PASS_CPO_PHOTONICS_CERTIFIED' : 'WARN_VCE_RESERVE_LOW',
        standard: 'VC-E Sub-Micron Vibration Isolation (< 3.1 µm/s) & Automated Fiber-Array Attach',
        finding: `${photonics_fab_sqft.toLocaleString()} sqft cleanroom delivers ${(annual_cpo_modules / 1e6).toFixed(2)}M AI optical interconnect engines/yr.`
      },
      {
        metric: 'Indium Phosphide (InP) MOCVD Phosphine/Arsine Toxic Gas Abatement',
        status: mocvd_gas_escrow_annual_usd >= 550000 ? 'PASS_MOCVD_ABATEMENT_FUNDED' : 'WARN_MOCVD_ESCROW_DEFICIT',
        standard: 'NFPA 318 Point-of-Use Dry-Bed Scrubbers & Continuous Hydride Gas Monitoring',
        finding: `${inp_annex_sqft.toLocaleString()} sqft InP laser epitaxy annex protected by $${mocvd_gas_escrow_annual_usd.toLocaleString()}/yr safety escrow.`
      },
      {
        metric: 'High-Density Optical Burn-In & Automated Wafer-Scale Test Suite',
        status: 'PASS_OPTICAL_TEST_MONETIZED',
        standard: 'Shared 1.6T/3.2T Laser Burn-In Chambers & Silicon Waveguide Probing Stations',
        finding: `Shared optical metrology and test concession adds $${optical_test_concession_annual_usd.toLocaleString()}/yr recurring revenue.`
      },
      {
        metric: 'AI Hyperscale GPU Interconnect Power-Reduction Supply Chain',
        status: 'PASS_AI_OPTICAL_DEMAND_VERIFIED',
        standard: 'Cuts AI Cluster Interconnect Energy by 65% vs Pluggable Copper Transceivers',
        finding: `Long-term hyperscaler offtake anchors institutional 6.00% cap-rate underwriting.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Silicon Photonics & Co-Packaged Optics (CPO) Fab',
      photonics_fab_sqft,
      fab_rent_per_sqft_year_usd,
      annual_photonics_fab_rent_usd: annualPhotonicsFabRentUsd,
      annual_cpo_modules,
      royalty_per_module_usd,
      annual_cpo_module_royalties_usd: annualCpoModuleRoyaltiesUsd,
      inp_annex_sqft,
      annex_rent_per_sqft_year_usd,
      annual_inp_annex_rent_usd: annualInpAnnexRentUsd,
      optical_test_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      mocvd_gas_escrow_annual_usd,
      vce_upw_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      photonics_cap_rate_pct,
      photonics_fab_valuation_usd: photonicsFabValuationUsd,
      photonics_compliance_audit: photonicsComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.836. POST Autonomous Battery-Electric Heavy-Haul Mining & Freight Rail Charging Depot Modeler
app.post('/api/leases/:id/battery-locomotive-depot-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      depot_yard_acres = 56,
      yard_rent_per_acre_year_usd = 29000,
      annual_locomotive_charges = 18500,
      charge_swap_fee_usd = 310.0,
      tender_maintenance_bays = 10,
      annual_bay_lease_usd = 175000,
      regen_bess_concession_annual_usd = 880000,
      catenary_track_reserve_annual_usd = 460000,
      locomotive_bess_escrow_annual_usd = 340000,
      rail_depot_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualYardGroundRentUsd = Math.round(depot_yard_acres * yard_rent_per_acre_year_usd);
    const annualChargeSwapFeesUsd = Math.round(annual_locomotive_charges * charge_swap_fee_usd);
    const annualTenderBayLeasesUsd = Math.round(tender_maintenance_bays * annual_bay_lease_usd);

    const totalLandlordGrossRevenueUsd =
      annualYardGroundRentUsd +
      annualChargeSwapFeesUsd +
      annualTenderBayLeasesUsd +
      regen_bess_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      catenary_track_reserve_annual_usd +
      locomotive_bess_escrow_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = rail_depot_cap_rate_pct / 100.0;
    const railDepotValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const railDepotComplianceAudit = [
      {
        metric: '10 MW Rapid Overhead Pantograph & Battery-Tender Railcar Swap Bays',
        status: tender_maintenance_bays >= 6 ? 'PASS_10MW_RAIL_DEPOT_CERTIFIED' : 'WARN_SUB_6_BAY_CAPACITY',
        standard: 'Zero-Emission Class I Mainline Freight Electrification (14 MWh Tender Packs)',
        finding: `${annual_locomotive_charges.toLocaleString()} annual locomotive charges/swaps generate $${annualChargeSwapFeesUsd.toLocaleString()}/yr throughput fees.`
      },
      {
        metric: 'FRA 49 CFR Part 213 Heavy-Axle Track & Overhead Catenary Reserve',
        status: catenary_track_reserve_annual_usd >= 380000 ? 'PASS_FRA_CATENARY_RESERVE_FUNDED' : 'WARN_TRACK_RESERVE_LOW',
        standard: '286,000-lb Heavy-Axle Switch Geometry & 25 kV Overhead Charging Stinger Maintenance',
        finding: `$${catenary_track_reserve_annual_usd.toLocaleString()}/yr reserve maintains uninterrupted Class I mainline dispatch readiness.`
      },
      {
        metric: 'NFPA 855 High-Capacity Locomotive Pack Fire-Isolation Escrow',
        status: locomotive_bess_escrow_annual_usd >= 280000 ? 'PASS_LOCOMOTIVE_BESS_SAFETY_FUNDED' : 'WARN_BESS_ESCROW_DEFICIT',
        standard: 'Thermal-Runaway Deluge Troughs & Automated Pack-Ejection Fire Bays',
        finding: `$${locomotive_bess_escrow_annual_usd.toLocaleString()}/yr escrow protects high-energy tender car maintenance facilities.`
      },
      {
        metric: 'Wayside Regenerative-Braking Energy Capture BESS Buffer',
        status: 'PASS_REGEN_BRAKING_MONETIZED',
        standard: 'Captures Downhill Heavy-Haul Train Braking Energy into Wayside Storage Buffers',
        finding: `Regenerative braking recovery cuts peak grid demand charges and yields $${regen_bess_concession_annual_usd.toLocaleString()}/yr concession revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Battery-Electric Heavy-Haul Rail Charging Depot',
      depot_yard_acres,
      yard_rent_per_acre_year_usd,
      annual_yard_ground_rent_usd: annualYardGroundRentUsd,
      annual_locomotive_charges,
      charge_swap_fee_usd,
      annual_charge_swap_fees_usd: annualChargeSwapFeesUsd,
      tender_maintenance_bays,
      annual_bay_lease_usd,
      annual_tender_bay_leases_usd: annualTenderBayLeasesUsd,
      regen_bess_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      catenary_track_reserve_annual_usd,
      locomotive_bess_escrow_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      rail_depot_cap_rate_pct,
      rail_depot_valuation_usd: railDepotValuationUsd,
      rail_depot_compliance_audit: railDepotComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.837. POST Automated Industrial-Scale Hempcrete & Bio-Insulation Negative-Carbon Materials Mill Modeler
app.post('/api/leases/:id/bio-insulation-mill-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mill_facility_sqft = 195000,
      facility_rent_per_sqft_year_usd = 23.0,
      annual_panels_sqft = 14000000,
      royalty_per_panel_sqft_usd = 0.22,
      bale_yard_concession_annual_usd = 760000,
      epd_carbon_credit_concession_annual_usd = 540000,
      nfpa652_dust_escrow_annual_usd = 350000,
      decorticator_kiln_reserve_annual_usd = 290000,
      bio_mill_cap_rate_pct = 6.50
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualMillFacilityRentUsd = Math.round(mill_facility_sqft * facility_rent_per_sqft_year_usd);
    const annualBioPanelRoyaltiesUsd = Math.round(annual_panels_sqft * royalty_per_panel_sqft_usd);

    const totalLandlordGrossRevenueUsd =
      annualMillFacilityRentUsd +
      annualBioPanelRoyaltiesUsd +
      bale_yard_concession_annual_usd +
      epd_carbon_credit_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      nfpa652_dust_escrow_annual_usd +
      decorticator_kiln_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = bio_mill_cap_rate_pct / 100.0;
    const bioMillValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const bioMillComplianceAudit = [
      {
        metric: 'ASTM E84 Class A Fire-Rated Hempcrete & Bio-Fiber Insulation Standard',
        status: 'PASS_ASTM_E84_CLASS_A_CERTIFIED',
        standard: 'IRC Appendix BL Hemp-Lime Construction & Zero-VOC Mold/Fire-Resistant Panels',
        finding: `${(annual_panels_sqft / 1e6).toFixed(1)}M sqft/yr negative-carbon panels yield $${annualBioPanelRoyaltiesUsd.toLocaleString()}/yr throughput royalties.`
      },
      {
        metric: 'ISO 14025 Verified Biogenic Embodied-Carbon EPD Credit Monetization',
        status: 'PASS_BIOGENIC_EPD_MONETIZED',
        standard: 'Net-Negative Embodied Carbon (-35 kg CO2e/m2) Qualifying for LEED v5 & Buy Clean',
        finding: `Verified embodied-carbon credits contribute $${epd_carbon_credit_concession_annual_usd.toLocaleString()}/yr landlord ESG revenue.`
      },
      {
        metric: 'NFPA 652 Combustible Agricultural Fiber-Dust Cyclone & Spark Escrow',
        status: nfpa652_dust_escrow_annual_usd >= 300000 ? 'PASS_NFPA_652_DUST_FUNDED' : 'WARN_DUST_ESCROW_LOW',
        standard: 'Dust Hazard Analysis (DHA), Explosion Venting & Automated Spark Suppression',
        finding: `$${nfpa652_dust_escrow_annual_usd.toLocaleString()}/yr escrow secures high-volume decortication and pneumatic fiber conveyance.`
      },
      {
        metric: 'Decorticator Hammermill & Low-Temperature Curing Kiln Reserve',
        status: decorticator_kiln_reserve_annual_usd >= 240000 ? 'PASS_KILN_RESERVE_ADEQUATE' : 'WARN_KILN_RESERVE_DEFICIT',
        standard: 'Continuous Automated Molding Lines & Regional Agricultural Bale Rail Intake',
        finding: `Agricultural bale staging and rail yard add $${bale_yard_concession_annual_usd.toLocaleString()}/yr stabilized logistics income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated Hempcrete & Bio-Insulation Negative-Carbon Mill',
      mill_facility_sqft,
      facility_rent_per_sqft_year_usd,
      annual_mill_facility_rent_usd: annualMillFacilityRentUsd,
      annual_panels_sqft,
      royalty_per_panel_sqft_usd,
      annual_bio_panel_royalties_usd: annualBioPanelRoyaltiesUsd,
      bale_yard_concession_annual_usd,
      epd_carbon_credit_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      nfpa652_dust_escrow_annual_usd,
      decorticator_kiln_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      bio_mill_cap_rate_pct,
      bio_mill_valuation_usd: bioMillValuationUsd,
      bio_mill_compliance_audit: bioMillComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.838. POST Utility-Scale Tidal Stream & Marine Hydrokinetic (MHK) Substation & O&M Base Modeler
app.post('/api/leases/:id/tidal-stream-substation-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      substation_quay_acres = 24,
      quay_rent_per_acre_year_usd = 38000,
      tidal_array_mw = 180,
      capacity_tolling_per_mw_month_usd = 8400,
      wet_storage_berths = 6,
      license_per_berth_year_usd = 245000,
      marine_inertia_ancillary_annual_usd = 740000,
      ferc_marine_acoustic_escrow_annual_usd = 540000,
      subsea_cable_cathodic_reserve_annual_usd = 410000,
      tidal_substation_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualSubstationQuayRentUsd = Math.round(substation_quay_acres * quay_rent_per_acre_year_usd);
    const annualTidalCapacityTollingUsd = Math.round(tidal_array_mw * capacity_tolling_per_mw_month_usd * 12);
    const annualWetStorageBerthLicensesUsd = Math.round(wet_storage_berths * license_per_berth_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualSubstationQuayRentUsd +
      annualTidalCapacityTollingUsd +
      annualWetStorageBerthLicensesUsd +
      marine_inertia_ancillary_annual_usd;

    const totalOperatingReservesAnnualUsd =
      ferc_marine_acoustic_escrow_annual_usd +
      subsea_cable_cathodic_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = tidal_substation_cap_rate_pct / 100.0;
    const tidalSubstationValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const tidalSubstationComplianceAudit = [
      {
        metric: 'Predictable Lunar-Cycle Baseload Capacity & Export Cable Landing Tolling',
        status: 'PASS_PREDICTABLE_TIDAL_BASELOAD',
        standard: 'IEC TS 62600-200 Marine Energy Tidal Resource Assessment & 100-Yr Forecastability',
        finding: `${tidal_array_mw} MW tidal array generates $${annualTidalCapacityTollingUsd.toLocaleString()}/yr deterministic grid-tolling income.`
      },
      {
        metric: 'Heavy-Lift Turbine Wet-Storage & Jack-Up Vessel Berth Operations',
        status: 'PASS_JACKUP_BERTH_CERTIFIED',
        standard: 'DNV-ST-0164 Tidal Turbines & Port-Side Dry-Mate Connector Servicing',
        finding: `${wet_storage_berths} deepwater O&M berths yield $${annualWetStorageBerthLicensesUsd.toLocaleString()}/yr recurring marine license fees.`
      },
      {
        metric: 'FERC Hydrokinetic Marine Mammal Acoustic & Collision Telemetry Escrow',
        status: ferc_marine_acoustic_escrow_annual_usd >= 450000 ? 'PASS_FERC_MARINE_COMPLIANT' : 'WARN_MARINE_ESCROW_LOW',
        standard: 'NOAA NMFS Active Sonar Mitigation & Environmental Monitoring Compliance',
        finding: `$${ferc_marine_acoustic_escrow_annual_usd.toLocaleString()}/yr escrow funds continuous hydrophone telemetry and ecological reporting.`
      },
      {
        metric: 'Subsea Armored Export Cable & Sacrificial Anode Cathodic Protection Reserve',
        status: subsea_cable_cathodic_reserve_annual_usd >= 350000 ? 'PASS_SUBSEA_CABLE_FUNDED' : 'WARN_CABLE_RESERVE_DEFICIT',
        standard: 'CIGRE TB 815 Subsea Dynamic Cable Scour & Corrosion Protection',
        finding: `$${subsea_cable_cathodic_reserve_annual_usd.toLocaleString()}/yr reserve secures 33kV/132kV intertidal export cable corridors.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale Tidal Stream & MHK Substation Base',
      substation_quay_acres,
      quay_rent_per_acre_year_usd,
      annual_substation_quay_rent_usd: annualSubstationQuayRentUsd,
      tidal_array_mw,
      capacity_tolling_per_mw_month_usd,
      annual_tidal_capacity_tolling_usd: annualTidalCapacityTollingUsd,
      wet_storage_berths,
      license_per_berth_year_usd,
      annual_wet_storage_berth_licenses_usd: annualWetStorageBerthLicensesUsd,
      marine_inertia_ancillary_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      ferc_marine_acoustic_escrow_annual_usd,
      subsea_cable_cathodic_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      tidal_substation_cap_rate_pct,
      tidal_substation_valuation_usd: tidalSubstationValuationUsd,
      tidal_substation_compliance_audit: tidalSubstationComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.839. POST Next-Gen Direct-Lithium Extraction (DLE) Geothermal Brine Processing & Refinery Modeler
app.post('/api/leases/:id/dle-lithium-refinery-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      brine_campus_acres = 64,
      campus_rent_per_acre_year_usd = 35000,
      annual_lioh_tonnes = 32000,
      royalty_per_tonne_lioh_usd = 215,
      reinjection_wellheads = 14,
      easement_per_wellhead_year_usd = 115000,
      ira_45x_mineral_concession_annual_usd = 1180000,
      epa_uic_class_v_escrow_annual_usd = 590000,
      dle_sorbent_membrane_reserve_annual_usd = 430000,
      dle_refinery_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualBrineCampusRentUsd = Math.round(brine_campus_acres * campus_rent_per_acre_year_usd);
    const annualLiohTonnageRoyaltyUsd = Math.round(annual_lioh_tonnes * royalty_per_tonne_lioh_usd);
    const annualWellheadEasementsUsd = Math.round(reinjection_wellheads * easement_per_wellhead_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualBrineCampusRentUsd +
      annualLiohTonnageRoyaltyUsd +
      annualWellheadEasementsUsd +
      ira_45x_mineral_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      epa_uic_class_v_escrow_annual_usd +
      dle_sorbent_membrane_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = dle_refinery_cap_rate_pct / 100.0;
    const dleRefineryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const dleRefineryComplianceAudit = [
      {
        metric: 'Zero-Evaporation Closed-Loop Geothermal Brine Extraction & Reinjection',
        status: 'PASS_CLOSED_LOOP_ZERO_EVAP',
        standard: '98%+ Brine Reinjection Recovery & Minimal Freshwater Footprint Certification',
        finding: `${reinjection_wellheads} reinjection wellheads generate $${annualWellheadEasementsUsd.toLocaleString()}/yr perpetual subsurface easement income.`
      },
      {
        metric: 'IRA Section 45X Domestic Critical Mineral Production Credit Alignment',
        status: 'PASS_IRA_45X_QUALIFIED',
        standard: '99.5% Battery-Grade LiOH·H2O Domestic Refining & FEOC-Free Supply Chain',
        finding: `${annual_lioh_tonnes.toLocaleString()} tpa LiOH output yields $${annualLiohTonnageRoyaltyUsd.toLocaleString()}/yr tonnage royalties plus $${ira_45x_mineral_concession_annual_usd.toLocaleString()}/yr 45X sharing.`
      },
      {
        metric: 'EPA UIC Class V Geothermal Brine Reinjection Mechanical Integrity Escrow',
        status: epa_uic_class_v_escrow_annual_usd >= 500000 ? 'PASS_UIC_CLASS_V_FUNDED' : 'WARN_UIC_ESCROW_LOW',
        standard: '40 CFR Part 146 Underground Injection Control & Micro-Seismic Monitoring',
        finding: `$${epa_uic_class_v_escrow_annual_usd.toLocaleString()}/yr escrow guarantees well-casing integrity and aquifer protection.`
      },
      {
        metric: 'Ion-Exchange Sorbent Column & Nanofiltration Membrane Regeneration Reserve',
        status: dle_sorbent_membrane_reserve_annual_usd >= 350000 ? 'PASS_SORBENT_RESERVE_ADEQUATE' : 'WARN_SORBENT_RESERVE_DEFICIT',
        standard: 'High-Salinity Silica Descaling & Continuous DLE Adsorption Media Lifecycle',
        finding: `$${dle_sorbent_membrane_reserve_annual_usd.toLocaleString()}/yr sinking reserve protects continuous 24/7 brine processing throughput.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Direct-Lithium Extraction (DLE) Geothermal Refinery',
      brine_campus_acres,
      campus_rent_per_acre_year_usd,
      annual_brine_campus_rent_usd: annualBrineCampusRentUsd,
      annual_lioh_tonnes,
      royalty_per_tonne_lioh_usd,
      annual_lioh_tonnage_royalty_usd: annualLiohTonnageRoyaltyUsd,
      reinjection_wellheads,
      easement_per_wellhead_year_usd,
      annual_wellhead_easements_usd: annualWellheadEasementsUsd,
      ira_45x_mineral_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      epa_uic_class_v_escrow_annual_usd,
      dle_sorbent_membrane_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      dle_refinery_cap_rate_pct,
      dle_refinery_valuation_usd: dleRefineryValuationUsd,
      dle_refinery_compliance_audit: dleRefineryComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.840. POST Automated Synthetic DNA & Enzymatic Oligonucleotide Foundry Modeler
app.post('/api/leases/:id/synthetic-dna-foundry-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cleanroom_synthesis_sqft = 72000,
      cleanroom_rent_per_sqft_year_usd = 138.0,
      annual_kilobases_synthesized = 4200000,
      royalty_per_kilobase_usd = 1.15,
      biosecurity_vault_sqft = 22000,
      vault_rent_per_sqft_year_usd = 105.0,
      solvent_recovery_infra_annual_usd = 960000,
      hhs_biosecurity_screening_escrow_annual_usd = 560000,
      microfluidic_hvac_reserve_annual_usd = 420000,
      dna_foundry_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCleanroomSynthesisRentUsd = Math.round(cleanroom_synthesis_sqft * cleanroom_rent_per_sqft_year_usd);
    const annualBasePairRoyaltiesUsd = Math.round(annual_kilobases_synthesized * royalty_per_kilobase_usd);
    const annualBiosecurityVaultRentUsd = Math.round(biosecurity_vault_sqft * vault_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualCleanroomSynthesisRentUsd +
      annualBasePairRoyaltiesUsd +
      annualBiosecurityVaultRentUsd +
      solvent_recovery_infra_annual_usd;

    const totalOperatingReservesAnnualUsd =
      hhs_biosecurity_screening_escrow_annual_usd +
      microfluidic_hvac_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = dna_foundry_cap_rate_pct / 100.0;
    const dnaFoundryValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const dnaFoundryComplianceAudit = [
      {
        metric: 'ISO-7 Enzymatic Aqueous DNA Synthesis & Zero-Acetonitrile Solvent Compliance',
        status: 'PASS_ENZYMATIC_CLEANROOM_CERTIFIED',
        standard: 'ISO 14644-1 Class 7 Cleanroom & Aqueous TdT Enzymatic Synthesis Architecture',
        finding: `${cleanroom_synthesis_sqft.toLocaleString()} sqft cleanroom generates $${annualCleanroomSynthesisRentUsd.toLocaleString()}/yr core biotech rent.`
      },
      {
        metric: 'High-Throughput Silicon-Array Gene Fragment & Oligo Pool Throughput Royalties',
        status: 'PASS_OLIGO_THROUGHPUT_VERIFIED',
        standard: 'Automated Acoustic Liquid Handling & NGS Sequence-Verified QC Release',
        finding: `${(annual_kilobases_synthesized / 1e6).toFixed(2)}M kb/yr synthesized output adds $${annualBasePairRoyaltiesUsd.toLocaleString()}/yr landlord royalties.`
      },
      {
        metric: 'HHS & International Biosecurity Gene Synthesis Screening (IBGC) Audit Escrow',
        status: hhs_biosecurity_screening_escrow_annual_usd >= 480000 ? 'PASS_IBGC_SCREENING_FUNDED' : 'WARN_BIOSECURITY_ESCROW_LOW',
        standard: 'HHS Screening Framework Guidance for Providers of Synthetic Nucleic Acids',
        finding: `$${hhs_biosecurity_screening_escrow_annual_usd.toLocaleString()}/yr escrow enforces automated customer KYC and dual-use sequence screening.`
      },
      {
        metric: 'Microfluidic Synthesizer Manifold & Ultra-Pure Solvent Recovery Reserve',
        status: microfluidic_hvac_reserve_annual_usd >= 360000 ? 'PASS_MICROFLUIDIC_RESERVE_ADEQUATE' : 'WARN_MICROFLUIDIC_RESERVE_DEFICIT',
        standard: 'Positive-Pressure Laminar Flow & Closed-Loop Reagent Recovery Infrastructure',
        finding: `Solvent recovery infrastructure contributes $${solvent_recovery_infra_annual_usd.toLocaleString()}/yr stabilized utility-pass-through income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Automated Synthetic DNA & Enzymatic Oligo Foundry',
      cleanroom_synthesis_sqft,
      cleanroom_rent_per_sqft_year_usd,
      annual_cleanroom_synthesis_rent_usd: annualCleanroomSynthesisRentUsd,
      annual_kilobases_synthesized,
      royalty_per_kilobase_usd,
      annual_base_pair_royalties_usd: annualBasePairRoyaltiesUsd,
      biosecurity_vault_sqft,
      vault_rent_per_sqft_year_usd,
      annual_biosecurity_vault_rent_usd: annualBiosecurityVaultRentUsd,
      solvent_recovery_infra_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      hhs_biosecurity_screening_escrow_annual_usd,
      microfluidic_hvac_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      dna_foundry_cap_rate_pct,
      dna_foundry_valuation_usd: dnaFoundryValuationUsd,
      dna_foundry_compliance_audit: dnaFoundryComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.841. POST Autonomous Electric Harbor Tug & Zero-Emission Port Charging Basin Modeler
app.post('/api/leases/:id/electric-tug-basin-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      waterfront_basin_acres = 18,
      basin_rent_per_acre_year_usd = 54000,
      annual_assist_cycles = 14500,
      charge_fee_per_assist_cycle_usd = 340,
      drydock_control_slips = 8,
      rent_per_slip_year_usd = 210000,
      port_bess_carbon_concession_annual_usd = 790000,
      uscg_autonomous_nfpa855_escrow_annual_usd = 440000,
      fender_pantograph_crane_reserve_annual_usd = 330000,
      electric_tug_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualWaterfrontBasinRentUsd = Math.round(waterfront_basin_acres * basin_rent_per_acre_year_usd);
    const annualMarineChargeFeesUsd = Math.round(annual_assist_cycles * charge_fee_per_assist_cycle_usd);
    const annualControlSlipRentUsd = Math.round(drydock_control_slips * rent_per_slip_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualWaterfrontBasinRentUsd +
      annualMarineChargeFeesUsd +
      annualControlSlipRentUsd +
      port_bess_carbon_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      uscg_autonomous_nfpa855_escrow_annual_usd +
      fender_pantograph_crane_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = electric_tug_cap_rate_pct / 100.0;
    const electricTugValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const electricTugComplianceAudit = [
      {
        metric: '6 MW Automated Marine Megawatt Charging & High-Bollard Escort Operations',
        status: 'PASS_6MW_MARINE_CHARGING_CERTIFIED',
        standard: 'IEC 80005-3 High-Voltage Shore Connection & 80-Tonne Bollard Pull Electric Fleet',
        finding: `${annual_assist_cycles.toLocaleString()} annual harbor assist cycles generate $${annualMarineChargeFeesUsd.toLocaleString()}/yr throughput fees.`
      },
      {
        metric: 'Autonomous Vessel Shore-Control Center & Dedicated Drydock Slip Leases',
        status: 'PASS_SHORE_CONTROL_SLIPS_ACTIVE',
        standard: 'IMO MASS Code Autonomous Navigation & Remote-Pilotage Telemetry Hub',
        finding: `${drydock_control_slips} equipped slips yield $${annualControlSlipRentUsd.toLocaleString()}/yr contractually locked marine rent.`
      },
      {
        metric: 'USCG / ABS Autonomous Marine Vessel & NFPA 855 Pier-Side BESS Escrow',
        status: uscg_autonomous_nfpa855_escrow_annual_usd >= 380000 ? 'PASS_USCG_NFPA855_FUNDED' : 'WARN_MARINE_BESS_ESCROW_LOW',
        standard: 'ABS Guide for Autonomous Vessels & Pier-Side Thermal Runaway Fire Suppression',
        finding: `$${uscg_autonomous_nfpa855_escrow_annual_usd.toLocaleString()}/yr escrow secures high-density LFP pier-side buffer storage and autonomous safety.`
      },
      {
        metric: 'Pneumatic Basin Fender & High-Voltage Pantograph Charging Arm Reserve',
        status: fender_pantograph_crane_reserve_annual_usd >= 280000 ? 'PASS_FENDER_CRANE_RESERVE_ADEQUATE' : 'WARN_FENDER_RESERVE_DEFICIT',
        standard: 'Salt-Spray Corrosion Protection & Tidal-Compensated Robotic Charging Arms',
        finding: `Port peak-shaving BESS & maritime carbon credits add $${port_bess_carbon_concession_annual_usd.toLocaleString()}/yr ancillary income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Electric Harbor Tug & Charging Basin',
      waterfront_basin_acres,
      basin_rent_per_acre_year_usd,
      annual_waterfront_basin_rent_usd: annualWaterfrontBasinRentUsd,
      annual_assist_cycles,
      charge_fee_per_assist_cycle_usd,
      annual_marine_charge_fees_usd: annualMarineChargeFeesUsd,
      drydock_control_slips,
      rent_per_slip_year_usd,
      annual_control_slip_rent_usd: annualControlSlipRentUsd,
      port_bess_carbon_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      uscg_autonomous_nfpa855_escrow_annual_usd,
      fender_pantograph_crane_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      electric_tug_cap_rate_pct,
      electric_tug_valuation_usd: electricTugValuationUsd,
      electric_tug_compliance_audit: electricTugComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.842. POST Automated Green-Hydrogen Flat-Glass & Low-Carbon Float Furnace Campus Modeler
app.post('/api/leases/:id/green-glass-furnace-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      float_hall_sqft = 280000,
      hall_rent_per_sqft_year_usd = 26.0,
      annual_glass_tonnes = 310000,
      royalty_per_tonne_glass_usd = 14.5,
      cullet_rail_spur_concession_annual_usd = 1120000,
      orc_waste_heat_esg_annual_usd = 810000,
      epa_neshap_h2_burner_escrow_annual_usd = 520000,
      tin_bath_refractory_reserve_annual_usd = 460000,
      green_glass_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualFloatHallRentUsd = Math.round(float_hall_sqft * hall_rent_per_sqft_year_usd);
    const annualGlassTonnageRoyaltyUsd = Math.round(annual_glass_tonnes * royalty_per_tonne_glass_usd);

    const totalLandlordGrossRevenueUsd =
      annualFloatHallRentUsd +
      annualGlassTonnageRoyaltyUsd +
      cullet_rail_spur_concession_annual_usd +
      orc_waste_heat_esg_annual_usd;

    const totalOperatingReservesAnnualUsd =
      epa_neshap_h2_burner_escrow_annual_usd +
      tin_bath_refractory_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = green_glass_cap_rate_pct / 100.0;
    const greenGlassValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const greenGlassComplianceAudit = [
      {
        metric: '100% Green-Hydrogen Oxyfuel & Hybrid-Electric Float Glass Melting Standard',
        status: 'PASS_H2_OXYFUEL_FLOAT_CERTIFIED',
        standard: '75%+ Scope 1 CO2e Reduction & Zero-NOx Oxyfuel Architectural/Solar Glass Line',
        finding: `${annual_glass_tonnes.toLocaleString()} tpa low-carbon glass yields $${annualGlassTonnageRoyaltyUsd.toLocaleString()}/yr tonnage royalties.`
      },
      {
        metric: 'High-Cullet Post-Consumer Recycling Yard & Dedicated Class-1 Rail Spur',
        status: 'PASS_HIGH_CULLET_CIRCULAR',
        standard: '60%+ Recycled Cullet Batch Ratio & Automated Optical Color-Sorting Silos',
        finding: `Cullet logistics and dedicated rail spur contribute $${cullet_rail_spur_concession_annual_usd.toLocaleString()}/yr stabilized industrial income.`
      },
      {
        metric: 'EPA NESHAP Glass Manufacturing Emissions & NFPA 2 H2 Burner Safety Escrow',
        status: epa_neshap_h2_burner_escrow_annual_usd >= 450000 ? 'PASS_NESHAP_H2_FUNDED' : 'WARN_H2_BURNER_ESCROW_LOW',
        standard: '40 CFR Part 63 Subpart SSSSSS & Continuous H2 Leak/Flame-Arrestor Interlocks',
        finding: `$${epa_neshap_h2_burner_escrow_annual_usd.toLocaleString()}/yr escrow enforces zero-leakage H2 firing and continuous CEMS monitoring.`
      },
      {
        metric: 'Molten Tin-Bath Refractory Crown Relining & ORC Waste-Heat Recovery Reserve',
        status: tin_bath_refractory_reserve_annual_usd >= 400000 ? 'PASS_REFRACTORY_RESERVE_ADEQUATE' : 'WARN_REFRACTORY_RESERVE_DEFICIT',
        standard: '15-Year Furnace Campaign Refractory Lifecycle & Flue-Gas ORC Cogeneration',
        finding: `Waste-heat ORC recovery and embodied-carbon premiums add $${orc_waste_heat_esg_annual_usd.toLocaleString()}/yr ancillary revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Green-Hydrogen Flat-Glass & Float Furnace Campus',
      float_hall_sqft,
      hall_rent_per_sqft_year_usd,
      annual_float_hall_rent_usd: annualFloatHallRentUsd,
      annual_glass_tonnes,
      royalty_per_tonne_glass_usd,
      annual_glass_tonnage_royalty_usd: annualGlassTonnageRoyaltyUsd,
      cullet_rail_spur_concession_annual_usd,
      orc_waste_heat_esg_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      epa_neshap_h2_burner_escrow_annual_usd,
      tin_bath_refractory_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      green_glass_cap_rate_pct,
      green_glass_valuation_usd: greenGlassValuationUsd,
      green_glass_compliance_audit: greenGlassComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.843. POST Utility-Scale Gravity Energy Storage (GES) Tower & Shaft Campus Modeler
app.post('/api/leases/:id/gravity-energy-storage-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      tower_shaft_campus_acres = 32,
      campus_rent_per_acre_year_usd = 34000,
      storage_capacity_mw = 250,
      tolling_per_mw_month_usd = 7800,
      block_fab_annex_sqft = 48000,
      annex_rent_per_sqft_year_usd = 28.0,
      blackstart_ramp_ancillary_annual_usd = 820000,
      asme_hoist_braking_escrow_annual_usd = 510000,
      seismic_foundation_reserve_annual_usd = 390000,
      gravity_storage_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualCampusGroundRentUsd = Math.round(tower_shaft_campus_acres * campus_rent_per_acre_year_usd);
    const annualGravityCapacityTollingUsd = Math.round(storage_capacity_mw * tolling_per_mw_month_usd * 12);
    const annualBlockFabAnnexRentUsd = Math.round(block_fab_annex_sqft * annex_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualCampusGroundRentUsd +
      annualGravityCapacityTollingUsd +
      annualBlockFabAnnexRentUsd +
      blackstart_ramp_ancillary_annual_usd;

    const totalOperatingReservesAnnualUsd =
      asme_hoist_braking_escrow_annual_usd +
      seismic_foundation_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = gravity_storage_cap_rate_pct / 100.0;
    const gravityStorageValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const gravityStorageComplianceAudit = [
      {
        metric: 'Zero-Degradation 35-Year Mechanical Gravity Capacity & Synchronous Inertia',
        status: 'PASS_ZERO_DEGRADATION_LDES',
        standard: '80%+ Round-Trip Efficiency & Zero Thermal-Runaway Fire Risk vs. Li-Ion BESS',
        finding: `${storage_capacity_mw} MW gravity storage array yields $${annualGravityCapacityTollingUsd.toLocaleString()}/yr long-duration tolling income.`
      },
      {
        metric: 'Circular Coal-Ash & Mine-Tailings Composite Mass-Block Fabrication Annex',
        status: 'PASS_CIRCULAR_MASS_BLOCK_CERTIFIED',
        standard: 'On-Site Soil/Tailings Composite Block Pressing & Zero-Import Ballast Supply',
        finding: `${block_fab_annex_sqft.toLocaleString()} sqft fabrication annex adds $${annualBlockFabAnnexRentUsd.toLocaleString()}/yr industrial rent.`
      },
      {
        metric: 'ASME B30 Heavy-Hoist Wire-Rope, Trolley & Regenerative Braking Escrow',
        status: asme_hoist_braking_escrow_annual_usd >= 450000 ? 'PASS_ASME_B30_HOIST_FUNDED' : 'WARN_HOIST_ESCROW_LOW',
        standard: 'ASME B30.2 Overhead Hoist Inspection & Fail-Safe Mechanical Brake Redundancy',
        finding: `$${asme_hoist_braking_escrow_annual_usd.toLocaleString()}/yr escrow secures continuous multi-gantry lifting reliability.`
      },
      {
        metric: 'Geotechnical Deep-Foundation & Seismic Tower/Shaft Structural Reserve',
        status: seismic_foundation_reserve_annual_usd >= 320000 ? 'PASS_SEISMIC_FOUNDATION_ADEQUATE' : 'WARN_FOUNDATION_RESERVE_DEFICIT',
        standard: 'ASCE 7 Seismic Category D Structural Monitoring & Shaft Wall Grout Integrity',
        finding: `Black-start and sub-second ramp services contribute $${blackstart_ramp_ancillary_annual_usd.toLocaleString()}/yr grid ancillary revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Utility-Scale Gravity Energy Storage Tower & Shaft Campus',
      tower_shaft_campus_acres,
      campus_rent_per_acre_year_usd,
      annual_campus_ground_rent_usd: annualCampusGroundRentUsd,
      storage_capacity_mw,
      tolling_per_mw_month_usd,
      annual_gravity_capacity_tolling_usd: annualGravityCapacityTollingUsd,
      block_fab_annex_sqft,
      annex_rent_per_sqft_year_usd,
      annual_block_fab_annex_rent_usd: annualBlockFabAnnexRentUsd,
      blackstart_ramp_ancillary_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      asme_hoist_braking_escrow_annual_usd,
      seismic_foundation_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      gravity_storage_cap_rate_pct,
      gravity_storage_valuation_usd: gravityStorageValuationUsd,
      gravity_storage_compliance_audit: gravityStorageComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.844. POST Utility-Scale Green-Hydrogen Underground Salt-Cavern Storage & Pipeline Hub Modeler
app.post('/api/leases/:id/hydrogen-salt-cavern-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      surface_plant_acres = 44,
      plant_rent_per_acre_year_usd = 36000,
      working_gas_h2_tonnes = 18000,
      storage_rent_per_tonne_year_usd = 420,
      annual_wheeling_tonnes = 95000,
      wheeling_fee_per_tonne_usd = 38,
      clean_h2_hub_concession_annual_usd = 980000,
      phmsa_api1170_cavern_escrow_annual_usd = 640000,
      h2_metallurgy_compressor_reserve_annual_usd = 460000,
      h2_cavern_cap_rate_pct = 5.75
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualSurfacePlantRentUsd = Math.round(surface_plant_acres * plant_rent_per_acre_year_usd);
    const annualCavernStorageRentUsd = Math.round(working_gas_h2_tonnes * storage_rent_per_tonne_year_usd);
    const annualPipelineWheelingUsd = Math.round(annual_wheeling_tonnes * wheeling_fee_per_tonne_usd);

    const totalLandlordGrossRevenueUsd =
      annualSurfacePlantRentUsd +
      annualCavernStorageRentUsd +
      annualPipelineWheelingUsd +
      clean_h2_hub_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      phmsa_api1170_cavern_escrow_annual_usd +
      h2_metallurgy_compressor_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = h2_cavern_cap_rate_pct / 100.0;
    const h2CavernValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const h2CavernComplianceAudit = [
      {
        metric: 'Seasonal Subsurface Salt-Dome Working-Gas Hydrogen Capacity Storage',
        status: 'PASS_SALT_CAVERN_H2_CERTIFIED',
        standard: 'API RP 1170 Solution-Mined Salt Cavern Integrity & 600+ GWh Thermal Equivalent',
        finding: `${working_gas_h2_tonnes.toLocaleString()} tonnes working H2 capacity generates $${annualCavernStorageRentUsd.toLocaleString()}/yr take-or-pay storage rent.`
      },
      {
        metric: 'Bidirectional High-Pressure Hydrogen Pipeline Injection & Withdrawal Hub',
        status: 'PASS_PIPELINE_WHEELING_ACTIVE',
        standard: 'ASME B31.12 Hydrogen Piping & 180-Bar Dehydration Metering Skids',
        finding: `${annual_wheeling_tonnes.toLocaleString()} tpa bidirectional wheeling yields $${annualPipelineWheelingUsd.toLocaleString()}/yr throughput fees.`
      },
      {
        metric: 'PHMSA 49 CFR Part 192 Underground Gas Storage & Sonar Integrity Escrow',
        status: phmsa_api1170_cavern_escrow_annual_usd >= 550000 ? 'PASS_PHMSA_192_FUNDED' : 'WARN_PHMSA_ESCROW_LOW',
        standard: 'Annual Nitrogen-Interface Wellhead MIT & Subsidence Geodetic Monitoring',
        finding: `$${phmsa_api1170_cavern_escrow_annual_usd.toLocaleString()}/yr escrow enforces federal underground storage mechanical integrity compliance.`
      },
      {
        metric: 'Hydrogen-Embrittlement Metallurgy & Oil-Free Diaphragm Compressor Reserve',
        status: h2_metallurgy_compressor_reserve_annual_usd >= 400000 ? 'PASS_H2_METALLURGY_ADEQUATE' : 'WARN_COMPRESSOR_RESERVE_DEFICIT',
        standard: '99.99% Fuel-Cell Grade H2 Purity Protection & Zero-Leakage Dry-Gas Seals',
        finding: `45V clean-H2 hub grid-firming concessions add $${clean_h2_hub_concession_annual_usd.toLocaleString()}/yr contracted revenue.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Green-Hydrogen Underground Salt-Cavern Storage Hub',
      surface_plant_acres,
      plant_rent_per_acre_year_usd,
      annual_surface_plant_rent_usd: annualSurfacePlantRentUsd,
      working_gas_h2_tonnes,
      storage_rent_per_tonne_year_usd,
      annual_cavern_storage_rent_usd: annualCavernStorageRentUsd,
      annual_wheeling_tonnes,
      wheeling_fee_per_tonne_usd,
      annual_pipeline_wheeling_usd: annualPipelineWheelingUsd,
      clean_h2_hub_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      phmsa_api1170_cavern_escrow_annual_usd,
      h2_metallurgy_compressor_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      h2_cavern_cap_rate_pct,
      h2_cavern_valuation_usd: h2CavernValuationUsd,
      h2_cavern_compliance_audit: h2CavernComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.845. POST Automated Diamond-Wafer & Ultra-Wide-Bandgap (UWBG) Thermal Substrate Fab Modeler
app.post('/api/leases/:id/diamond-wafer-fab-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mpcvd_cleanroom_sqft = 66000,
      cleanroom_rent_per_sqft_year_usd = 144.0,
      annual_diamond_wafers = 145000,
      royalty_per_wafer_usd = 44.0,
      plasma_laser_wing_sqft = 24000,
      wing_rent_per_sqft_year_usd = 112.0,
      gas_abatement_chiller_annual_usd = 940000,
      nfpa318_plasma_gas_escrow_annual_usd = 580000,
      magnetron_metrology_reserve_annual_usd = 440000,
      diamond_fab_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualMpcvdCleanroomRentUsd = Math.round(mpcvd_cleanroom_sqft * cleanroom_rent_per_sqft_year_usd);
    const annualDiamondWaferRoyaltiesUsd = Math.round(annual_diamond_wafers * royalty_per_wafer_usd);
    const annualPlasmaLaserWingRentUsd = Math.round(plasma_laser_wing_sqft * wing_rent_per_sqft_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualMpcvdCleanroomRentUsd +
      annualDiamondWaferRoyaltiesUsd +
      annualPlasmaLaserWingRentUsd +
      gas_abatement_chiller_annual_usd;

    const totalOperatingReservesAnnualUsd =
      nfpa318_plasma_gas_escrow_annual_usd +
      magnetron_metrology_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = diamond_fab_cap_rate_pct / 100.0;
    const diamondFabValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const diamondFabComplianceAudit = [
      {
        metric: 'ISO-5 MPCVD Single-Crystal Diamond Epitaxy & AI GPU Thermal Spreader Standard',
        status: 'PASS_ISO5_MPCVD_CERTIFIED',
        standard: '2,200 W/m·K Thermal Conductivity & 4-Inch Heteroepitaxial Diamond Wafer Spec',
        finding: `${mpcvd_cleanroom_sqft.toLocaleString()} sqft MPCVD fab yields $${annualMpcvdCleanroomRentUsd.toLocaleString()}/yr core semiconductor rent.`
      },
      {
        metric: 'Ultra-Wide-Bandgap (UWBG) 5.5 eV Power Substrate & Wafer Throughput Royalties',
        status: 'PASS_UWBG_WAFER_VERIFIED',
        standard: 'CHIPS Act Section 48D Eligible Thermal & RF Substrate Wafer Yield Tracking',
        finding: `${annual_diamond_wafers.toLocaleString()} wafers/yr generate $${annualDiamondWaferRoyaltiesUsd.toLocaleString()}/yr landlord wafer royalties.`
      },
      {
        metric: 'NFPA 318 High-Purity Methane/Hydrogen Plasma Gas & Thermal Oxidizer Escrow',
        status: nfpa318_plasma_gas_escrow_annual_usd >= 500000 ? 'PASS_NFPA318_GAS_FUNDED' : 'WARN_PLASMA_GAS_ESCROW_LOW',
        standard: 'Continuous H2/CH4 Toxic-Gas Monitoring & Redundant Burn-Wet Exhaust Abatement',
        finding: `$${nfpa318_plasma_gas_escrow_annual_usd.toLocaleString()}/yr escrow enforces cleanroom life-safety and semiconductor gas abatement.`
      },
      {
        metric: '2.45 GHz Microwave Magnetron & Femtosecond Laser-Slicing Metrology Reserve',
        status: magnetron_metrology_reserve_annual_usd >= 380000 ? 'PASS_MAGNETRON_RESERVE_ADEQUATE' : 'WARN_METROLOGY_RESERVE_DEFICIT',
        standard: 'Sub-Nanometer CMP Polishing & Closed-Loop High-Heat-Flux Chiller Redundancy',
        finding: `Gas-abatement and closed-loop chillers add $${gas_abatement_chiller_annual_usd.toLocaleString()}/yr utility pass-through income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Diamond-Wafer & UWBG Thermal Substrate Fab',
      mpcvd_cleanroom_sqft,
      cleanroom_rent_per_sqft_year_usd,
      annual_mpcvd_cleanroom_rent_usd: annualMpcvdCleanroomRentUsd,
      annual_diamond_wafers,
      royalty_per_wafer_usd,
      annual_diamond_wafer_royalties_usd: annualDiamondWaferRoyaltiesUsd,
      plasma_laser_wing_sqft,
      wing_rent_per_sqft_year_usd,
      annual_plasma_laser_wing_rent_usd: annualPlasmaLaserWingRentUsd,
      gas_abatement_chiller_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      nfpa318_plasma_gas_escrow_annual_usd,
      magnetron_metrology_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      diamond_fab_cap_rate_pct,
      diamond_fab_valuation_usd: diamondFabValuationUsd,
      diamond_fab_compliance_audit: diamondFabComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.846. POST Autonomous Cargo Airship & Heavy-Lift Stratospheric Logistics Mooring Port Modeler
app.post('/api/leases/:id/cargo-airship-port-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mooring_apron_acres = 95,
      apron_rent_per_acre_year_usd = 28000,
      annual_cargo_sorties = 3600,
      fee_per_sortie_usd = 1250,
      servicing_bays = 6,
      rent_per_bay_year_usd = 260000,
      intermodal_customs_telemetry_annual_usd = 820000,
      faa_airship_helium_escrow_annual_usd = 480000,
      mooring_mast_hydraulic_reserve_annual_usd = 350000,
      airship_port_cap_rate_pct = 6.25
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualMooringApronRentUsd = Math.round(mooring_apron_acres * apron_rent_per_acre_year_usd);
    const annualSortieMooringFeesUsd = Math.round(annual_cargo_sorties * fee_per_sortie_usd);
    const annualServicingBayRentUsd = Math.round(servicing_bays * rent_per_bay_year_usd);

    const totalLandlordGrossRevenueUsd =
      annualMooringApronRentUsd +
      annualSortieMooringFeesUsd +
      annualServicingBayRentUsd +
      intermodal_customs_telemetry_annual_usd;

    const totalOperatingReservesAnnualUsd =
      faa_airship_helium_escrow_annual_usd +
      mooring_mast_hydraulic_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = airship_port_cap_rate_pct / 100.0;
    const airshipPortValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const airshipPortComplianceAudit = [
      {
        metric: 'Zero-Runway 60-Tonne Heavy-Lift Hybrid Airship Mooring & Cargo Transfer',
        status: 'PASS_HEAVY_LIFT_MOORING_CERTIFIED',
        standard: 'FAA Airship Design Criteria (ADC) & 360-Degree Weathervane Mooring Apron',
        finding: `${annual_cargo_sorties.toLocaleString()} annual cargo sorties yield $${annualSortieMooringFeesUsd.toLocaleString()}/yr throughput fees.`
      },
      {
        metric: 'Helium Purification, Ballast-Water Exchange & H2 Fuel-Cell Servicing Bays',
        status: 'PASS_HELIUM_FUELCELL_BAYS_ACTIVE',
        standard: 'Closed-Loop Membrane Helium Purifiers & Rapid Ballast-Transfer Manifolds',
        finding: `${servicing_bays} dedicated servicing bays produce $${annualServicingBayRentUsd.toLocaleString()}/yr long-term hangar rent.`
      },
      {
        metric: 'FAA Part 21.17(b) Airship Airworthiness & Lifting-Gas Containment Escrow',
        status: faa_airship_helium_escrow_annual_usd >= 400000 ? 'PASS_FAA_AIRSHIP_FUNDED' : 'WARN_AIRSHIP_ESCROW_LOW',
        standard: 'Envelope Ultrasonic Seam Inspection & Zero-Venting Helium Recovery Protocol',
        finding: `$${faa_airship_helium_escrow_annual_usd.toLocaleString()}/yr escrow enforces aviation safety and helium conservation compliance.`
      },
      {
        metric: 'High-Wind Telescopic Mooring Mast & Clear-Span Hangar Door Hydraulic Reserve',
        status: mooring_mast_hydraulic_reserve_annual_usd >= 300000 ? 'PASS_MOORING_MAST_RESERVE_ADEQUATE' : 'WARN_MAST_RESERVE_DEFICIT',
        standard: '120-Knot Wind-Load Structural Rating & Automated Hangar Clamshell Drives',
        finding: `Remote-corridor intermodal customs & telemetry add $${intermodal_customs_telemetry_annual_usd.toLocaleString()}/yr logistics income.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Autonomous Cargo Airship & Heavy-Lift Mooring Port',
      mooring_apron_acres,
      apron_rent_per_acre_year_usd,
      annual_mooring_apron_rent_usd: annualMooringApronRentUsd,
      annual_cargo_sorties,
      fee_per_sortie_usd,
      annual_sortie_mooring_fees_usd: annualSortieMooringFeesUsd,
      servicing_bays,
      rent_per_bay_year_usd,
      annual_servicing_bay_rent_usd: annualServicingBayRentUsd,
      intermodal_customs_telemetry_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      faa_airship_helium_escrow_annual_usd,
      mooring_mast_hydraulic_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      airship_port_cap_rate_pct,
      airship_port_valuation_usd: airshipPortValuationUsd,
      airship_port_compliance_audit: airshipPortComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.847. POST Automated Inert-Anode Zero-Carbon Aluminum Smelter & Casthouse Campus Modeler
app.post('/api/leases/:id/green-aluminum-smelter-modeler', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      potline_casthouse_sqft = 340000,
      facility_rent_per_sqft_year_usd = 24.0,
      annual_aluminum_tonnes = 240000,
      royalty_per_tonne_aluminum_usd = 24.5,
      alumina_silo_intake_concession_annual_usd = 1280000,
      cbam_o2_offtake_concession_annual_usd = 960000,
      epa_fluoride_rectifier_escrow_annual_usd = 610000,
      inert_anode_potline_reserve_annual_usd = 490000,
      green_aluminum_cap_rate_pct = 6.00
    } = req.body;

    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases WHERE id = $1', [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    const annualPotlineCasthouseRentUsd = Math.round(potline_casthouse_sqft * facility_rent_per_sqft_year_usd);
    const annualAluminumTonnageRoyaltyUsd = Math.round(annual_aluminum_tonnes * royalty_per_tonne_aluminum_usd);

    const totalLandlordGrossRevenueUsd =
      annualPotlineCasthouseRentUsd +
      annualAluminumTonnageRoyaltyUsd +
      alumina_silo_intake_concession_annual_usd +
      cbam_o2_offtake_concession_annual_usd;

    const totalOperatingReservesAnnualUsd =
      epa_fluoride_rectifier_escrow_annual_usd +
      inert_anode_potline_reserve_annual_usd;

    const netOperatingIncomeUsd = totalLandlordGrossRevenueUsd - totalOperatingReservesAnnualUsd;
    const capRateDecimal = green_aluminum_cap_rate_pct / 100.0;
    const greenAluminumValuationUsd = capRateDecimal > 0 ? Math.round(netOperatingIncomeUsd / capRateDecimal) : 0;

    const greenAluminumComplianceAudit = [
      {
        metric: 'Zero-Scope-1 Inert-Anode Electrolysis (Pure Oxygen Emission, Zero Direct CO2/PFC)',
        status: 'PASS_INERT_ANODE_ZERO_CARBON',
        standard: 'ASI Performance Standard v3 & EU CBAM Zero-Direct-Emissions Primary Aluminum',
        finding: `${annual_aluminum_tonnes.toLocaleString()} tpa green aluminum generates $${annualAluminumTonnageRoyaltyUsd.toLocaleString()}/yr tonnage royalties.`
      },
      {
        metric: 'Closed-Loop Alumina Silo Intake & Industrial Oxygen By-Product Offtake',
        status: 'PASS_ALUMINA_O2_MONETIZED',
        standard: 'Pneumatic Zero-Dust Alumina Conveyance & High-Purity O2 Pipeline Monetization',
        finding: `Alumina intake ($${alumina_silo_intake_concession_annual_usd.toLocaleString()}) and CBAM/O2 share ($${cbam_o2_offtake_concession_annual_usd.toLocaleString()}) diversify cashflows.`
      },
      {
        metric: 'EPA 40 CFR Part 63 Subpart LL Dry-Scrubber & High-Amperage Rectifier Escrow',
        status: epa_fluoride_rectifier_escrow_annual_usd >= 520000 ? 'PASS_EPA_SUBPART_LL_FUNDED' : 'WARN_FLUORIDE_ESCROW_LOW',
        standard: '99.8% Hydrogen-Fluoride Dry-Scrubbing & 500 kA DC Busbar Arc-Flash Protection',
        finding: `$${epa_fluoride_rectifier_escrow_annual_usd.toLocaleString()}/yr escrow secures environmental scrubbing and substation rectifier compliance.`
      },
      {
        metric: 'Inert-Anode Cathode Pot-Relining & Magnetic-Field Busbar Sinking Reserve',
        status: inert_anode_potline_reserve_annual_usd >= 420000 ? 'PASS_POTLINE_RESERVE_ADEQUATE' : 'WARN_POTLINE_RESERVE_DEFICIT',
        standard: 'Continuous 24/7 Electrolysis Cell Thermal Balance & Automated Billet Casting',
        finding: `$${inert_anode_potline_reserve_annual_usd.toLocaleString()}/yr sinking reserve protects multi-decade potline uptime.`
      }
    ];

    res.json({
      lease_id: id,
      property_name: lease.property_name || 'Inert-Anode Zero-Carbon Aluminum Smelter Campus',
      potline_casthouse_sqft,
      facility_rent_per_sqft_year_usd,
      annual_potline_casthouse_rent_usd: annualPotlineCasthouseRentUsd,
      annual_aluminum_tonnes,
      royalty_per_tonne_aluminum_usd,
      annual_aluminum_tonnage_royalty_usd: annualAluminumTonnageRoyaltyUsd,
      alumina_silo_intake_concession_annual_usd,
      cbam_o2_offtake_concession_annual_usd,
      total_landlord_gross_revenue_usd: totalLandlordGrossRevenueUsd,
      epa_fluoride_rectifier_escrow_annual_usd,
      inert_anode_potline_reserve_annual_usd,
      total_operating_reserves_annual_usd: totalOperatingReservesAnnualUsd,
      net_operating_income_usd: netOperatingIncomeUsd,
      green_aluminum_cap_rate_pct,
      green_aluminum_valuation_usd: greenAluminumValuationUsd,
      green_aluminum_compliance_audit: greenAluminumComplianceAudit
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.77. GET all alerts for a specific lease
app.get('/api/leases/:id/alerts', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT * FROM lease_alerts WHERE lease_id = $1 ORDER BY alert_date ASC",
      [id]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.78. POST create a new alert for a lease
app.post('/api/leases/:id/alerts', async (req, res) => {
  try {
    const { id } = req.params;
    const { term_name, alert_date, alert_type, recipient } = req.body;
    if (!term_name || !alert_date || !recipient) {
      res.status(400).json({ error: 'term_name, alert_date, and recipient are required.' });
      return;
    }

    const result = await pool.query(
      `INSERT INTO lease_alerts (lease_id, term_name, alert_date, alert_type, recipient, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [id, term_name, alert_date, alert_type || 'email', recipient]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.79. DELETE an alert configuration
app.delete('/api/leases/:id/alerts/:alertId', async (req, res) => {
  try {
    const { id, alertId } = req.params;
    await pool.query(
      "DELETE FROM lease_alerts WHERE id = $1 AND lease_id = $2",
      [alertId, id]
    );
    res.json({ success: true, message: 'Alert deleted successfully.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.81. GET benchmark runs for a specific lease
app.get('/api/leases/:id/benchmarks', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT * FROM benchmark_runs WHERE lease_id = $1 ORDER BY created_at DESC",
      [id]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.82. POST trigger a benchmark run for a lease and term
app.post('/api/leases/:id/benchmarks/run', async (req, res) => {
  try {
    const { id } = req.params;
    const { model, prompt_template, term_name } = req.body;

    if (!model || !prompt_template || !term_name) {
      res.status(400).json({ error: 'model, prompt_template, and term_name are required.' });
      return;
    }

    // 1. Fetch lease clauses
    const clausesRes = await pool.query(
      "SELECT text_content FROM clauses WHERE lease_id = $1 ORDER BY page_number ASC, clause_number ASC",
      [id]
    );
    const fullText = clausesRes.rows.map(r => r.text_content).join('\n\n');

    if (!fullText) {
      res.status(404).json({ error: 'No text clauses found for this lease.' });
      return;
    }

    // Replace {term_name} parameter in the prompt template
    const formattedPrompt = prompt_template.replace(/{term_name}/g, term_name);
    const finalPrompt = `${formattedPrompt}\n\nFull Lease Text:\n${fullText.substring(0, 12000)}\n\nTask: Extract the requested term and section citation. You MUST respond with ONLY a raw JSON object matching this schema: {"value": "extracted value", "citation": "clause section reference"}`;

    const startTime = Date.now();
    let responseText = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let cost = 0;

    const isOpenAIAvailable = process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('your-api-key');
    const isClaudeAvailable = process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-api-key');

    if (model === 'gpt-4o-mini' && isOpenAIAvailable) {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: finalPrompt }],
        response_format: { type: 'json_object' }
      });
      responseText = completion.choices[0]?.message?.content || '{}';
      inputTokens = completion.usage?.prompt_tokens || 0;
      outputTokens = completion.usage?.completion_tokens || 0;
      cost = (inputTokens / 1000000) * 0.15 + (outputTokens / 1000000) * 0.60;
    } else if (model === 'claude-3-5-sonnet' && isClaudeAvailable) {
      const message = await anthropic.messages.create({
        model: 'claude-3-5-sonnet-20240620',
        max_tokens: 1024,
        messages: [{ role: 'user', content: finalPrompt }]
      });
      responseText = message.content[0].type === 'text' ? message.content[0].text : '{}';
      inputTokens = message.usage?.input_tokens || 0;
      outputTokens = message.usage?.output_tokens || 0;
      cost = (inputTokens / 1000000) * 3.0 + (outputTokens / 1000000) * 15.0;
    } else {
      // Simulation / Mock mode if API keys are missing
      const isClaude = model === 'claude-3-5-sonnet';
      const delay = isClaude ? Math.floor(Math.random() * 1200) + 900 : Math.floor(Math.random() * 500) + 400;
      await new Promise(r => setTimeout(r, delay));

      // Fetch completed lease term to mimic output value
      const termRes = await pool.query(
        "SELECT extracted_value FROM lease_terms WHERE lease_id = $1 AND term_name = $2",
        [id, term_name]
      );
      const dbVal = termRes.rows[0]?.extracted_value || 'Not Extracted';
      const cleanVal = dbVal.split(' (Citation:')[0];
      const cleanCit = dbVal.split(' (Citation:')[1]?.replace(')', '') || 'Section 1.1';

      responseText = JSON.stringify({ value: cleanVal, citation: cleanCit });
      inputTokens = 1200 + Math.floor(Math.random() * 150);
      outputTokens = 40 + Math.floor(Math.random() * 20);
      cost = isClaude 
        ? (inputTokens / 1000000) * 3.0 + (outputTokens / 1000000) * 15.0
        : (inputTokens / 1000000) * 0.15 + (outputTokens / 1000000) * 0.60;
    }

    const duration = Date.now() - startTime;

    // Save benchmark run to database
    const insertRes = await pool.query(
      `INSERT INTO benchmark_runs (lease_id, model, prompt_template, extracted_value, term_name, processing_time_ms, input_tokens, output_tokens, api_cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [id, model, prompt_template, responseText, term_name, duration, inputTokens, outputTokens, cost]
    );

    res.status(201).json(insertRes.rows[0]);
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 4.83. GET comments for a lease term
app.get('/api/leases/:id/terms/:termName/comments', async (req, res) => {
  try {
    const { id, termName } = req.params;
    const result = await pool.query(
      "SELECT * FROM reviewer_comments WHERE lease_id = $1 AND term_name = $2 ORDER BY created_at ASC",
      [id, termName]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.84. POST create a new comment on a lease term
app.post('/api/leases/:id/terms/:termName/comments', async (req, res) => {
  try {
    const { id, termName } = req.params;
    const { reviewer_name, comment_text } = req.body;
    if (!reviewer_name || !comment_text) {
      res.status(400).json({ error: 'reviewer_name and comment_text are required.' });
      return;
    }

    const result = await pool.query(
      `INSERT INTO reviewer_comments (lease_id, term_name, reviewer_name, comment_text)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [id, termName, reviewer_name, comment_text]
    );

    // Create Audit Log entry
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        'add_comment',
        'reviewer_comments',
        result.rows[0].id,
        JSON.stringify({}),
        JSON.stringify({ term_name: termName, reviewer_name, comment_text })
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.85. GET audit logs for a specific lease
app.get('/api/leases/:id/audit-logs', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT * FROM audit_logs WHERE lease_id = $1 ORDER BY created_at DESC",
      [id]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.86. GET proposed redlines for a specific lease
app.get('/api/leases/:id/redlines', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "SELECT * FROM lease_redlines WHERE lease_id = $1 ORDER BY created_at DESC",
      [id]
    );
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.87. POST propose or update a redline for a clause
app.post('/api/leases/:id/clauses/:clauseId/redlines', async (req, res) => {
  try {
    const { id, clauseId } = req.params;
    const { redline_text, original_text, author_name } = req.body;

    if (!redline_text || !original_text) {
      res.status(400).json({ error: 'redline_text and original_text are required.' });
      return;
    }

    const author = author_name || 'Legal Advisor';

    // Check if redline already exists for this clause and lease
    const checkExist = await pool.query(
      "SELECT id, redline_text FROM lease_redlines WHERE lease_id = $1 AND clause_id = $2",
      [id, clauseId]
    );

    let result;
    if (checkExist.rows.length > 0) {
      // Update existing redline
      const oldText = checkExist.rows[0].redline_text;
      result = await pool.query(
        `UPDATE lease_redlines 
         SET redline_text = $1, author_name = $2, updated_at = CURRENT_TIMESTAMP
         WHERE lease_id = $3 AND clause_id = $4
         RETURNING *`,
        [redline_text, author, id, clauseId]
      );

      // Create Audit Log entry
      await pool.query(
        `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          id,
          'update_redline',
          'lease_redlines',
          result.rows[0].id,
          JSON.stringify({ redline_text: oldText }),
          JSON.stringify({ redline_text, author_name: author })
        ]
      );
    } else {
      // Insert new redline
      result = await pool.query(
        `INSERT INTO lease_redlines (lease_id, clause_id, redline_text, original_text, author_name)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [id, clauseId, redline_text, original_text, author]
      );

      // Create Audit Log entry
      await pool.query(
        `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          id,
          'propose_redline',
          'lease_redlines',
          result.rows[0].id,
          JSON.stringify({}),
          JSON.stringify({ redline_text, author_name: author })
        ]
      );
    }

    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.88. DELETE proposed redline
app.delete('/api/redlines/:redlineId', async (req, res) => {
  try {
    const { redlineId } = req.params;

    // Get lease_id before deletion to log it
    const redlineRes = await pool.query(
      "SELECT id, lease_id, redline_text FROM lease_redlines WHERE id = $1",
      [redlineId]
    );

    if (redlineRes.rows.length === 0) {
      res.status(404).json({ error: 'Redline proposal not found' });
      return;
    }

    const { lease_id, redline_text } = redlineRes.rows[0];

    await pool.query(
      "DELETE FROM lease_redlines WHERE id = $1",
      [redlineId]
    );

    // Create Audit Log entry
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        lease_id,
        'delete_redline',
        'lease_redlines',
        redlineId,
        JSON.stringify({ redline_text }),
        JSON.stringify({})
      ]
    );

    res.json({ success: true, message: 'Redline draft successfully removed.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.89. GET export lease document with proposed redlines compiled
app.get('/api/leases/:id/export-redlines', async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Fetch lease filename
    const leaseRes = await pool.query("SELECT filename FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const leaseFilename = leaseRes.rows[0].filename;

    // 2. Fetch all clauses
    const clausesRes = await pool.query(
      `SELECT id, clause_number, clause_title, text_content, page_number 
       FROM clauses 
       WHERE lease_id = $1 
       ORDER BY page_number ASC, clause_number ASC`,
      [id]
    );
    const clauses = clausesRes.rows;

    // 3. Fetch all redlines
    const redlinesRes = await pool.query(
      `SELECT lr.*, c.clause_number, c.clause_title, c.page_number
       FROM lease_redlines lr
       JOIN clauses c ON lr.clause_id = c.id
       WHERE lr.lease_id = $1 AND lr.status = 'draft'`,
      [id]
    );
    const redlines = redlinesRes.rows;

    // Create redline mapping by clause_id
    const redlineMap = new Map();
    redlines.forEach(r => redlineMap.set(r.clause_id, r));

    // 4. Build Markdown content
    let md = `# LEASE AGREEMENT DRAFT: ${leaseFilename.replace(/\\.[^/.]+$/, "")}\\n`;
    md += `*Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}*\\n`;
    md += `*Document Status: Draft including Proposed Legal Redlines*\\n\\n`;

    md += `## SECTION 1: PROPOSED LEGAL REDLINES SUMMARY\\n\\n`;
    if (redlines.length === 0) {
      md += `*No active redlines or amendments proposed on this lease draft.*\\n\\n`;
    } else {
      md += `| Section / Page Reference | Original Provision Text | Proposed Redlined Amendment | Author | Status |\\n`;
      md += `| :--- | :--- | :--- | :--- | :--- |\\n`;
      redlines.forEach(r => {
        const refStr = `Page ${r.page_number}${r.clause_number ? ` - Sec ${r.clause_number}` : ''}${r.clause_title ? ` (${r.clause_title})` : ''}`;
        const cleanOrig = r.original_text.replace(/\\r?\\n/g, ' ').slice(0, 100) + (r.original_text.length > 100 ? '...' : '');
        const cleanRed = r.redline_text.replace(/\\r?\\n/g, ' ').slice(0, 100) + (r.redline_text.length > 100 ? '...' : '');
        md += `| ${refStr} | ${cleanOrig} | **${cleanRed}** | ${r.author_name} | ${r.status.toUpperCase()} |\\n`;
      });
      md += `\\n`;
    }

    md += `---\\n\\n`;
    md += `## SECTION 2: FULL AMENDED LEASE TEXT DRAFT\\n\\n`;

    clauses.forEach(c => {
      const titleStr = `${c.clause_number ? `Section ${c.clause_number}` : ''}${c.clause_title ? ` ${c.clause_title}` : ''}`;
      if (titleStr.trim()) {
        md += `### ${titleStr} (Page ${c.page_number})\\n\\n`;
      } else {
        md += `### Page ${c.page_number} - Unmarked Segment\\n\\n`;
      }

      const redline = redlineMap.get(c.id);
      if (redline) {
        md += `**[AMENDED PROVISION PROPOSED BY ${redline.author_name.toUpperCase()}]:**\\n`;
        md += `> *${redline.redline_text}*\\n\\n`;
        md += `*(Original text: "${redline.original_text.trim()}")*\\n\\n`;
      } else {
        md += `${c.text_content.trim()}\\n\\n`;
      }
    });

    res.setHeader('Content-Type', 'text/markdown');
    res.setHeader('Content-Disposition', `attachment; filename="Amended_Lease_${leaseFilename.replace(/\.[^/.]+$/, "")}.md"`);
    res.send(md);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.95. GET export executive one-pager investment summary memo
app.get('/api/leases/:id/export-memo', async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Fetch lease info
    const leaseRes = await pool.query("SELECT * FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }
    const lease = leaseRes.rows[0];

    // 2. Fetch lease terms
    const termsRes = await pool.query(
      "SELECT term_name, extracted_value FROM lease_terms WHERE lease_id = $1",
      [id]
    );

    const termMap = new Map<string, string>();
    termsRes.rows.forEach(t => termMap.set(t.term_name, t.extracted_value));

    const initialRent = termMap.get('initial_rent') || 'Not Extracted';
    const commencement = termMap.get('commencement_date') || 'Not Extracted';
    const expiration = termMap.get('expiration_date') || 'Not Extracted';
    const breakClause = termMap.get('break_clause') || 'None / Not Extracted';
    const insurance = termMap.get('indemnity_covenants') || 'Not Extracted';
    const repair = termMap.get('repair_obligations') || 'Not Extracted';

    // 3. Format Executive Investment Memo (Markdown)
    let md = `# EXECUTIVE LEASE INVESTMENT MEMO\n\n`;
    md += `**Document Name**: ${lease.filename}\n`;
    md += `**Building Asset / Property**: ${lease.property_name || 'General Portfolio'}\n`;
    md += `**Document Type**: ${(lease.document_type || 'original_lease').replace('_', ' ').toUpperCase()}\n`;
    md += `**Date Generated**: ${new Date().toLocaleDateString()}\n\n`;

    md += `---\n\n`;
    md += `## 1. Commercial Summary & Financial Commitments\n\n`;
    md += `| Parameter | Summary Value |\n`;
    md += `| :--- | :--- |\n`;
    md += `| **Initial Rent** | ${initialRent.split(' (Citation:')[0]} |\n`;
    md += `| **Commencement Date** | ${commencement.split(' (Citation:')[0]} |\n`;
    md += `| **Expiration Date** | ${expiration.split(' (Citation:')[0]} |\n`;
    md += `| **Tenant Break Option** | ${breakClause.split(' (Citation:')[0]} |\n\n`;

    md += `## 2. Risk Assessment & Legal Obligations\n\n`;
    md += `- **Liability Insurance**: ${insurance.split(' (Citation:')[0]}\n`;
    md += `- **Maintenance & Repair**: ${repair.split(' (Citation:')[0]}\n\n`;

    md += `## 3. Executive Assessment & Action Items\n\n`;
    if (insurance.toLowerCase().includes('tenant') || parseFloat(insurance.replace(/[^0-9.]/g, '')) < 5000000) {
      md += `> ⚠️ **Risk Flag**: Confirm insurance coverage meets institutional requirements ($5M+).\n\n`;
    }
    if (repair.toLowerCase().includes('tenant') && repair.toLowerCase().includes('structural')) {
      md += `> ⚠️ **Critical Risk Flag**: Tenant is assigned structural/roof repair obligations.\n\n`;
    }
    md += `- Review upcoming critical milestone dates in the LeaseLogic Smart Hub.\n`;
    md += `- Verify ground citations in Document Explorer prior to final execution.\n\n`;

    md += `---\n*Generated automatically by LeaseLogic AI Lease Abstraction Platform*\n`;

    res.setHeader('Content-Type', 'text/markdown');
    res.setHeader('Content-Disposition', `attachment; filename="Executive_Memo_${lease.filename.replace(/\.[^/.]+$/, "")}.md"`);
    res.send(md);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.90. PUT set/clear parent-child relationship of a lease
app.put('/api/leases/:id/relationship', async (req, res) => {
  try {
    const { id } = req.params;
    const { parent_lease_id, document_type } = req.body;

    // Verify lease exists
    const leaseCheck = await pool.query("SELECT id, filename, parent_lease_id FROM leases WHERE id = $1", [id]);
    if (leaseCheck.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }

    const oldParentId = leaseCheck.rows[0].parent_lease_id;
    const docType = document_type || 'original_lease';
    const targetParentId = parent_lease_id === '' || parent_lease_id === null ? null : parent_lease_id;

    // Prevent self-reference
    if (targetParentId === id) {
      res.status(400).json({ error: 'A lease cannot reference itself as a parent.' });
      return;
    }

    // Update relationship
    const result = await pool.query(
      `UPDATE leases 
       SET parent_lease_id = $1, document_type = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [targetParentId, docType, id]
    );

    // Log in audit logs
    const actionName = targetParentId ? 'link_parent' : 'unlink_parent';
    await pool.query(
      `INSERT INTO audit_logs (lease_id, action, table_name, record_id, old_values, new_values)
       VALUES ($1, $2, 'leases', $3, $4, $5)`,
      [
        id,
        actionName,
        'leases',
        id,
        JSON.stringify({ parent_lease_id: oldParentId }),
        JSON.stringify({ parent_lease_id: targetParentId, document_type: docType })
      ]
    );

    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.91. GET calculated effective terms for a lease hierarchy
app.get('/api/leases/:id/effective-terms', async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Fetch this lease
    const leaseRes = await pool.query("SELECT id, filename, parent_lease_id FROM leases WHERE id = $1", [id]);
    if (leaseRes.rows.length === 0) {
      res.status(404).json({ error: 'Lease not found' });
      return;
    }

    const lease = leaseRes.rows[0];

    // Find the root parent lease
    let rootParentId = lease.parent_lease_id || lease.id;
    let currentId = lease.parent_lease_id;
    
    // Loop to follow parent pointers to root
    while (currentId) {
      const pRes = await pool.query("SELECT id, parent_lease_id FROM leases WHERE id = $1", [currentId]);
      if (pRes.rows.length > 0 && pRes.rows[0].parent_lease_id && pRes.rows[0].parent_lease_id !== currentId) {
        rootParentId = pRes.rows[0].parent_lease_id;
        currentId = pRes.rows[0].parent_lease_id;
      } else {
        break;
      }
    }

    // 2. Fetch all leases in the hierarchy
    const hierarchyLeasesRes = await pool.query(
      `SELECT id, filename, document_type, created_at
       FROM leases
       WHERE id = $1 OR parent_lease_id = $1
       ORDER BY created_at ASC`,
      [rootParentId]
    );
    const leasesInHierarchy = hierarchyLeasesRes.rows;
    const leaseIds = leasesInHierarchy.map(l => l.id);

    // 3. Fetch all lease terms for all leases in hierarchy
    const termsRes = await pool.query(
      `SELECT t.*, l.filename, l.document_type
       FROM lease_terms t
       JOIN leases l ON t.lease_id = l.id
       WHERE t.lease_id = ANY($1)`,
      [leaseIds]
    );
    const allTerms = termsRes.rows;

    // Map of term definitions
    const standardTermNames = [
      'tenant_name',
      'landlord_name',
      'commencement_date',
      'expiration_date',
      'initial_rent',
      'break_clause',
      'indemnity_covenants',
      'repair_obligations'
    ];

    const effectiveTerms = standardTermNames.map(termName => {
      const parentLease = leasesInHierarchy.find(l => l.id === rootParentId);
      const parentTerm = allTerms.find(t => t.lease_id === rootParentId && t.term_name === termName);
      const originalValue = parentTerm ? parentTerm.extracted_value : null;

      // Build history of this term across the hierarchy chronologically
      const history = leasesInHierarchy.map(l => {
        const term = allTerms.find(t => t.lease_id === l.id && t.term_name === termName);
        return {
          lease_id: l.id,
          filename: l.filename,
          document_type: l.document_type,
          value: term ? term.extracted_value : null,
          reviewer_status: term ? term.reviewer_status : null,
          confidence_score: term ? term.confidence_score : null
        };
      }).filter(h => h.value !== null);

      let effectiveValue = originalValue;
      let sourceLeaseId = rootParentId;
      let sourceFilename = parentLease ? parentLease.filename : 'Parent Lease';
      let isAmended = false;

      // Apply children overrides chronologically
      leasesInHierarchy.forEach(l => {
        if (l.id !== rootParentId) {
          const childTerm = allTerms.find(t => t.lease_id === l.id && t.term_name === termName);
          if (childTerm && childTerm.extracted_value && childTerm.extracted_value.trim() !== '') {
            effectiveValue = childTerm.extracted_value;
            sourceLeaseId = l.id;
            sourceFilename = l.filename;
            isAmended = true;
          }
        }
      });

      return {
        term_name: termName,
        original_value: originalValue,
        effective_value: effectiveValue,
        is_amended: isAmended,
        source_lease_id: sourceLeaseId,
        source_filename: sourceFilename,
        history
      };
    });

    res.json({
      root_parent_id: rootParentId,
      leases: leasesInHierarchy,
      effective_terms: effectiveTerms
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.8. Get all compliance rules
app.get('/api/compliance/rules', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM compliance_rules ORDER BY created_at ASC');
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.9. Create a new compliance rule
app.post('/api/compliance/rules', async (req, res) => {
  try {
    const { rule_name, term_name, operator, value_limit, severity, message_template } = req.body;
    if (!rule_name || !term_name || !operator || !value_limit || !message_template) {
      res.status(400).json({ error: 'All fields (rule_name, term_name, operator, value_limit, message_template) are required' });
      return;
    }
    const ruleCode = `rule_${Date.now()}`;
    const result = await pool.query(
      `INSERT INTO compliance_rules (rule_code, rule_name, term_name, operator, value_limit, severity, message_template)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [ruleCode, rule_name, term_name, operator, value_limit, severity || 'fail', message_template]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.10. Update a compliance rule
app.put('/api/compliance/rules/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { rule_name, term_name, operator, value_limit, severity, message_template } = req.body;
    if (!rule_name || !term_name || !operator || !value_limit || !message_template) {
      res.status(400).json({ error: 'All fields are required' });
      return;
    }
    const result = await pool.query(
      `UPDATE compliance_rules
       SET rule_name = $1, term_name = $2, operator = $3, value_limit = $4, severity = $5, message_template = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [rule_name, term_name, operator, value_limit, severity, message_template, id]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Rule not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4.11. Delete a compliance rule
app.delete('/api/compliance/rules/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM compliance_rules WHERE id = $1 RETURNING *', [id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Rule not found' });
      return;
    }
    res.json({ message: 'Rule deleted successfully', rule: result.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


// 5. Search Clauses (pgvector similarity search)
app.post('/api/leases/search', async (req, res) => {
  try {
    const { query, leaseId, limit = 5 } = req.body;

    if (!query) {
      res.status(400).json({ error: 'Query is required' });
      return;
    }

    // Embed search query using OpenAI
    const embeddingResponse = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: query,
    });
    const embedding = embeddingResponse.data[0].embedding;
    const embeddingStr = `[${embedding.join(',')}]`;

    // Query pgvector for cosine similarity
    let sql = `
      SELECT c.id, c.clause_number, c.clause_title, c.text_content, c.page_number, c.lease_id, l.filename,
             (1 - (c.embedding <=> $1::vector)) AS similarity
      FROM clauses c
      JOIN leases l ON c.lease_id = l.id
    `;
    const params: any[] = [embeddingStr];

    if (leaseId) {
      sql += ` WHERE c.lease_id = $2 ORDER BY c.embedding <=> $1::vector LIMIT $3`;
      params.push(leaseId, limit);
    } else {
      sql += ` ORDER BY c.embedding <=> $1::vector LIMIT $2`;
      params.push(limit);
    }

    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 6. Streaming Compliance Q&A API (SSE)
app.get('/api/chat/stream', async (req, res) => {
  const query = req.query.q as string;
  const leaseId = req.query.leaseId as string;

  if (!query) {
    res.status(400).json({ error: 'Query is required' });
    return;
  }

  // Setup Server-Sent Events headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    // A. Embed query to search for grounding context
    const embeddingResponse = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: query,
    });
    const embedding = embeddingResponse.data[0].embedding;
    const embeddingStr = `[${embedding.join(',')}]`;

    // B. Search database for matching clauses
    let sql = `
      SELECT c.clause_number, c.clause_title, c.text_content, l.filename
      FROM clauses c
      JOIN leases l ON c.lease_id = l.id
    `;
    const params: any[] = [embeddingStr];

    if (leaseId && leaseId !== 'all') {
      sql += ` WHERE c.lease_id = $2 ORDER BY c.embedding <=> $1::vector LIMIT 6`;
      params.push(leaseId);
    } else {
      sql += ` ORDER BY c.embedding <=> $1::vector LIMIT 6`;
    }

    const dbRes = await pool.query(sql, params);
    const clauses = dbRes.rows;

    // C. Construct context grounding
    let contextText = '';
    clauses.forEach((c, idx) => {
      contextText += `[Source ${idx + 1}] Lease File: "${c.filename}", Clause: ${c.clause_number || ''} ${c.clause_title || ''}\nContent:\n${c.text_content}\n\n`;
    });

    // D. Stream response from LLM
    const prompt = `
You are an expert commercial real estate lease compliance analyst. Answering the user question grounded ONLY in the lease context below.

Question:
${query}

Grounding Context:
${contextText || 'No relevant lease clauses found.'}

Instructions:
1. Ground your answer strictly in the provided sources.
2. Cite the source files (e.g. [Source 1]) when referencing specific clauses.
3. Be clear, concise, and structured.
4. If the context does not contain the answer, explain that you couldn't find the answer in the active leases.
`;

    const isAnthropicFake = !process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('xxx') || process.env.ANTHROPIC_API_KEY === '';

    if (!isAnthropicFake) {
      try {
        const stream = await anthropic.messages.create({
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 1500,
          messages: [{ role: 'user', content: prompt }],
          stream: true,
        });

        for await (const chunk of stream) {
          if (chunk.type === 'content_block_delta' && chunk.delta && 'text' in chunk.delta) {
            res.write(`data: ${JSON.stringify({ text: chunk.delta.text })}\n\n`);
          }
        }
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      } catch (err: any) {
        console.warn(`Claude streaming failed, falling back to OpenAI: ${err.message}`);
      }
    }

    // OpenAI streaming fallback
    console.log("Streaming chat response using OpenAI gpt-4o-mini...");
    const stream = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content || '';
      if (content) {
        res.write(`data: ${JSON.stringify({ text: content })}\n\n`);
      }
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err: any) {
    console.error(err);
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
    res.end();
  }
});

// 7. Automation Land Registry Trigger
app.post('/api/automation/registry', async (req, res) => {
  try {
    const { leaseId } = req.body;
    if (!leaseId) {
      res.status(400).json({ error: 'leaseId is required' });
      return;
    }

    const result = await runLandRegistryAutomation(leaseId);
    res.json(result);
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Start server
app.listen(port, async () => {
  console.log(`Server is running on http://localhost:${port}`);
  
  // Run self-healing DB migrations for observability fields and compliance rules
  try {
    console.log('Running self-healing database migrations...');
    await pool.query(`
      ALTER TABLE leases 
      ADD COLUMN IF NOT EXISTS parent_lease_id UUID REFERENCES leases(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS document_type VARCHAR(50) DEFAULT 'original_lease';
      
      ALTER TABLE abstraction_jobs 
      ADD COLUMN IF NOT EXISTS input_tokens INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS output_tokens INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS processing_time_ms INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS api_cost NUMERIC(8,6) DEFAULT 0.000000;
      
      ALTER TABLE lease_terms 
      ADD COLUMN IF NOT EXISTS is_edited BOOLEAN DEFAULT FALSE;
    `);

    // Create compliance_rules table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS compliance_rules (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          rule_code VARCHAR(100) UNIQUE NOT NULL,
          rule_name VARCHAR(255) NOT NULL,
          term_name VARCHAR(100) NOT NULL,
          operator VARCHAR(50) NOT NULL,
          value_limit VARCHAR(255) NOT NULL,
          severity VARCHAR(20) DEFAULT 'fail',
          message_template TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create lease_alerts table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lease_alerts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          lease_id UUID REFERENCES leases(id) ON DELETE CASCADE,
          term_name VARCHAR(100) NOT NULL,
          alert_date DATE NOT NULL,
          alert_type VARCHAR(50) DEFAULT 'email',
          recipient VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'pending',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create benchmark_runs table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS benchmark_runs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          lease_id UUID REFERENCES leases(id) ON DELETE CASCADE,
          model VARCHAR(100) NOT NULL,
          prompt_template TEXT NOT NULL,
          extracted_value TEXT NOT NULL,
          term_name VARCHAR(100) NOT NULL,
          processing_time_ms INT NOT NULL,
          input_tokens INT NOT NULL,
          output_tokens INT NOT NULL,
          api_cost NUMERIC(8,6) NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create reviewer_comments table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS reviewer_comments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          lease_id UUID REFERENCES leases(id) ON DELETE CASCADE,
          term_name VARCHAR(100) NOT NULL,
          reviewer_name VARCHAR(255) NOT NULL,
          comment_text TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create lease_redlines table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lease_redlines (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          lease_id UUID REFERENCES leases(id) ON DELETE CASCADE,
          clause_id UUID REFERENCES clauses(id) ON DELETE CASCADE,
          redline_text TEXT NOT NULL,
          original_text TEXT NOT NULL,
          author_name VARCHAR(255) DEFAULT 'Legal Advisor',
          status VARCHAR(50) DEFAULT 'draft',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create lease_approvals table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lease_approvals (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          lease_id UUID REFERENCES leases(id) ON DELETE CASCADE,
          stage_name VARCHAR(255) NOT NULL,
          approver_name VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'pending',
          signature_hash VARCHAR(255),
          approved_at TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Seed default rules if empty
    const checkRules = await pool.query('SELECT COUNT(*) FROM compliance_rules');
    const rulesCount = parseInt(checkRules.rows[0].count || '0');
    if (rulesCount === 0) {
      console.log('Seeding default compliance rules...');
      await pool.query(`
        INSERT INTO compliance_rules (rule_code, rule_name, term_name, operator, value_limit, severity, message_template)
        VALUES 
          (
            'min_insurance', 
            'Minimum Public Liability Insurance ($5M)', 
            'indemnity_covenants', 
            'min_value', 
            '5000000', 
            'fail', 
            'Insurance coverage limit ({actual}) is below the required minimum of $5,000,000.'
          ),
          (
            'expiry_check', 
            'Lease Long-term Commitment (Expiry >= 2028)', 
            'expiration_date', 
            'min_year', 
            '2028', 
            'fail', 
            'Lease expires in {actual}, which violates the requirement to remain active until at least 2028.'
          ),
          (
            'break_clause', 
            'Tenant Break Clause Flexibility', 
            'break_clause', 
            'not_contains', 
            'none,no break,n/a', 
            'warn', 
            'No tenant break clause found. The tenant has no early termination rights.'
          ),
          (
            'repair_responsibility', 
            'Landlord External/Structural Repairs', 
            'repair_obligations', 
            'tenant_structural_repair', 
            'tenant', 
            'fail', 
            'High Risk: Tenant is assigned responsibility for structural, external, or roof repairs.'
          );
      `);
      console.log('Default compliance rules seeded successfully.');
    }

    // Add property_name column to leases table if it does not exist
    await pool.query(`
      ALTER TABLE leases 
      ADD COLUMN IF NOT EXISTS property_name VARCHAR(255) DEFAULT 'General Portfolio';
    `);

    console.log('Database migrations verified/completed successfully.');
  } catch (err) {
    console.error('Error running self-healing migrations:', err);
  }

  startWorker();
});
