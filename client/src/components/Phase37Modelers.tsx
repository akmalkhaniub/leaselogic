'use client';

import React, { useEffect, useState } from 'react';

interface ModelerProps {
  leaseId: string;
  apiBase: string;
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid rgba(15, 23, 42, 0.08)',
  borderRadius: '10px',
  padding: '16px',
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
};

const kpiGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: '14px'
};

const inputPanelStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
  gap: '14px',
  background: '#f8fafc',
  padding: '16px',
  borderRadius: '8px',
  border: '1px solid rgba(15, 23, 42, 0.06)'
};

const labelStyle: React.CSSProperties = {
  fontSize: '0.75rem',
  fontWeight: 700,
  color: 'var(--text-muted)',
  display: 'block',
  marginBottom: '4px'
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid rgba(15, 23, 42, 0.14)',
  borderRadius: '6px',
  padding: '8px 10px',
  fontSize: '0.85rem',
  background: '#ffffff',
  color: 'var(--foreground)'
};

function AuditTable({
  title,
  rows
}: {
  title: string;
  rows: Array<{ metric: string; status: string; standard: string; finding: string }>;
}) {
  return (
    <div style={cardStyle}>
      <h4 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--foreground)' }}>
        {title}
      </h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid rgba(15,23,42,0.08)', textAlign: 'left', color: 'var(--text-muted)' }}>
            <th style={{ padding: '8px 10px' }}>Engineering / Regulatory Dimension</th>
            <th style={{ padding: '8px 10px' }}>Status</th>
            <th style={{ padding: '8px 10px' }}>Standard</th>
            <th style={{ padding: '8px 10px' }}>Underwriting Verification</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item, idx) => {
            const passed = item.status.startsWith('PASS');
            return (
              <tr key={idx} style={{ borderBottom: '1px solid rgba(15,23,42,0.06)' }}>
                <td style={{ padding: '10px', fontWeight: 600, color: 'var(--foreground)' }}>{item.metric}</td>
                <td style={{ padding: '10px' }}>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '3px 8px',
                      borderRadius: '12px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      background: passed ? '#dcfce7' : '#fef3c7',
                      color: passed ? '#15803d' : '#b45309'
                    }}
                  >
                    {item.status.replace(/_/g, ' ')}
                  </span>
                </td>
                <td style={{ padding: '10px', color: 'var(--text-muted)' }}>{item.standard}</td>
                <td style={{ padding: '10px', color: 'var(--foreground)' }}>{item.finding}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// =========================================================================
// Feature 1: Utility-Scale Vanadium Redox Flow Battery (VRFB) Campus
// =========================================================================
export function VrfbFlowBatteryView({ leaseId, apiBase }: ModelerProps) {
  const [siteAcres, setSiteAcres] = useState(26);
  const [siteRent, setSiteRent] = useState(32000);
  const [capacityMw, setCapacityMw] = useState(200);
  const [tollingRate, setTollingRate] = useState(10.25);
  const [electrolyteMwh, setElectrolyteMwh] = useState(1600);
  const [electrolyteLease, setElectrolyteLease] = useState(1450);
  const [ancillaryPool, setAncillaryPool] = useState(2600000);
  const [ancillarySharePct, setAncillarySharePct] = useState(15.0);
  const [membraneReserve, setMembraneReserve] = useState(620000);
  const [acidEscrow, setAcidEscrow] = useState(340000);
  const [capRatePct, setCapRatePct] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/vrfb-flow-battery-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vrfb_site_acres: siteAcres,
          site_rent_per_acre_year_usd: siteRent,
          vrfb_capacity_mw: capacityMw,
          tolling_rate_per_kw_month_usd: tollingRate,
          electrolyte_mwh_volume: electrolyteMwh,
          electrolyte_lease_per_mwh_year_usd: electrolyteLease,
          ancillary_ramp_pool_usd: ancillaryPool,
          landlord_ancillary_share_pct: ancillarySharePct,
          membrane_pump_reserve_annual_usd: membraneReserve,
          acid_containment_escrow_annual_usd: acidEscrow,
          vrfb_cap_rate_pct: capRatePct
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ⚡ Utility-Scale Vanadium Redox Flow Battery (VRFB) Electrolyte-Lease Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            8-hour non-flammable aqueous VRFB tolling, V2O5 vanadium electrolyte mineral leasing, EPA SPCC acid containment &amp; 25-year infinite cycling.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run VRFB Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Site Acres</label><input type="number" style={inputStyle} value={siteAcres} onChange={(e) => setSiteAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Site Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>VRFB Capacity (MW)</label><input type="number" style={inputStyle} value={capacityMw} onChange={(e) => setCapacityMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tolling ($/kW/Mo)</label><input type="number" step="0.25" style={inputStyle} value={tollingRate} onChange={(e) => setTollingRate(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Electrolyte (MWh)</label><input type="number" style={inputStyle} value={electrolyteMwh} onChange={(e) => setElectrolyteMwh(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mineral Lease ($/MWh)</label><input type="number" style={inputStyle} value={electrolyteLease} onChange={(e) => setElectrolyteLease(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ancillary Pool ($/Yr)</label><input type="number" style={inputStyle} value={ancillaryPool} onChange={(e) => setAncillaryPool(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ancillary Share (%)</label><input type="number" step="0.5" style={inputStyle} value={ancillarySharePct} onChange={(e) => setAncillarySharePct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Membrane Reserve ($/Yr)</label><input type="number" style={inputStyle} value={membraneReserve} onChange={(e) => setMembraneReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Acid Escrow ($/Yr)</label><input type="number" style={inputStyle} value={acidEscrow} onChange={(e) => setAcidEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>VRFB Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Site: ${(data.annual_site_ground_rent_usd / 1e3).toFixed(0)}K · V2O5 Lease: ${(data.annual_electrolyte_lease_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>8-HR VRFB TOLLING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>${(data.annual_capacity_tolling_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.vrfb_capacity_mw} MW / {data.electrolyte_mwh_volume.toLocaleString()} MWh</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>VRFB CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.vrfb_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.vrfb_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="VRFB Electrolyte Mineral Lease & EPA SPCC Audit" rows={data.vrfb_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Offshore Floating Solar (FPV) & Reservoir Anchor Pier
// =========================================================================
export function FloatingSolarPierView({ leaseId, apiBase }: ModelerProps) {
  const [hubAcres, setHubAcres] = useState(18);
  const [hubRent, setHubRent] = useState(34000);
  const [fpvMw, setFpvMw] = useState(250);
  const [waterRightsMw, setWaterRightsMw] = useState(14500);
  const [genMwh, setGenMwh] = useState(440000);
  const [ppaRate, setPpaRate] = useState(68.0);
  const [ppaRoyaltyPct, setPpaRoyaltyPct] = useState(5.0);
  const [evapCredit, setEvapCredit] = useState(580000);
  const [mooringReserve, setMooringReserve] = useState(360000);
  const [cableEscrow, setCableEscrow] = useState(240000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/floating-solar-pier-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shore_hub_acres: hubAcres,
          hub_rent_per_acre_year_usd: hubRent,
          fpv_capacity_mwdc: fpvMw,
          water_rights_per_mw_year_usd: waterRightsMw,
          annual_fpv_generation_mwh: genMwh,
          ppa_rate_per_mwh_usd: ppaRate,
          landlord_ppa_royalty_pct: ppaRoyaltyPct,
          evaporation_credit_concession_annual_usd: evapCredit,
          mooring_pontoon_reserve_annual_usd: mooringReserve,
          subsea_cable_escrow_annual_usd: cableEscrow,
          fpv_cap_rate_pct: capRatePct
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🌊 Offshore Floating Solar (FPV) &amp; Reservoir Anchor Pier
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            DNV-RP-0584 floating PV surface water-rights, cooling-boosted PPA royalties, reservoir evaporation-savings credits &amp; subsea cable escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0e7490', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run FPV Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Shore Hub Acres</label><input type="number" style={inputStyle} value={hubAcres} onChange={(e) => setHubAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hub Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={hubRent} onChange={(e) => setHubRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>FPV Capacity (MWdc)</label><input type="number" style={inputStyle} value={fpvMw} onChange={(e) => setFpvMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Water Rights ($/MW)</label><input type="number" style={inputStyle} value={waterRightsMw} onChange={(e) => setWaterRightsMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Generation (MWh/Yr)</label><input type="number" style={inputStyle} value={genMwh} onChange={(e) => setGenMwh(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>PPA Rate ($/MWh)</label><input type="number" style={inputStyle} value={ppaRate} onChange={(e) => setPpaRate(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>PPA Royalty (%)</label><input type="number" step="0.5" style={inputStyle} value={ppaRoyaltyPct} onChange={(e) => setPpaRoyaltyPct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Evap Credits ($/Yr)</label><input type="number" style={inputStyle} value={evapCredit} onChange={(e) => setEvapCredit(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mooring Reserve ($/Yr)</label><input type="number" style={inputStyle} value={mooringReserve} onChange={(e) => setMooringReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cable Escrow ($/Yr)</label><input type="number" style={inputStyle} value={cableEscrow} onChange={(e) => setCableEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>FPV Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Pier: ${(data.annual_shore_hub_rent_usd / 1e3).toFixed(0)}K · Evap: ${(data.evaporation_credit_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>WATER RIGHTS + PPA</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0e7490', marginTop: '4px' }}>${((data.annual_water_rights_rent_usd + data.annual_ppa_royalty_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.fpv_capacity_mwdc} MWdc Reservoir Array</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>FPV PIER VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.fpv_pier_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.fpv_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="DNV-RP-0584 Mooring, Evaporation Credits & IEC 62930 Audit" rows={data.fpv_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Viral-Vector & Gene-Editing (CRISPR/AAV) Bioprocessing Campus
// =========================================================================
export function GeneEditingAavCampusView({ leaseId, apiBase }: ModelerProps) {
  const [suiteSqft, setSuiteSqft] = useState(68000);
  const [suiteRent, setSuiteRent] = useState(142.0);
  const [cgmpBatches, setCgmpBatches] = useState(240);
  const [batchRoyalty, setBatchRoyalty] = useState(16500);
  const [qcSqft, setQcSqft] = useState(24000);
  const [qcRent, setQcRent] = useState(95.0);
  const [wfiFee, setWfiFee] = useState(840000);
  const [killtankEscrow, setKilltankEscrow] = useState(580000);
  const [wfiReserve, setWfiReserve] = useState(410000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/gene-editing-aav-campus-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vector_suite_sqft: suiteSqft,
          suite_rent_per_sqft_year_usd: suiteRent,
          annual_cgmp_batches: cgmpBatches,
          royalty_per_batch_usd: batchRoyalty,
          qc_plasmid_wing_sqft: qcSqft,
          qc_rent_per_sqft_year_usd: qcRent,
          wfi_utility_concession_annual_usd: wfiFee,
          bsl2_killtank_escrow_annual_usd: killtankEscrow,
          wfi_requal_reserve_annual_usd: wfiReserve,
          aav_cap_rate_pct: capRatePct
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🧬 Viral-Vector &amp; Gene-Editing (CRISPR/AAV) Bioprocessing Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            BSL-2+ single-use AAV/lentiviral bioreactor suites, cGMP batch-release royalties, plasmid QC wing, USP WFI loop &amp; thermal kill-tank escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run AAV Campus'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>BSL-2+ Suite (SqFt)</label><input type="number" style={inputStyle} value={suiteSqft} onChange={(e) => setSuiteSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Suite Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={suiteRent} onChange={(e) => setSuiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>cGMP Batches/Yr</label><input type="number" style={inputStyle} value={cgmpBatches} onChange={(e) => setCgmpBatches(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Batch Royalty ($/Batch)</label><input type="number" style={inputStyle} value={batchRoyalty} onChange={(e) => setBatchRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plasmid/QC Wing (SqFt)</label><input type="number" style={inputStyle} value={qcSqft} onChange={(e) => setQcSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>QC Wing Rent ($/SqFt)</label><input type="number" style={inputStyle} value={qcRent} onChange={(e) => setQcRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>WFI Utility Fee ($/Yr)</label><input type="number" style={inputStyle} value={wfiFee} onChange={(e) => setWfiFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Kill-Tank Escrow ($/Yr)</label><input type="number" style={inputStyle} value={killtankEscrow} onChange={(e) => setKilltankEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>WFI Requal Reserve ($/Yr)</label><input type="number" style={inputStyle} value={wfiReserve} onChange={(e) => setWfiReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>AAV Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>BSL-2+: ${(data.annual_vector_suite_rent_usd / 1e6).toFixed(2)}M · QC: ${(data.annual_qc_plasmid_wing_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BATCHES + WFI UTILITY</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>${((data.annual_batch_release_royalties_usd + data.wfi_utility_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_cgmp_batches} Commercial Batches/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>AAV CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.aav_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.aav_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FDA cGMP BSL-2+, USP WFI & Plasmid QC Audit" rows={data.aav_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Cryogenic Liquid-Hydrogen (LH2) Airport Fueling Farm
// =========================================================================
export function Lh2AirportFuelFarmView({ leaseId, apiBase }: ModelerProps) {
  const [farmAcres, setFarmAcres] = useState(22);
  const [farmRent, setFarmRent] = useState(58000);
  const [lh2Kg, setLh2Kg] = useState(18000000);
  const [flowageFee, setFlowageFee] = useState(0.24);
  const [hydrantBays, setHydrantBays] = useState(12);
  const [bayLicense, setBayLicense] = useState(165000);
  const [bogGpuFee, setBogGpuFee] = useState(760000);
  const [nfpa2Escrow, setNfpa2Escrow] = useState(470000);
  const [sphereReserve, setSphereReserve] = useState(350000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/lh2-airport-fuel-farm-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fuel_farm_acres: farmAcres,
          farm_rent_per_acre_year_usd: farmRent,
          annual_lh2_throughput_kg: lh2Kg,
          flowage_fee_per_kg_usd: flowageFee,
          lh2_hydrant_bays: hydrantBays,
          annual_bay_license_usd: bayLicense,
          bog_gpu_concession_annual_usd: bogGpuFee,
          nfpa2_lh2_escrow_annual_usd: nfpa2Escrow,
          cryo_sphere_reserve_annual_usd: sphereReserve,
          lh2_airport_cap_rate_pct: capRatePct
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ✈️ Cryogenic Liquid-Hydrogen (LH2) Airport Fueling Farm
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Airside -253°C spherical LH2 tank farm, aviation flowage tariffs, automated hydrant bays, BOG-to-GPU apron power &amp; NFPA 2 escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run LH2 Farm'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Airside Farm Acres</label><input type="number" style={inputStyle} value={farmAcres} onChange={(e) => setFarmAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Farm Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={farmRent} onChange={(e) => setFarmRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LH2 Throughput (kg/Yr)</label><input type="number" style={inputStyle} value={lh2Kg} onChange={(e) => setLh2Kg(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Flowage Fee ($/kg)</label><input type="number" step="0.02" style={inputStyle} value={flowageFee} onChange={(e) => setFlowageFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LH2 Hydrant Bays</label><input type="number" style={inputStyle} value={hydrantBays} onChange={(e) => setHydrantBays(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bay License ($/Bay/Yr)</label><input type="number" style={inputStyle} value={bayLicense} onChange={(e) => setBayLicense(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>BOG-to-GPU Fee ($/Yr)</label><input type="number" style={inputStyle} value={bogGpuFee} onChange={(e) => setBogGpuFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 2 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={nfpa2Escrow} onChange={(e) => setNfpa2Escrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cryo Sphere Reserve ($/Yr)</label><input type="number" style={inputStyle} value={sphereReserve} onChange={(e) => setSphereReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Farm Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Farm: ${(data.annual_fuel_farm_rent_usd / 1e6).toFixed(2)}M · BOG GPU: ${(data.bog_gpu_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>LH2 FLOWAGE + BAYS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0369a1', marginTop: '4px' }}>${((data.annual_lh2_flowage_usd + data.annual_hydrant_bay_licenses_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_lh2_throughput_kg / 1e6).toFixed(1)}M kg/yr · {data.lh2_hydrant_bays} Bays</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>LH2 FARM VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.lh2_fuel_farm_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.lh2_airport_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="NFPA 2 Airside LH2, ASME Cryo-Sphere & BOG Recovery Audit" rows={data.lh2_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Automated E-Waste Precious-Metal Urban Mining & ITAD Refinery
// =========================================================================
export function EwasteUrbanMiningView({ leaseId, apiBase }: ModelerProps) {
  const [hallSqft, setHallSqft] = useState(165000);
  const [hallRent, setHallRent] = useState(31.0);
  const [ewasteMt, setEwasteMt] = useState(48000);
  const [royaltyMt, setRoyaltyMt] = useState(62.0);
  const [itadVaultFee, setItadVaultFee] = useState(1340000);
  const [assayFee, setAssayFee] = useState(890000);
  const [r2v3Escrow, setR2v3Escrow] = useState(460000);
  const [custodyReserve, setCustodyReserve] = useState(310000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/ewaste-urban-mining-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refinery_hall_sqft: hallSqft,
          hall_rent_per_sqft_year_usd: hallRent,
          annual_ewaste_metric_tons: ewasteMt,
          royalty_per_mt_usd: royaltyMt,
          itad_security_vault_concession_annual_usd: itadVaultFee,
          precious_metal_assay_concession_annual_usd: assayFee,
          r2v3_scrubber_escrow_annual_usd: r2v3Escrow,
          itad_custody_reserve_annual_usd: custodyReserve,
          ewaste_cap_rate_pct: capRatePct
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🏭 Automated E-Waste Precious-Metal Urban Mining &amp; ITAD Refinery
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Hyperscale AI server decommissioning, NIST 800-88 cryptographic drive shredding, gold/palladium/copper PCB recovery &amp; R2v3 scrubber escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#b45309', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Urban Mining'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Refinery Hall (SqFt)</label><input type="number" style={inputStyle} value={hallSqft} onChange={(e) => setHallSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hall Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={hallRent} onChange={(e) => setHallRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>E-Waste Processed (MT)</label><input type="number" style={inputStyle} value={ewasteMt} onChange={(e) => setEwasteMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/MT)</label><input type="number" style={inputStyle} value={royaltyMt} onChange={(e) => setRoyaltyMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ITAD Vault Fee ($/Yr)</label><input type="number" style={inputStyle} value={itadVaultFee} onChange={(e) => setItadVaultFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bullion Assay ($/Yr)</label><input type="number" style={inputStyle} value={assayFee} onChange={(e) => setAssayFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>R2v3 Scrubber ($/Yr)</label><input type="number" style={inputStyle} value={r2v3Escrow} onChange={(e) => setR2v3Escrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ITAD Custody ($/Yr)</label><input type="number" style={inputStyle} value={custodyReserve} onChange={(e) => setCustodyReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Refinery Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Hall: ${(data.annual_refinery_hall_rent_usd / 1e6).toFixed(2)}M · Assay: ${(data.precious_metal_assay_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>PCB ROYALTY + ITAD VAULT</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>${((data.annual_ewaste_tonnage_royalty_usd + data.itad_security_vault_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_ewaste_metric_tons.toLocaleString()} MT/yr AI Server PCBs</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>URBAN MINING VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.ewaste_refinery_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.ewaste_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="NIST SP 800-88 ITAD, R2v3 & Precious-Metal Recovery Audit" rows={data.ewaste_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
