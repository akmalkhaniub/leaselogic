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
// Feature 1: HTS Superconducting Urban Power Cable & Cryo Corridor
// =========================================================================
export function HtsPowerCorridorView({ leaseId, apiBase }: ModelerProps) {
  const [corridorMiles, setCorridorMiles] = useState(16.0);
  const [conduitRent, setConduitRent] = useState(185000);
  const [htsMva, setHtsMva] = useState(1200);
  const [mvaTariff, setMvaTariff] = useState(2450);
  const [fclBonus, setFclBonus] = useState(1480000);
  const [cryoStations, setCryoStations] = useState(4);
  const [stationLease, setStationLease] = useState(320000);
  const [cryoReserve, setCryoReserve] = useState(860000);
  const [quenchEscrow, setQuenchEscrow] = useState(520000);
  const [capRatePct, setCapRatePct] = useState(5.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/hts-power-corridor-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          corridor_miles: corridorMiles,
          conduit_rent_per_mile_year_usd: conduitRent,
          hts_capacity_mva: htsMva,
          capacity_tariff_per_mva_month_usd: mvaTariff,
          fcl_reliability_concession_annual_usd: fclBonus,
          cryo_stations_count: cryoStations,
          annual_station_lease_usd: stationLease,
          cryostat_cooler_reserve_annual_usd: cryoReserve,
          quench_protection_escrow_annual_usd: quenchEscrow,
          hts_cap_rate_pct: capRatePct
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
            ⚡ High-Temperature Superconducting (HTS) Urban Power Corridor
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            -196°C REBCO superconducting ampacity wheeling, SFCL fault-current-limiting protection, closed-loop LN2 cryo-stations &amp; quench escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run HTS Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Corridor (Miles)</label><input type="number" step="0.5" style={inputStyle} value={corridorMiles} onChange={(e) => setCorridorMiles(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Conduit Rent ($/Mi/Yr)</label><input type="number" style={inputStyle} value={conduitRent} onChange={(e) => setConduitRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>HTS Capacity (MVA)</label><input type="number" style={inputStyle} value={htsMva} onChange={(e) => setHtsMva(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tariff ($/MVA/Mo)</label><input type="number" style={inputStyle} value={mvaTariff} onChange={(e) => setMvaTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>SFCL Bonus ($/Yr)</label><input type="number" style={inputStyle} value={fclBonus} onChange={(e) => setFclBonus(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LN2 Cryo Stations</label><input type="number" style={inputStyle} value={cryoStations} onChange={(e) => setCryoStations(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Station Lease ($/Yr)</label><input type="number" style={inputStyle} value={stationLease} onChange={(e) => setStationLease(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cryocooler Reserve ($/Yr)</label><input type="number" style={inputStyle} value={cryoReserve} onChange={(e) => setCryoReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Quench Escrow ($/Yr)</label><input type="number" style={inputStyle} value={quenchEscrow} onChange={(e) => setQuenchEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>HTS Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Conduit: ${(data.annual_conduit_row_rent_usd / 1e6).toFixed(2)}M · Cryo: ${(data.annual_cryo_station_leases_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>HTS WHEELING + SFCL</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0369a1', marginTop: '4px' }}>${((data.annual_hts_capacity_tariff_usd + data.fcl_reliability_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.hts_capacity_mva.toLocaleString()} MVA Zero-EMF Corridor</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>HTS CORRIDOR VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.hts_corridor_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.hts_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="REBCO Superconducting Ampacity, SFCL & LN2 Cryostat Audit" rows={data.hts_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Biogenic CO2 & Green e-Methanol Synthesis Campus
// =========================================================================
export function EmethanolSynthesisPlantView({ leaseId, apiBase }: ModelerProps) {
  const [plantAcres, setPlantAcres] = useState(52);
  const [siteRent, setSiteRent] = useState(33000);
  const [emethanolMt, setEmethanolMt] = useState(220000);
  const [royaltyMt, setRoyaltyMt] = useState(21.5);
  const [feedstockFee, setFeedstockFee] = useState(1240000);
  const [rackFee, setRackFee] = useState(890000);
  const [catalystReserve, setCatalystReserve] = useState(490000);
  const [nfpa30Escrow, setNfpa30Escrow] = useState(330000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/emethanol-synthesis-plant-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plant_site_acres: plantAcres,
          site_rent_per_acre_year_usd: siteRent,
          annual_emethanol_mt: emethanolMt,
          royalty_per_mt_usd: royaltyMt,
          feedstock_pipeline_concession_annual_usd: feedstockFee,
          loading_rack_concession_annual_usd: rackFee,
          catalyst_distillation_reserve_annual_usd: catalystReserve,
          nfpa30_methanol_escrow_annual_usd: nfpa30Escrow,
          emethanol_cap_rate_pct: capRatePct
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
            🔥 Biogenic CO2 &amp; Green e-Methanol Synthesis Plant
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ISCC EU RFNBO e-methanol tonnage royalties, CO2/H2 feedstock headers, ambient tank farm &amp; NFPA 30 alcohol-resistant foam escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run e-Methanol Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Plant Site Acres</label><input type="number" style={inputStyle} value={plantAcres} onChange={(e) => setPlantAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Site Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>e-Methanol (MT/Yr)</label><input type="number" style={inputStyle} value={emethanolMt} onChange={(e) => setEmethanolMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/MT)</label><input type="number" step="0.5" style={inputStyle} value={royaltyMt} onChange={(e) => setRoyaltyMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CO2/H2 Pipeline ($/Yr)</label><input type="number" style={inputStyle} value={feedstockFee} onChange={(e) => setFeedstockFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Loading Rack ($/Yr)</label><input type="number" style={inputStyle} value={rackFee} onChange={(e) => setRackFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Catalyst Reserve ($/Yr)</label><input type="number" style={inputStyle} value={catalystReserve} onChange={(e) => setCatalystReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 30 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={nfpa30Escrow} onChange={(e) => setNfpa30Escrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plant Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Site: ${(data.annual_plant_ground_rent_usd / 1e6).toFixed(2)}M · Rack: ${(data.loading_rack_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>E-METHANOL + PIPELINE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>${((data.annual_emethanol_royalty_usd + data.feedstock_pipeline_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_emethanol_mt.toLocaleString()} MT/yr RFNBO Grade</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>PLANT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.emethanol_plant_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.emethanol_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ISCC EU RFNBO, NFPA 30 & Catalyst Turnaround Audit" rows={data.emethanol_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Silicon Photonics & Co-Packaged Optics (CPO) Fab
// =========================================================================
export function SiliconPhotonicsFabView({ leaseId, apiBase }: ModelerProps) {
  const [fabSqft, setFabSqft] = useState(84000);
  const [fabRent, setFabRent] = useState(132.0);
  const [cpoModules, setCpoModules] = useState(1800000);
  const [moduleRoyalty, setModuleRoyalty] = useState(2.65);
  const [inpSqft, setInpSqft] = useState(28000);
  const [inpRent, setInpRent] = useState(110.0);
  const [testSuiteFee, setTestSuiteFee] = useState(1150000);
  const [mocvdEscrow, setMocvdEscrow] = useState(640000);
  const [vceReserve, setVceReserve] = useState(480000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/silicon-photonics-fab-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photonics_fab_sqft: fabSqft,
          fab_rent_per_sqft_year_usd: fabRent,
          annual_cpo_modules: cpoModules,
          royalty_per_module_usd: moduleRoyalty,
          inp_annex_sqft: inpSqft,
          annex_rent_per_sqft_year_usd: inpRent,
          optical_test_concession_annual_usd: testSuiteFee,
          mocvd_gas_escrow_annual_usd: mocvdEscrow,
          vce_upw_reserve_annual_usd: vceReserve,
          photonics_cap_rate_pct: capRatePct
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
            💡 Silicon Photonics &amp; Co-Packaged Optics (CPO) Optical Interconnect Fab
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ISO-3/4 photonics lithography, 1.6T/3.2T CPO AI optical engine royalties, InP laser epitaxy annex &amp; NFPA 318 MOCVD gas escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Photonics Fab'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Photonics Fab (SqFt)</label><input type="number" style={inputStyle} value={fabSqft} onChange={(e) => setFabSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fab Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={fabRent} onChange={(e) => setFabRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CPO Modules/Yr</label><input type="number" style={inputStyle} value={cpoModules} onChange={(e) => setCpoModules(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Module)</label><input type="number" step="0.05" style={inputStyle} value={moduleRoyalty} onChange={(e) => setModuleRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>InP Annex (SqFt)</label><input type="number" style={inputStyle} value={inpSqft} onChange={(e) => setInpSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annex Rent ($/SqFt)</label><input type="number" style={inputStyle} value={inpRent} onChange={(e) => setInpRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Optical Test Suite ($/Yr)</label><input type="number" style={inputStyle} value={testSuiteFee} onChange={(e) => setTestSuiteFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>MOCVD Escrow ($/Yr)</label><input type="number" style={inputStyle} value={mocvdEscrow} onChange={(e) => setMocvdEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>VC-E/UPW Reserve ($/Yr)</label><input type="number" style={inputStyle} value={vceReserve} onChange={(e) => setVceReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fab Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Fab: ${(data.annual_photonics_fab_rent_usd / 1e6).toFixed(2)}M · InP: ${(data.annual_inp_annex_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CPO ROYALTIES + TEST</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>${((data.annual_cpo_module_royalties_usd + data.optical_test_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_cpo_modules / 1e6).toFixed(2)}M Optical Engines/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>PHOTONICS FAB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.photonics_fab_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.photonics_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ISO-3/4 Silicon Photonics, VC-E & MOCVD Safety Audit" rows={data.photonics_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Autonomous Battery-Electric Heavy-Haul Rail Charging Depot
// =========================================================================
export function BatteryLocomotiveDepotView({ leaseId, apiBase }: ModelerProps) {
  const [yardAcres, setYardAcres] = useState(56);
  const [yardRent, setYardRent] = useState(29000);
  const [locoCharges, setLocoCharges] = useState(18500);
  const [chargeFee, setChargeFee] = useState(310.0);
  const [tenderBays, setTenderBays] = useState(10);
  const [bayLease, setBayLease] = useState(175000);
  const [regenBessFee, setRegenBessFee] = useState(880000);
  const [catenaryReserve, setCatenaryReserve] = useState(460000);
  const [bessEscrow, setBessEscrow] = useState(340000);
  const [capRatePct, setCapRatePct] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/battery-locomotive-depot-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          depot_yard_acres: yardAcres,
          yard_rent_per_acre_year_usd: yardRent,
          annual_locomotive_charges: locoCharges,
          charge_swap_fee_usd: chargeFee,
          tender_maintenance_bays: tenderBays,
          annual_bay_lease_usd: bayLease,
          regen_bess_concession_annual_usd: regenBessFee,
          catenary_track_reserve_annual_usd: catenaryReserve,
          locomotive_bess_escrow_annual_usd: bessEscrow,
          rail_depot_cap_rate_pct: capRatePct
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
            🚂 Autonomous Battery-Electric Heavy-Haul Rail Charging Depot
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            10 MW rapid pantograph charging &amp; battery-tender railcar swaps, wayside regenerative-braking BESS &amp; FRA/NFPA 855 rail escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Rail Depot'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Depot Yard Acres</label><input type="number" style={inputStyle} value={yardAcres} onChange={(e) => setYardAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Yard Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={yardRent} onChange={(e) => setYardRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Loco Charges</label><input type="number" style={inputStyle} value={locoCharges} onChange={(e) => setLocoCharges(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Charge/Swap Fee ($)</label><input type="number" style={inputStyle} value={chargeFee} onChange={(e) => setChargeFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tender Maint Bays</label><input type="number" style={inputStyle} value={tenderBays} onChange={(e) => setTenderBays(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bay Lease ($/Bay/Yr)</label><input type="number" style={inputStyle} value={bayLease} onChange={(e) => setBayLease(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Regen BESS Fee ($/Yr)</label><input type="number" style={inputStyle} value={regenBessFee} onChange={(e) => setRegenBessFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Catenary Reserve ($/Yr)</label><input type="number" style={inputStyle} value={catenaryReserve} onChange={(e) => setCatenaryReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Loco BESS Escrow ($/Yr)</label><input type="number" style={inputStyle} value={bessEscrow} onChange={(e) => setBessEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Depot Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Yard: ${(data.annual_yard_ground_rent_usd / 1e6).toFixed(2)}M · Regen: ${(data.regen_bess_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>10MW CHARGES + BAYS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#334155', marginTop: '4px' }}>${((data.annual_charge_swap_fees_usd + data.annual_tender_bay_leases_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_locomotive_charges.toLocaleString()} Charges · {data.tender_maintenance_bays} Bays</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RAIL DEPOT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.rail_depot_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.rail_depot_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="10 MW Rail Electrification, FRA Track & NFPA 855 Audit" rows={data.rail_depot_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Hempcrete & Bio-Insulation Negative-Carbon Materials Mill
// =========================================================================
export function BioInsulationMillView({ leaseId, apiBase }: ModelerProps) {
  const [millSqft, setMillSqft] = useState(195000);
  const [millRent, setMillRent] = useState(23.0);
  const [panelsSqft, setPanelsSqft] = useState(14000000);
  const [panelRoyalty, setPanelRoyalty] = useState(0.22);
  const [baleYardFee, setBaleYardFee] = useState(760000);
  const [epdCreditFee, setEpdCreditFee] = useState(540000);
  const [dustEscrow, setDustEscrow] = useState(350000);
  const [kilnReserve, setKilnReserve] = useState(290000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/bio-insulation-mill-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mill_facility_sqft: millSqft,
          facility_rent_per_sqft_year_usd: millRent,
          annual_panels_sqft: panelsSqft,
          royalty_per_panel_sqft_usd: panelRoyalty,
          bale_yard_concession_annual_usd: baleYardFee,
          epd_carbon_credit_concession_annual_usd: epdCreditFee,
          nfpa652_dust_escrow_annual_usd: dustEscrow,
          decorticator_kiln_reserve_annual_usd: kilnReserve,
          bio_mill_cap_rate_pct: capRatePct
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
            🏭 Automated Hempcrete &amp; Bio-Insulation Negative-Carbon Materials Mill
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ASTM E84 Class A hemp-lime &amp; bio-fiber insulation panels, ISO 14025 biogenic EPD credits, agricultural bale yard &amp; NFPA 652 escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#15803d', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Bio-Mill'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Mill Hall (SqFt)</label><input type="number" style={inputStyle} value={millSqft} onChange={(e) => setMillSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hall Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={millRent} onChange={(e) => setMillRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bio-Panels (SqFt/Yr)</label><input type="number" style={inputStyle} value={panelsSqft} onChange={(e) => setPanelsSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/SqFt)</label><input type="number" step="0.02" style={inputStyle} value={panelRoyalty} onChange={(e) => setPanelRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bale Yard Fee ($/Yr)</label><input type="number" style={inputStyle} value={baleYardFee} onChange={(e) => setBaleYardFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>EPD Carbon Credits ($/Yr)</label><input type="number" style={inputStyle} value={epdCreditFee} onChange={(e) => setEpdCreditFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 652 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={dustEscrow} onChange={(e) => setDustEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Kiln Reserve ($/Yr)</label><input type="number" style={inputStyle} value={kilnReserve} onChange={(e) => setKilnReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mill Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Mill: ${(data.annual_mill_facility_rent_usd / 1e6).toFixed(2)}M · Bale Yard: ${(data.bale_yard_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BIO-PANELS + EPD</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${((data.annual_bio_panel_royalties_usd + data.epd_carbon_credit_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_panels_sqft / 1e6).toFixed(1)}M SqFt Negative-Carbon</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BIO-MILL VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.bio_mill_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.bio_mill_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ASTM E84 Class A, ISO 14025 EPD & NFPA 652 Audit" rows={data.bio_mill_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
