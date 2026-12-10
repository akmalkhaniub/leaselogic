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
// Feature 1: Utility-Scale CAES Salt-Cavern Energy Storage Hub
// =========================================================================
export function CaesSaltCavernView({ leaseId, apiBase }: ModelerProps) {
  const [padAcres, setPadAcres] = useState(85);
  const [padRent, setPadRent] = useState(28000);
  const [capacityMw, setCapacityMw] = useState(400);
  const [tollingRate, setTollingRate] = useState(9.25);
  const [recuperatorFee, setRecuperatorFee] = useState(1150000);
  const [ancillaryPool, setAncillaryPool] = useState(3600000);
  const [ancillarySharePct, setAncillarySharePct] = useState(12.0);
  const [sonarEscrow, setSonarEscrow] = useState(920000);
  const [turboReserve, setTurboReserve] = useState(740000);
  const [capRatePct, setCapRatePct] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/caes-salt-cavern-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cavern_pad_acres: padAcres,
          pad_rent_per_acre_year_usd: padRent,
          caes_capacity_mw: capacityMw,
          tolling_rate_per_kw_month_usd: tollingRate,
          thermal_recuperator_concession_annual_usd: recuperatorFee,
          ancillary_ramp_pool_usd: ancillaryPool,
          landlord_ancillary_share_pct: ancillarySharePct,
          cavern_sonar_escrow_annual_usd: sonarEscrow,
          turbo_expander_reserve_annual_usd: turboReserve,
          caes_cap_rate_pct: capRatePct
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
            ⚡ Utility-Scale Compressed Air Energy Storage (CAES) Salt-Cavern Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Multi-day adiabatic salt-dome LDES capacity tolling, thermal recuperator cogeneration, API RP 1170 cavern sonar &amp; turbo-expander escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run CAES Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Cavern Pad Acres</label><input type="number" style={inputStyle} value={padAcres} onChange={(e) => setPadAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Pad Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={padRent} onChange={(e) => setPadRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CAES Capacity (MW)</label><input type="number" style={inputStyle} value={capacityMw} onChange={(e) => setCapacityMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tolling ($/kW/Mo)</label><input type="number" step="0.25" style={inputStyle} value={tollingRate} onChange={(e) => setTollingRate(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Thermal Recuperator ($/Yr)</label><input type="number" style={inputStyle} value={recuperatorFee} onChange={(e) => setRecuperatorFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ancillary Pool ($/Yr)</label><input type="number" style={inputStyle} value={ancillaryPool} onChange={(e) => setAncillaryPool(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ancillary Share (%)</label><input type="number" step="0.5" style={inputStyle} value={ancillarySharePct} onChange={(e) => setAncillarySharePct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cavern Sonar Escrow ($/Yr)</label><input type="number" style={inputStyle} value={sonarEscrow} onChange={(e) => setSonarEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Turbo-Expander Reserve ($/Yr)</label><input type="number" style={inputStyle} value={turboReserve} onChange={(e) => setTurboReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CAES Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Pad: ${(data.annual_pad_ground_rent_usd / 1e6).toFixed(2)}M · Heat: ${(data.thermal_recuperator_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>MULTI-DAY LDES TOLLING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0369a1', marginTop: '4px' }}>${(data.annual_capacity_tolling_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.caes_capacity_mw} MW Adiabatic Salt Cavern</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CAES HUB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.caes_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.caes_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="API RP 1170 Salt Cavern & Adiabatic LDES Audit" rows={data.caes_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Zero-Carbon Electrochemical Cement & LC3 Kiln Campus
// =========================================================================
export function GreenCementKilnView({ leaseId, apiBase }: ModelerProps) {
  const [campusAcres, setCampusAcres] = useState(115);
  const [campusRent, setCampusRent] = useState(26000);
  const [cementMt, setCementMt] = useState(1400000);
  const [tonnageRoyalty, setTonnageRoyalty] = useState(3.1);
  const [railSiloFee, setRailSiloFee] = useState(1420000);
  const [co2Tonnes, setCo2Tonnes] = useState(180000);
  const [co2Royalty, setCo2Royalty] = useState(11.5);
  const [baghouseEscrow, setBaghouseEscrow] = useState(580000);
  const [siloReserve, setSiloReserve] = useState(390000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/green-cement-kiln-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kiln_campus_acres: campusAcres,
          campus_rent_per_acre_year_usd: campusRent,
          annual_cement_metric_tons: cementMt,
          tonnage_royalty_per_mt_usd: tonnageRoyalty,
          rail_silo_concession_annual_usd: railSiloFee,
          annual_mineralized_co2_tonnes: co2Tonnes,
          co2_royalty_per_tonne_usd: co2Royalty,
          kiln_baghouse_escrow_annual_usd: baghouseEscrow,
          silo_dust_reserve_annual_usd: siloReserve,
          cement_cap_rate_pct: capRatePct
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
            🧱 Zero-Carbon Electrochemical Cement &amp; Calcined Clay (LC3) Kiln Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ASTM C1157 zero-carbon cementitious tonnage royalties, IRA §45Q CO2 mineralization curing, pneumatic rail silos &amp; EPA NESHAP LLL escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Cement Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Kiln Campus Acres</label><input type="number" style={inputStyle} value={campusAcres} onChange={(e) => setCampusAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ground Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={campusRent} onChange={(e) => setCampusRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cement Output (MT/Yr)</label><input type="number" style={inputStyle} value={cementMt} onChange={(e) => setCementMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tonnage Royalty ($/MT)</label><input type="number" step="0.1" style={inputStyle} value={tonnageRoyalty} onChange={(e) => setTonnageRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Rail Silo Fee ($/Yr)</label><input type="number" style={inputStyle} value={railSiloFee} onChange={(e) => setRailSiloFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mineralized CO2 (t/Yr)</label><input type="number" style={inputStyle} value={co2Tonnes} onChange={(e) => setCo2Tonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CO2 Royalty ($/t)</label><input type="number" step="0.5" style={inputStyle} value={co2Royalty} onChange={(e) => setCo2Royalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Baghouse Escrow ($/Yr)</label><input type="number" style={inputStyle} value={baghouseEscrow} onChange={(e) => setBaghouseEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Silo Dust Reserve ($/Yr)</label><input type="number" style={inputStyle} value={siloReserve} onChange={(e) => setSiloReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Kiln Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Ground: ${(data.annual_kiln_ground_rent_usd / 1e6).toFixed(2)}M · Rail: ${(data.rail_silo_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CEMENT + 45Q CO2 ROYALTIES</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#475569', marginTop: '4px' }}>${((data.annual_cement_tonnage_royalty_usd + data.annual_co2_mineralization_royalty_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_cement_metric_tons / 1e6).toFixed(2)}M MT · {data.annual_mineralized_co2_tonnes.toLocaleString()} tCO2</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>KILN CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.cement_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.cement_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ASTM C1157, IRA §45Q & EPA NESHAP LLL Cement Audit" rows={data.cement_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Autonomous BVLOS Drone Delivery & Airspace Nest Network
// =========================================================================
export function BvlosDroneNestView({ leaseId, apiBase }: ModelerProps) {
  const [nestSites, setNestSites] = useState(65);
  const [licensePerNest, setLicensePerNest] = useState(48000);
  const [annualSorties, setAnnualSorties] = useState(4200000);
  const [feePerSortie, setFeePerSortie] = useState(0.85);
  const [swapPodFee, setSwapPodFee] = useState(840000);
  const [radarMasts, setRadarMasts] = useState(22);
  const [mastLease, setMastLease] = useState(34000);
  const [airspaceEscrow, setAirspaceEscrow] = useState(380000);
  const [lipoReserve, setLipoReserve] = useState(290000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/bvlos-drone-nest-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nest_sites_count: nestSites,
          annual_license_per_nest_usd: licensePerNest,
          annual_drone_sorties: annualSorties,
          fee_per_sortie_usd: feePerSortie,
          swap_pod_concession_annual_usd: swapPodFee,
          radar_masts_count: radarMasts,
          annual_mast_lease_usd: mastLease,
          bvlos_airspace_escrow_annual_usd: airspaceEscrow,
          lipo_rooftop_reserve_annual_usd: lipoReserve,
          drone_network_cap_rate_pct: capRatePct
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
            🛰️ Autonomous Drone Delivery Micro-Fulfillment &amp; BVLOS Airspace Nest Network
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Rooftop DIAB site licenses, FAA Part 108/135 BVLOS sortie fees, DAA radar masts &amp; UL 9540A battery-swap carousel escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run BVLOS Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Nest Sites Count</label><input type="number" style={inputStyle} value={nestSites} onChange={(e) => setNestSites(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>License ($/Nest/Yr)</label><input type="number" style={inputStyle} value={licensePerNest} onChange={(e) => setLicensePerNest(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Sorties</label><input type="number" style={inputStyle} value={annualSorties} onChange={(e) => setAnnualSorties(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fee ($/Sortie)</label><input type="number" step="0.05" style={inputStyle} value={feePerSortie} onChange={(e) => setFeePerSortie(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Swap Pod Fee ($/Yr)</label><input type="number" style={inputStyle} value={swapPodFee} onChange={(e) => setSwapPodFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>DAA Radar Masts</label><input type="number" style={inputStyle} value={radarMasts} onChange={(e) => setRadarMasts(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mast Lease ($/Yr)</label><input type="number" style={inputStyle} value={mastLease} onChange={(e) => setMastLease(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>BVLOS Escrow ($/Yr)</label><input type="number" style={inputStyle} value={airspaceEscrow} onChange={(e) => setAirspaceEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LiPo Rooftop Reserve ($/Yr)</label><input type="number" style={inputStyle} value={lipoReserve} onChange={(e) => setLipoReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Network Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Nests: ${(data.annual_nest_site_licenses_usd / 1e6).toFixed(2)}M · Radar: ${(data.annual_radar_mast_leases_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SORTIES + SWAP PODS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#2563eb', marginTop: '4px' }}>${((data.annual_sortie_throughput_fees_usd + data.swap_pod_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_drone_sorties / 1e6).toFixed(2)}M BVLOS Flights/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>DRONE NETWORK VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.drone_network_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.drone_network_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FAA Part 108/135 BVLOS, DAA Radar & UL 9540A Nest Audit" rows={data.drone_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Commercial mRNA & Cell-Therapy Autologous Cryo-Logistics Hub
// =========================================================================
export function CellTherapyCryoHubView({ leaseId, apiBase }: ModelerProps) {
  const [suiteSqft, setSuiteSqft] = useState(54000);
  const [suiteRent, setSuiteRent] = useState(148.0);
  const [cryoSlots, setCryoSlots] = useState(18000);
  const [slotFee, setSlotFee] = useState(165.0);
  const [dosesDispatched, setDosesDispatched] = useState(14500);
  const [dispatchFee, setDispatchFee] = useState(140.0);
  const [ln2UtilityFee, setLn2UtilityFee] = useState(690000);
  const [cgmpEscrow, setCgmpEscrow] = useState(560000);
  const [cryoReserve, setCryoReserve] = useState(380000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/cell-therapy-cryohub-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aseptic_suite_sqft: suiteSqft,
          suite_rent_per_sqft_year_usd: suiteRent,
          cryo_patient_slots_count: cryoSlots,
          annual_fee_per_slot_usd: slotFee,
          annual_patient_doses_dispatched: dosesDispatched,
          dispatch_fee_per_dose_usd: dispatchFee,
          ln2_utility_concession_annual_usd: ln2UtilityFee,
          cgmp_monitoring_escrow_annual_usd: cgmpEscrow,
          cryo_safety_reserve_annual_usd: cryoReserve,
          cryohub_cap_rate_pct: capRatePct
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
            🧬 Commercial mRNA / LNP &amp; Cell-Therapy Autologous Cryo-Logistics Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            FDA 21 CFR Part 1271 ISO-5 aseptic suites, -196°C LN2 patient slots, vein-to-vein COI tarmac dispatch &amp; NFPA 55 cryogenic safety escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#be185d', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run CryoHub Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>ISO-5 Suite (SqFt)</label><input type="number" style={inputStyle} value={suiteSqft} onChange={(e) => setSuiteSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Suite Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={suiteRent} onChange={(e) => setSuiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LN2 Patient Slots</label><input type="number" style={inputStyle} value={cryoSlots} onChange={(e) => setCryoSlots(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Slot Fee ($/Slot/Yr)</label><input type="number" style={inputStyle} value={slotFee} onChange={(e) => setSlotFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Doses Dispatched/Yr</label><input type="number" style={inputStyle} value={dosesDispatched} onChange={(e) => setDosesDispatched(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Dispatch Fee ($/Dose)</label><input type="number" style={inputStyle} value={dispatchFee} onChange={(e) => setDispatchFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LN2 Utility Fee ($/Yr)</label><input type="number" style={inputStyle} value={ln2UtilityFee} onChange={(e) => setLn2UtilityFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>cGMP Escrow ($/Yr)</label><input type="number" style={inputStyle} value={cgmpEscrow} onChange={(e) => setCgmpEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cryo Safety Reserve ($/Yr)</label><input type="number" style={inputStyle} value={cryoReserve} onChange={(e) => setCryoReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CryoHub Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>ISO-5: ${(data.annual_aseptic_suite_rent_usd / 1e6).toFixed(2)}M · LN2: ${(data.ln2_utility_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CRYO SLOTS + COI DISPATCH</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#be185d', marginTop: '4px' }}>${((data.annual_cryo_slot_reservations_usd + data.annual_dose_dispatch_fees_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.cryo_patient_slots_count.toLocaleString()} LN2 Slots · {data.annual_patient_doses_dispatched.toLocaleString()} Doses</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CRYOHUB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.cryohub_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.cryohub_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FDA 21 CFR Part 1271, NFPA 55 & Vein-to-Vein COI Audit" rows={data.cryohub_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Land-Based Recirculating Aquaculture System (RAS) Campus
// =========================================================================
export function RasAquacultureCampusView({ leaseId, apiBase }: ModelerProps) {
  const [facilitySqft, setFacilitySqft] = useState(240000);
  const [facilityRent, setFacilityRent] = useState(29.0);
  const [harvestMt, setHarvestMt] = useState(15000);
  const [biomassRoyalty, setBiomassRoyalty] = useState(185.0);
  const [processingSqft, setProcessingSqft] = useState(38000);
  const [processingRent, setProcessingRent] = useState(42.0);
  const [biogasFee, setBiogasFee] = useState(520000);
  const [biofilterReserve, setBiofilterReserve] = useState(640000);
  const [npdesEscrow, setNpdesEscrow] = useState(370000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/ras-aquaculture-campus-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ras_facility_sqft: facilitySqft,
          facility_rent_per_sqft_year_usd: facilityRent,
          annual_harvest_metric_tons: harvestMt,
          biomass_royalty_per_mt_usd: biomassRoyalty,
          processing_wing_sqft: processingSqft,
          processing_rent_per_sqft_year_usd: processingRent,
          sludge_biogas_concession_annual_usd: biogasFee,
          biofilter_lox_reserve_annual_usd: biofilterReserve,
          npdes_biosecurity_escrow_annual_usd: npdesEscrow,
          ras_cap_rate_pct: capRatePct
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
            🐟 Land-Based Recirculating Aquaculture System (RAS) Marine Protein Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            99% closed-loop MBBR biofiltration grow-out halls, marine protein harvest royalties, HACCP cold-chain wing &amp; NPDES zero-discharge escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0d9488', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run RAS Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>RAS Hall (SqFt)</label><input type="number" style={inputStyle} value={facilitySqft} onChange={(e) => setFacilitySqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hall Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={facilityRent} onChange={(e) => setFacilityRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Harvest (MT)</label><input type="number" style={inputStyle} value={harvestMt} onChange={(e) => setHarvestMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biomass Royalty ($/MT)</label><input type="number" style={inputStyle} value={biomassRoyalty} onChange={(e) => setBiomassRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Processing Wing (SqFt)</label><input type="number" style={inputStyle} value={processingSqft} onChange={(e) => setProcessingSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Processing Rent ($/SqFt)</label><input type="number" style={inputStyle} value={processingRent} onChange={(e) => setProcessingRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Sludge Biogas Fee ($/Yr)</label><input type="number" style={inputStyle} value={biogasFee} onChange={(e) => setBiogasFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biofilter/LOX Reserve ($/Yr)</label><input type="number" style={inputStyle} value={biofilterReserve} onChange={(e) => setBiofilterReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NPDES Escrow ($/Yr)</label><input type="number" style={inputStyle} value={npdesEscrow} onChange={(e) => setNpdesEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>RAS Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>RAS Hall: ${(data.annual_ras_facility_rent_usd / 1e6).toFixed(2)}M · Processing: ${(data.annual_processing_wing_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BIOMASS + BIOGAS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0d9488', marginTop: '4px' }}>${((data.annual_biomass_royalty_usd + data.sludge_biogas_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_harvest_metric_tons.toLocaleString()} MT/yr Zero-Antibiotic Harvest</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RAS CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.ras_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.ras_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="99% Closed-Loop MBBR, EPA NPDES & HACCP Aquaculture Audit" rows={data.ras_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
