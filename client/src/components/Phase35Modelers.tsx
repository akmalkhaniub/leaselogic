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
// Feature 1: Utility-Scale Synchronous Condenser & STATCOM Substation
// =========================================================================
export function SynchronousCondenserView({ leaseId, apiBase }: ModelerProps) {
  const [siteAcres, setSiteAcres] = useState(16);
  const [siteRent, setSiteRent] = useState(46000);
  const [inertiaMvar, setInertiaMvar] = useState(350);
  const [mvarTariff, setMvarTariff] = useState(24500);
  const [dispatchPool, setDispatchPool] = useState(2400000);
  const [dispatchSharePct, setDispatchSharePct] = useState(15.0);
  const [gisBayFee, setGisBayFee] = useState(820000);
  const [flywheelReserve, setFlywheelReserve] = useState(480000);
  const [gisEscrow, setGisEscrow] = useState(270000);
  const [capRatePct, setCapRatePct] = useState(5.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/synchronous-condenser-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          station_site_acres: siteAcres,
          site_rent_per_acre_year_usd: siteRent,
          inertia_capacity_mvar: inertiaMvar,
          availability_tariff_per_mvar_year_usd: mvarTariff,
          reactive_dispatch_pool_usd: dispatchPool,
          landlord_dispatch_share_pct: dispatchSharePct,
          gis_bay_concession_annual_usd: gisBayFee,
          flywheel_stator_reserve_annual_usd: flywheelReserve,
          gis_acoustic_escrow_annual_usd: gisEscrow,
          syncon_cap_rate_pct: capRatePct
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
            ⚡ Utility-Scale Synchronous Condenser &amp; Grid-Forming STATCOM Substation
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Rotational flywheel inertia (MW-s), NERC IBR short-circuit fault stabilization, SF6-free GIS switchgear &amp; IEEE 2800 grid-forming escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run SynCon Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Station Site Acres</label><input type="number" style={inputStyle} value={siteAcres} onChange={(e) => setSiteAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Site Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Inertia Capacity (MVAR)</label><input type="number" style={inputStyle} value={inertiaMvar} onChange={(e) => setInertiaMvar(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Availability ($/MVAR/Yr)</label><input type="number" style={inputStyle} value={mvarTariff} onChange={(e) => setMvarTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>STATCOM Pool ($/Yr)</label><input type="number" style={inputStyle} value={dispatchPool} onChange={(e) => setDispatchPool(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Dispatch Share (%)</label><input type="number" step="0.5" style={inputStyle} value={dispatchSharePct} onChange={(e) => setDispatchSharePct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>GIS Bay Lease ($/Yr)</label><input type="number" style={inputStyle} value={gisBayFee} onChange={(e) => setGisBayFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Flywheel Reserve ($/Yr)</label><input type="number" style={inputStyle} value={flywheelReserve} onChange={(e) => setFlywheelReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>GIS/Acoustic Escrow ($/Yr)</label><input type="number" style={inputStyle} value={gisEscrow} onChange={(e) => setGisEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Substation Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Site: ${(data.annual_site_ground_rent_usd / 1e3).toFixed(0)}K · GIS: ${(data.gis_bay_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>INERTIA + STATCOM</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0369a1', marginTop: '4px' }}>${((data.annual_inertia_availability_usd + data.annual_reactive_dispatch_share_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.inertia_capacity_mvar} MVAR Grid-Forming</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SYNCON VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.syncon_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.syncon_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="NERC IBR Inertia, IEEE 2800 & SF6-Free GIS Audit" rows={data.syncon_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Direct Ocean Capture (DOC) Marine Alkalinity & Coastal CDR
// =========================================================================
export function DirectOceanCaptureView({ leaseId, apiBase }: ModelerProps) {
  const [coastalAcres, setCoastalAcres] = useState(32);
  const [siteRent, setSiteRent] = useState(39000);
  const [cdrTonnes, setCdrTonnes] = useState(120000);
  const [cdrRoyalty, setCdrRoyalty] = useState(26.0);
  const [coproductFee, setCoproductFee] = useState(1380000);
  const [tunnelEasement, setTunnelEasement] = useState(640000);
  const [membraneReserve, setMembraneReserve] = useState(490000);
  const [marineEscrow, setMarineEscrow] = useState(310000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/direct-ocean-capture-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coastal_site_acres: coastalAcres,
          site_rent_per_acre_year_usd: siteRent,
          annual_marine_cdr_tonnes: cdrTonnes,
          cdr_royalty_per_tonne_usd: cdrRoyalty,
          coproduct_offtake_concession_annual_usd: coproductFee,
          intake_tunnel_easement_annual_usd: tunnelEasement,
          electrodialysis_membrane_reserve_annual_usd: membraneReserve,
          marine_mrv_escrow_annual_usd: marineEscrow,
          doc_cap_rate_pct: capRatePct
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
            🌿 Direct Ocean Capture (DOC) Marine Alkalinity &amp; Coastal CDR Plant
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Bipolar electrodialysis seawater CO2 stripping, co-produced green H2 &amp; Mg(OH)2 alkalinity, intake tunnel easements &amp; NOAA marine MRV escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0e7490', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run DOC Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Coastal Site Acres</label><input type="number" style={inputStyle} value={coastalAcres} onChange={(e) => setCoastalAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Site Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Marine CDR (tCO2/Yr)</label><input type="number" style={inputStyle} value={cdrTonnes} onChange={(e) => setCdrTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CDR Royalty ($/tCO2)</label><input type="number" step="0.5" style={inputStyle} value={cdrRoyalty} onChange={(e) => setCdrRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>H2/Alkalinity Fee ($/Yr)</label><input type="number" style={inputStyle} value={coproductFee} onChange={(e) => setCoproductFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Intake Easement ($/Yr)</label><input type="number" style={inputStyle} value={tunnelEasement} onChange={(e) => setTunnelEasement(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Membrane Reserve ($/Yr)</label><input type="number" style={inputStyle} value={membraneReserve} onChange={(e) => setMembraneReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Marine MRV Escrow ($/Yr)</label><input type="number" style={inputStyle} value={marineEscrow} onChange={(e) => setMarineEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>DOC Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Site: ${(data.annual_coastal_ground_rent_usd / 1e6).toFixed(2)}M · Tunnel: ${(data.intake_tunnel_easement_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>MARINE CDR + H2</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0e7490', marginTop: '4px' }}>${((data.annual_marine_cdr_royalty_usd + data.coproduct_offtake_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_marine_cdr_tonnes.toLocaleString()} tCO2/yr Permanence</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>DOC PLANT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.doc_plant_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.doc_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="Electrodialysis DOC, NOAA Marine MRV & NPDES Outfall Audit" rows={data.doc_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Mass-Timber Cross-Laminated Timber (CLT) Robotic Megafactory
// =========================================================================
export function MassTimberCltFabView({ leaseId, apiBase }: ModelerProps) {
  const [factorySqft, setFactorySqft] = useState(340000);
  const [hallRent, setHallRent] = useState(24.5);
  const [cltM3, setCltM3] = useState(140000);
  const [royaltyM3, setRoyaltyM3] = useState(14.0);
  const [railYardFee, setRailYardFee] = useState(1120000);
  const [biomassFee, setBiomassFee] = useState(490000);
  const [dustEscrow, setDustEscrow] = useState(460000);
  const [cncReserve, setCncReserve] = useState(350000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/mass-timber-clt-fab-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          megafactory_sqft: factorySqft,
          hall_rent_per_sqft_year_usd: hallRent,
          annual_clt_cubic_meters: cltM3,
          royalty_per_m3_usd: royaltyM3,
          lumber_yard_rail_concession_annual_usd: railYardFee,
          biomass_cogen_concession_annual_usd: biomassFee,
          wood_dust_safety_escrow_annual_usd: dustEscrow,
          cnc_press_reserve_annual_usd: cncReserve,
          clt_cap_rate_pct: capRatePct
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
            🏙️ Mass-Timber Cross-Laminated Timber (CLT) Robotic Prefab Megafactory
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ANSI/APA PRG 320 tall-timber cassettes, 5-axis CNC milling hall, circular sawdust kiln co-gen &amp; NFPA 664 wood-dust deflagration escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#92400e', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run CLT Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Megafactory (SqFt)</label><input type="number" style={inputStyle} value={factorySqft} onChange={(e) => setFactorySqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hall Rent ($/SqFt/Yr)</label><input type="number" step="0.5" style={inputStyle} value={hallRent} onChange={(e) => setHallRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CLT Output (m3/Yr)</label><input type="number" style={inputStyle} value={cltM3} onChange={(e) => setCltM3(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CLT Royalty ($/m3)</label><input type="number" style={inputStyle} value={royaltyM3} onChange={(e) => setRoyaltyM3(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Rail &amp; Yard Fee ($/Yr)</label><input type="number" style={inputStyle} value={railYardFee} onChange={(e) => setRailYardFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biomass Co-Gen ($/Yr)</label><input type="number" style={inputStyle} value={biomassFee} onChange={(e) => setBiomassFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 664 Dust Escrow ($/Yr)</label><input type="number" style={inputStyle} value={dustEscrow} onChange={(e) => setDustEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CNC/Press Reserve ($/Yr)</label><input type="number" style={inputStyle} value={cncReserve} onChange={(e) => setCncReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CLT Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Hall: ${(data.annual_hall_lease_rent_usd / 1e6).toFixed(2)}M · Rail: ${(data.lumber_yard_rail_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CLT VOLUME + BIOMASS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#92400e', marginTop: '4px' }}>${((data.annual_clt_volume_royalty_usd + data.biomass_cogen_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_clt_cubic_meters.toLocaleString()} m3/yr Carbon-Negative</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CLT MEGAFACTORY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.clt_megafactory_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.clt_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ANSI/APA PRG 320, NFPA 664 & FSC Timber Audit" rows={data.clt_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Underground Autonomous Freight Tunnel & Micro-Hub Network
// =========================================================================
export function UndergroundFreightTunnelView({ leaseId, apiBase }: ModelerProps) {
  const [corridorMiles, setCorridorMiles] = useState(14.5);
  const [rowTariff, setRowTariff] = useState(195000);
  const [portalHubs, setPortalHubs] = useState(6);
  const [portalRent, setPortalRent] = useState(485000);
  const [palletTransits, setPalletTransits] = useState(2600000);
  const [palletTariff, setPalletTariff] = useState(2.15);
  const [conduitFee, setConduitFee] = useState(890000);
  const [tunnelEscrow, setTunnelEscrow] = useState(680000);
  const [guidewayReserve, setGuidewayReserve] = useState(430000);
  const [capRatePct, setCapRatePct] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/underground-freight-tunnel-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tunnel_corridor_miles: corridorMiles,
          row_tariff_per_mile_year_usd: rowTariff,
          portal_hubs_count: portalHubs,
          annual_portal_rent_usd: portalRent,
          annual_pallet_transits: palletTransits,
          tariff_per_pallet_usd: palletTariff,
          tunnel_conduit_concession_annual_usd: conduitFee,
          tunnel_safety_lining_escrow_annual_usd: tunnelEscrow,
          guideway_lift_reserve_annual_usd: guidewayReserve,
          tunnel_cap_rate_pct: capRatePct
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
            🚄 Underground Autonomous Freight Tunnel &amp; Hyper-Logistics Micro-Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Subsurface ROW easements, automated electric-bogie pallet throughput, urban vertical-lift portals, co-located fiber ducts &amp; NFPA 502 escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Tunnel Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Corridor Length (Miles)</label><input type="number" step="0.5" style={inputStyle} value={corridorMiles} onChange={(e) => setCorridorMiles(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ROW Tariff ($/Mile/Yr)</label><input type="number" style={inputStyle} value={rowTariff} onChange={(e) => setRowTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Urban Portal Hubs</label><input type="number" style={inputStyle} value={portalHubs} onChange={(e) => setPortalHubs(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Portal Rent ($/Hub/Yr)</label><input type="number" style={inputStyle} value={portalRent} onChange={(e) => setPortalRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Pallet Transits</label><input type="number" style={inputStyle} value={palletTransits} onChange={(e) => setPalletTransits(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tariff ($/Pallet)</label><input type="number" step="0.05" style={inputStyle} value={palletTariff} onChange={(e) => setPalletTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fiber/Utility Ducts ($/Yr)</label><input type="number" style={inputStyle} value={conduitFee} onChange={(e) => setConduitFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 502 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={tunnelEscrow} onChange={(e) => setTunnelEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Guideway Reserve ($/Yr)</label><input type="number" style={inputStyle} value={guidewayReserve} onChange={(e) => setGuidewayReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tunnel Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>ROW: ${(data.annual_tunnel_row_rent_usd / 1e6).toFixed(2)}M · Portals: ${(data.annual_portal_hub_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>PALLETS + UTILITY DUCTS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#334155', marginTop: '4px' }}>${((data.annual_pallet_throughput_usd + data.tunnel_conduit_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_pallet_transits / 1e6).toFixed(2)}M Zero-Emission Pallets</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>FREIGHT TUNNEL VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.freight_tunnel_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.tunnel_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="NFPA 502 Tunnel Safety, Guideway & Utility Duct Audit" rows={data.tunnel_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Neural-Interface & Medical Photonics Micro-Implant Foundry
// =========================================================================
export function NeuralImplantFoundryView({ leaseId, apiBase }: ModelerProps) {
  const [suiteSqft, setSuiteSqft] = useState(62000);
  const [suiteRent, setSuiteRent] = useState(138.0);
  const [implantUnits, setImplantUnits] = useState(85000);
  const [implantRoyalty, setImplantRoyalty] = useState(34.0);
  const [sterilizationFee, setSterilizationFee] = useState(1460000);
  const [metrologyFee, setMetrologyFee] = useState(740000);
  const [validationEscrow, setValidationEscrow] = useState(520000);
  const [sputterReserve, setSputterReserve] = useState(370000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/neural-implant-foundry-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cleanroom_suite_sqft: suiteSqft,
          suite_rent_per_sqft_year_usd: suiteRent,
          annual_implant_units: implantUnits,
          royalty_per_implant_usd: implantRoyalty,
          sterilization_lab_concession_annual_usd: sterilizationFee,
          metrology_wing_concession_annual_usd: metrologyFee,
          iso13485_validation_escrow_annual_usd: validationEscrow,
          sterilization_sputter_reserve_annual_usd: sputterReserve,
          implant_foundry_cap_rate_pct: capRatePct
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
            🧠 Neural-Interface &amp; Medical Photonics ISO-4 Micro-Implant Foundry
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            FDA Class III / ISO 13485 thin-film MEMS suites, implantable device royalties, EtO/X-Ray sterilization lab &amp; MIL-STD-883 hermetic metrology.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#6d28d9', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Implant Foundry'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>ISO-4 Suite (SqFt)</label><input type="number" style={inputStyle} value={suiteSqft} onChange={(e) => setSuiteSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Suite Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={suiteRent} onChange={(e) => setSuiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Implant Units/Yr</label><input type="number" style={inputStyle} value={implantUnits} onChange={(e) => setImplantUnits(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Implant)</label><input type="number" style={inputStyle} value={implantRoyalty} onChange={(e) => setImplantRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Sterilization Lab ($/Yr)</label><input type="number" style={inputStyle} value={sterilizationFee} onChange={(e) => setSterilizationFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hermetic Metrology ($/Yr)</label><input type="number" style={inputStyle} value={metrologyFee} onChange={(e) => setMetrologyFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ISO 13485 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={validationEscrow} onChange={(e) => setValidationEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>EtO/Sputter Reserve ($/Yr)</label><input type="number" style={inputStyle} value={sputterReserve} onChange={(e) => setSputterReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Foundry Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>ISO-4: ${(data.annual_cleanroom_suite_rent_usd / 1e6).toFixed(2)}M · Metrology: ${(data.metrology_wing_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>IMPLANTS + STERILIZATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#6d28d9', marginTop: '4px' }}>${((data.annual_implant_unit_royalties_usd + data.sterilization_lab_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_implant_units.toLocaleString()} Class III Units/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>IMPLANT FOUNDRY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.implant_foundry_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.implant_foundry_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FDA 21 CFR Part 820, ISO 13485 & MIL-STD-883 Hermetic Audit" rows={data.implant_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
