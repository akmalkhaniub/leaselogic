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
// Feature 1: 100-Hour Iron-Air Multi-Day Energy Storage Campus
// =========================================================================
export function IronAirStorageView({ leaseId, apiBase }: ModelerProps) {
  const [yardAcres, setYardAcres] = useState(44);
  const [yardRent, setYardRent] = useState(24000);
  const [capacityMw, setCapacityMw] = useState(150);
  const [tollingRate, setTollingRate] = useState(11.5);
  const [bonusPool, setBonusPool] = useState(2800000);
  const [bonusSharePct, setBonusSharePct] = useState(15.0);
  const [substationLease, setSubstationLease] = useState(960000);
  const [electrolyteReserve, setElectrolyteReserve] = useState(580000);
  const [envEscrow, setEnvEscrow] = useState(320000);
  const [capRatePct, setCapRatePct] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/iron-air-storage-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yard_site_acres: yardAcres,
          yard_rent_per_acre_year_usd: yardRent,
          iron_air_capacity_mw: capacityMw,
          tolling_rate_per_kw_month_usd: tollingRate,
          seasonal_capacity_bonus_pool_usd: bonusPool,
          landlord_bonus_share_pct: bonusSharePct,
          substation_interconnect_lease_annual_usd: substationLease,
          electrolyte_electrode_reserve_annual_usd: electrolyteReserve,
          interconnect_environmental_escrow_annual_usd: envEscrow,
          iron_air_cap_rate_pct: capRatePct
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
            ⚡ Utility-Scale 100-Hour Iron-Air Multi-Day Energy Storage Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            100-hour non-flammable iron-air LDES tolling, retired coal-plant FERC interconnection reuse, KOH electrolyte refresh &amp; Energy Community ITC.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#b45309', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Iron-Air Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Yard Site Acres</label><input type="number" style={inputStyle} value={yardAcres} onChange={(e) => setYardAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Yard Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={yardRent} onChange={(e) => setYardRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Iron-Air Capacity (MW)</label><input type="number" style={inputStyle} value={capacityMw} onChange={(e) => setCapacityMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tolling ($/kW/Mo)</label><input type="number" step="0.25" style={inputStyle} value={tollingRate} onChange={(e) => setTollingRate(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Seasonal Bonus Pool ($/Yr)</label><input type="number" style={inputStyle} value={bonusPool} onChange={(e) => setBonusPool(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bonus Share (%)</label><input type="number" step="0.5" style={inputStyle} value={bonusSharePct} onChange={(e) => setBonusSharePct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Substation Tie-In ($/Yr)</label><input type="number" style={inputStyle} value={substationLease} onChange={(e) => setSubstationLease(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Electrolyte Reserve ($/Yr)</label><input type="number" style={inputStyle} value={electrolyteReserve} onChange={(e) => setElectrolyteReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Brownfield Escrow ($/Yr)</label><input type="number" style={inputStyle} value={envEscrow} onChange={(e) => setEnvEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Campus Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Yard: ${(data.annual_yard_ground_rent_usd / 1e6).toFixed(2)}M · Tie-In: ${(data.substation_interconnect_lease_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>100-HR LDES TOLLING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>${(data.annual_capacity_tolling_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.iron_air_capacity_mw} MW / {(data.iron_air_capacity_mw * 100).toLocaleString()} MWh</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>IRON-AIR VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.iron_air_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.iron_air_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="100-Hour Iron-Air, FERC Interconnection & EPA SPCC Audit" rows={data.iron_air_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Chemical Plastic Depolymerization & Circular Naphtha Refinery
// =========================================================================
export function ChemicalPlasticsRefineryView({ leaseId, apiBase }: ModelerProps) {
  const [refineryAcres, setRefineryAcres] = useState(58);
  const [siteRent, setSiteRent] = useState(31000);
  const [circularMt, setCircularMt] = useState(180000);
  const [outputRoyalty, setOutputRoyalty] = useState(24.5);
  const [sortingSqft, setSortingSqft] = useState(95000);
  const [sortingRent, setSortingRent] = useState(22.0);
  const [railConcession, setRailConcession] = useState(780000);
  const [reactorEscrow, setReactorEscrow] = useState(520000);
  const [baleReserve, setBaleReserve] = useState(340000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/chemical-plastics-refinery-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refinery_acres: refineryAcres,
          site_rent_per_acre_year_usd: siteRent,
          annual_circular_output_mt: circularMt,
          output_royalty_per_mt_usd: outputRoyalty,
          sorting_hall_sqft: sortingSqft,
          sorting_rent_per_sqft_year_usd: sortingRent,
          rail_terminal_concession_annual_usd: railConcession,
          reactor_oxidizer_escrow_annual_usd: reactorEscrow,
          bale_fire_leachate_reserve_annual_usd: baleReserve,
          refinery_cap_rate_pct: capRatePct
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
            ♻️ Chemical Plastic Depolymerization &amp; Circular Naphtha Refinery
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            ISCC PLUS circular naphtha &amp; rPET monomer royalties, automated optical MRF feeder hall, DOT-117 rail rack &amp; EPA MACT thermal oxidizer escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Refinery Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Refinery Acres</label><input type="number" style={inputStyle} value={refineryAcres} onChange={(e) => setRefineryAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ground Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Circular Output (MT/Yr)</label><input type="number" style={inputStyle} value={circularMt} onChange={(e) => setCircularMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Output Royalty ($/MT)</label><input type="number" step="0.5" style={inputStyle} value={outputRoyalty} onChange={(e) => setOutputRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>MRF Sorting Hall (SqFt)</label><input type="number" style={inputStyle} value={sortingSqft} onChange={(e) => setSortingSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Sorting Rent ($/SqFt)</label><input type="number" style={inputStyle} value={sortingRent} onChange={(e) => setSortingRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Rail Loadout Fee ($/Yr)</label><input type="number" style={inputStyle} value={railConcession} onChange={(e) => setRailConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>RTO Oxidizer Escrow ($/Yr)</label><input type="number" style={inputStyle} value={reactorEscrow} onChange={(e) => setReactorEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bale Fire Reserve ($/Yr)</label><input type="number" style={inputStyle} value={baleReserve} onChange={(e) => setBaleReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Refinery Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Ground: ${(data.annual_refinery_ground_rent_usd / 1e6).toFixed(2)}M · MRF: ${(data.annual_sorting_hall_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CIRCULAR MONOMER + RAIL</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>${((data.annual_circular_output_royalty_usd + data.rail_terminal_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_circular_output_mt.toLocaleString()} MT/yr ISCC PLUS</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>REFINERY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.refinery_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.refinery_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ISCC PLUS, EPA MACT & NFPA Bale Suppression Audit" rows={data.refinery_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Autonomous Subsea Robotics (AUV/ROV) & Offshore Dockyard
// =========================================================================
export function SubseaRoboticsDockyardView({ leaseId, apiBase }: ModelerProps) {
  const [quayFt, setQuayFt] = useState(1400);
  const [quayRent, setQuayRent] = useState(1650);
  const [testBaySqft, setTestBaySqft] = useState(46000);
  const [testBayRent, setTestBayRent] = useState(68.0);
  const [auvMissions, setAuvMissions] = useState(920);
  const [missionFee, setMissionFee] = useState(2850);
  const [rocFee, setRocFee] = useState(1140000);
  const [cathodicReserve, setCathodicReserve] = useState(440000);
  const [cyberEscrow, setCyberEscrow] = useState(310000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/subsea-robotics-dockyard-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quay_frontage_linear_feet: quayFt,
          quay_rent_per_ft_year_usd: quayRent,
          test_bay_sqft: testBaySqft,
          test_bay_rent_per_sqft_year_usd: testBayRent,
          annual_auv_missions: auvMissions,
          mobilization_fee_per_mission_usd: missionFee,
          roc_suite_concession_annual_usd: rocFee,
          quay_cathodic_reserve_annual_usd: cathodicReserve,
          subsea_cyber_escrow_annual_usd: cyberEscrow,
          dockyard_cap_rate_pct: capRatePct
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
            🌊 Autonomous Subsea Robotics (AUV/ROV) &amp; Offshore Inspection Dockyard
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Deepwater uncrewed vessel berths, 4,000m hyperbaric pressure calibration basin, over-the-horizon ROC suite &amp; DNV maritime cyber escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Dockyard Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Quay Frontage (Linear Ft)</label><input type="number" style={inputStyle} value={quayFt} onChange={(e) => setQuayFt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Quay Rent ($/Ft/Yr)</label><input type="number" style={inputStyle} value={quayRent} onChange={(e) => setQuayRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hyperbaric Bay (SqFt)</label><input type="number" style={inputStyle} value={testBaySqft} onChange={(e) => setTestBaySqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bay Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={testBayRent} onChange={(e) => setTestBayRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual AUV Missions</label><input type="number" style={inputStyle} value={auvMissions} onChange={(e) => setAuvMissions(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mobilization ($/Mission)</label><input type="number" style={inputStyle} value={missionFee} onChange={(e) => setMissionFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ROC Suite Fee ($/Yr)</label><input type="number" style={inputStyle} value={rocFee} onChange={(e) => setRocFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Quay ICCP Reserve ($/Yr)</label><input type="number" style={inputStyle} value={cathodicReserve} onChange={(e) => setCathodicReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Maritime Cyber Escrow ($/Yr)</label><input type="number" style={inputStyle} value={cyberEscrow} onChange={(e) => setCyberEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Dockyard Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Quay: ${(data.annual_quay_frontage_rent_usd / 1e6).toFixed(2)}M · Test Bay: ${(data.annual_test_bay_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>MISSIONS + ROC SUITE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>${((data.annual_mission_mobilization_usd + data.roc_suite_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_auv_missions.toLocaleString()} Autonomous Patrols/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>DOCKYARD VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.dockyard_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.dockyard_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ASME PVHO-1 Hyperbaric, DNV Cyber & Subsea Patrol Audit" rows={data.dockyard_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Silicon Carbide (SiC) & GaN Power Electronics Epitaxy Foundry
// =========================================================================
export function SicGanPowerFabView({ leaseId, apiBase }: ModelerProps) {
  const [fabSqft, setFabSqft] = useState(92000);
  const [fabRent, setFabRent] = useState(118.0);
  const [furnaceBays, setFurnaceBays] = useState(48);
  const [furnaceFee, setFurnaceFee] = useState(72000);
  const [epiWafers, setEpiWafers] = useState(360000);
  const [waferRoyalty, setWaferRoyalty] = useState(11.5);
  const [gasConcession, setGasConcession] = useState(980000);
  const [scrubberEscrow, setScrubberEscrow] = useState(660000);
  const [powerReserve, setPowerReserve] = useState(490000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/sic-gan-power-fab-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fab_cleanroom_sqft: fabSqft,
          cleanroom_rent_per_sqft_year_usd: fabRent,
          crystal_furnace_bays: furnaceBays,
          annual_furnace_bay_fee_usd: furnaceFee,
          annual_epi_wafers_produced: epiWafers,
          royalty_per_wafer_usd: waferRoyalty,
          specialty_gas_concession_annual_usd: gasConcession,
          pyrophoric_scrubber_escrow_annual_usd: scrubberEscrow,
          furnace_power_reserve_annual_usd: powerReserve,
          sic_fab_cap_rate_pct: capRatePct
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
            ⚡ Silicon Carbide (SiC) &amp; Gallium Nitride (GaN) Power Electronics Foundry
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            200mm SiC boule crystal-growth bays, GaN epitaxy wafer royalties, NFPA 318 silane scrubbers &amp; CHIPS Act §48D wide-bandgap credits.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#4f46e5', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run SiC/GaN Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Cleanroom (SqFt)</label><input type="number" style={inputStyle} value={fabSqft} onChange={(e) => setFabSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cleanroom Rent ($/SqFt)</label><input type="number" style={inputStyle} value={fabRent} onChange={(e) => setFabRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>PVT Furnace Bays</label><input type="number" style={inputStyle} value={furnaceBays} onChange={(e) => setFurnaceBays(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bay Fee ($/Bay/Yr)</label><input type="number" style={inputStyle} value={furnaceFee} onChange={(e) => setFurnaceFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>200mm Wafers/Yr</label><input type="number" style={inputStyle} value={epiWafers} onChange={(e) => setEpiWafers(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wafer Royalty ($/Wafer)</label><input type="number" step="0.5" style={inputStyle} value={waferRoyalty} onChange={(e) => setWaferRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Specialty Gas ($/Yr)</label><input type="number" style={inputStyle} value={gasConcession} onChange={(e) => setGasConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Silane Scrubber ($/Yr)</label><input type="number" style={inputStyle} value={scrubberEscrow} onChange={(e) => setScrubberEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Power/DI Reserve ($/Yr)</label><input type="number" style={inputStyle} value={powerReserve} onChange={(e) => setPowerReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fab Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Cleanroom: ${(data.annual_cleanroom_rent_usd / 1e6).toFixed(2)}M · Gas: ${(data.specialty_gas_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>FURNACES + EPI WAFERS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#4f46e5', marginTop: '4px' }}>${((data.annual_furnace_bay_fees_usd + data.annual_epi_wafer_royalties_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.crystal_furnace_bays} Bays · {(data.annual_epi_wafers_produced / 1e3).toFixed(0)}K Wafers/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SIC/GAN FAB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.sic_fab_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.sic_fab_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="200mm SiC/GaN, NFPA 318 & CHIPS §48D Foundry Audit" rows={data.sic_fab_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Commercial Orbital Re-Entry Capsule Recovery & Space-Mfg Port
// =========================================================================
export function OrbitalReentryPortView({ leaseId, apiBase }: ModelerProps) {
  const [zoneAcres, setZoneAcres] = useState(110);
  const [zoneRent, setZoneRent] = useState(19000);
  const [labSqft, setLabSqft] = useState(34000);
  const [labRent, setLabRent] = useState(125.0);
  const [recoveries, setRecoveries] = useState(36);
  const [recoveryFee, setRecoveryFee] = useState(145000);
  const [tpsHangarFee, setTpsHangarFee] = useState(860000);
  const [safingEscrow, setSafingEscrow] = useState(540000);
  const [tpsReserve, setTpsReserve] = useState(330000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/orbital-reentry-port-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recovery_zone_acres: zoneAcres,
          zone_rent_per_acre_year_usd: zoneRent,
          extraction_lab_sqft: labSqft,
          lab_rent_per_sqft_year_usd: labRent,
          annual_capsule_recoveries: recoveries,
          recovery_fee_per_capsule_usd: recoveryFee,
          tps_hangar_concession_annual_usd: tpsHangarFee,
          reentry_safing_escrow_annual_usd: safingEscrow,
          tps_telemetry_reserve_annual_usd: tpsReserve,
          reentry_port_cap_rate_pct: capRatePct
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
            🛰️ Commercial Orbital Re-Entry Capsule Recovery &amp; Space-Mfg Port
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            FAA Part 450 re-entry recovery zone, ISO-6 microgravity pharma payload extraction lab, TPS heat-shield hangar &amp; hypergolic safing escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Re-Entry Port Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Recovery Zone Acres</label><input type="number" style={inputStyle} value={zoneAcres} onChange={(e) => setZoneAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Zone Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={zoneRent} onChange={(e) => setZoneRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Extraction Lab (SqFt)</label><input type="number" style={inputStyle} value={labSqft} onChange={(e) => setLabSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Lab Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={labRent} onChange={(e) => setLabRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Capsule Recoveries/Yr</label><input type="number" style={inputStyle} value={recoveries} onChange={(e) => setRecoveries(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Recovery Fee ($/Capsule)</label><input type="number" style={inputStyle} value={recoveryFee} onChange={(e) => setRecoveryFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>TPS Hangar Fee ($/Yr)</label><input type="number" style={inputStyle} value={tpsHangarFee} onChange={(e) => setTpsHangarFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>FAA Safing Escrow ($/Yr)</label><input type="number" style={inputStyle} value={safingEscrow} onChange={(e) => setSafingEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>TPS/Radar Reserve ($/Yr)</label><input type="number" style={inputStyle} value={tpsReserve} onChange={(e) => setTpsReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Port Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Zone: ${(data.annual_recovery_zone_rent_usd / 1e6).toFixed(2)}M · ISO-6: ${(data.annual_extraction_lab_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RECOVERIES + TPS HANGAR</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>${((data.annual_capsule_recovery_fees_usd + data.tps_hangar_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_capsule_recoveries} Orbital Re-Entries/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RE-ENTRY PORT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.reentry_port_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.reentry_port_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FAA Part 450 Re-Entry, ISO-6 Payload & Safing Bunker Audit" rows={data.reentry_port_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
