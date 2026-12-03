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
// Feature 1: Utility-Scale Pumped Hydro Energy Storage (PHES) Modeler
// =========================================================================
export function PumpedHydroStorageView({ leaseId, apiBase }: ModelerProps) {
  const [reservoirAcres, setReservoirAcres] = useState(320);
  const [rentPerAcre, setRentPerAcre] = useState(14000);
  const [capacityMw, setCapacityMw] = useState(600);
  const [tollingPerKwMo, setTollingPerKwMo] = useState(8.5);
  const [ancillaryRevenue, setAncillaryRevenue] = useState(4800000);
  const [ancillarySharePct, setAncillarySharePct] = useState(15.0);
  const [damSafetyReserve, setDamSafetyReserve] = useState(1250000);
  const [turbineEscrow, setTurbineEscrow] = useState(850000);
  const [capRatePct, setCapRatePct] = useState(5.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/pumped-hydro-storage-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reservoir_site_acres: reservoirAcres,
          site_rent_per_acre_year_usd: rentPerAcre,
          phes_power_capacity_mw: capacityMw,
          capacity_tolling_per_kw_month_usd: tollingPerKwMo,
          ancillary_inertia_revenue_annual_usd: ancillaryRevenue,
          landlord_ancillary_share_pct: ancillarySharePct,
          dam_penstock_safety_reserve_annual_usd: damSafetyReserve,
          turbine_overhaul_escrow_annual_usd: turbineEscrow,
          phes_cap_rate_pct: capRatePct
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
            ⚡ Utility-Scale Pumped Hydro Energy Storage (PHES) &amp; Underground Cavern Reservoir
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            10-hour closed-loop LDES capacity tolling, NERC BAL-003 synchronous inertia ancillary share, FERC Part 12D dam safety &amp; Francis turbine reserves.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{
            background: '#0284c7',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer'
          }}
        >
          {loading ? 'Recalculating...' : 'Re-Run PHES Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div>
          <label style={labelStyle}>Reservoir Site Acres</label>
          <input type="number" style={inputStyle} value={reservoirAcres} onChange={(e) => setReservoirAcres(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Ground Rent ($/Acre/Yr)</label>
          <input type="number" style={inputStyle} value={rentPerAcre} onChange={(e) => setRentPerAcre(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>PHES Power Capacity (MW)</label>
          <input type="number" style={inputStyle} value={capacityMw} onChange={(e) => setCapacityMw(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Capacity Tolling ($/kW/Mo)</label>
          <input type="number" step="0.25" style={inputStyle} value={tollingPerKwMo} onChange={(e) => setTollingPerKwMo(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Ancillary Inertia Pool ($/Yr)</label>
          <input type="number" style={inputStyle} value={ancillaryRevenue} onChange={(e) => setAncillaryRevenue(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Landlord Ancillary Share (%)</label>
          <input type="number" step="0.5" style={inputStyle} value={ancillarySharePct} onChange={(e) => setAncillarySharePct(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>FERC Dam Safety Reserve ($/Yr)</label>
          <input type="number" style={inputStyle} value={damSafetyReserve} onChange={(e) => setDamSafetyReserve(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Turbine Overhaul Escrow ($/Yr)</label>
          <input type="number" style={inputStyle} value={turbineEscrow} onChange={(e) => setTurbineEscrow(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>PHES Cap Rate (%)</label>
          <input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} />
        </div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                ${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Ground: ${(data.annual_reservoir_ground_rent_usd / 1e6).toFixed(2)}M · Ancillary: ${(data.annual_ancillary_share_usd / 1e3).toFixed(0)}K
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>LDES CAPACITY TOLLING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>
                ${(data.annual_capacity_tolling_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {data.phes_power_capacity_mw} MW Reversible Pump-Turbines
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>
                ${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>PHES COMPLEX VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                ${(data.phes_valuation_usd / 1e6).toFixed(2)}M
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                @ {data.phes_cap_rate_pct}% Capitalization Rate
              </div>
            </div>
          </div>

          <AuditTable title="FERC Part 12D, NERC BAL-003 & LDES Engineering Audit" rows={data.phes_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Green Ammonia (NH3) Maritime Bunkering & Cryogenic Export Hub
// =========================================================================
export function GreenAmmoniaBunkeringView({ leaseId, apiBase }: ModelerProps) {
  const [terminalAcres, setTerminalAcres] = useState(55);
  const [groundRent, setGroundRent] = useState(42000);
  const [storageMt, setStorageMt] = useState(120000);
  const [storageTariff, setStorageTariff] = useState(38.0);
  const [throughputMt, setThroughputMt] = useState(850000);
  const [throughputFee, setThroughputFee] = useState(6.25);
  const [bogConcession, setBogConcession] = useState(940000);
  const [vaporEscrow, setVaporEscrow] = useState(690000);
  const [cryoReserve, setCryoReserve] = useState(480000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/green-ammonia-bunkering-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminal_site_acres: terminalAcres,
          ground_rent_per_acre_year_usd: groundRent,
          refrigerated_storage_metric_tons: storageMt,
          storage_tariff_per_mt_year_usd: storageTariff,
          annual_nh3_throughput_mt: throughputMt,
          throughput_fee_per_mt_usd: throughputFee,
          bog_reliquefaction_concession_annual_usd: bogConcession,
          nh3_vapor_scrubber_escrow_annual_usd: vaporEscrow,
          cryo_tank_integrity_reserve_annual_usd: cryoReserve,
          ammonia_cap_rate_pct: capRatePct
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
            🧪 Green Ammonia (NH3) Maritime Bunkering Terminal &amp; Cryogenic Export Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            API 625 -33°C full-containment refrigerated tanks, IMO IGF dual-fuel bunkering wharfage, BOG reliquefaction &amp; EPA RMP vapor curtain escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{
            background: '#059669',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer'
          }}
        >
          {loading ? 'Recalculating...' : 'Re-Run NH3 Terminal Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div>
          <label style={labelStyle}>Terminal Acres</label>
          <input type="number" style={inputStyle} value={terminalAcres} onChange={(e) => setTerminalAcres(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Ground Rent ($/Acre/Yr)</label>
          <input type="number" style={inputStyle} value={groundRent} onChange={(e) => setGroundRent(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Cryo Storage (MT)</label>
          <input type="number" style={inputStyle} value={storageMt} onChange={(e) => setStorageMt(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Storage Tariff ($/MT/Yr)</label>
          <input type="number" style={inputStyle} value={storageTariff} onChange={(e) => setStorageTariff(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>NH3 Throughput (MT/Yr)</label>
          <input type="number" style={inputStyle} value={throughputMt} onChange={(e) => setThroughputMt(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Throughput Fee ($/MT)</label>
          <input type="number" step="0.25" style={inputStyle} value={throughputFee} onChange={(e) => setThroughputFee(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>BOG Reliquefaction ($/Yr)</label>
          <input type="number" style={inputStyle} value={bogConcession} onChange={(e) => setBogConcession(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Vapor Scrubber Escrow ($/Yr)</label>
          <input type="number" style={inputStyle} value={vaporEscrow} onChange={(e) => setVaporEscrow(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Cryo Tank Reserve ($/Yr)</label>
          <input type="number" style={inputStyle} value={cryoReserve} onChange={(e) => setCryoReserve(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Terminal Cap Rate (%)</label>
          <input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} />
        </div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                ${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Ground: ${(data.annual_terminal_ground_rent_usd / 1e6).toFixed(2)}M · BOG: ${(data.bog_reliquefaction_concession_annual_usd / 1e3).toFixed(0)}K
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>STORAGE + BUNKERING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>
                ${((data.annual_refrigerated_storage_usd + data.annual_nh3_throughput_usd) / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {(data.annual_nh3_throughput_mt / 1e3).toFixed(0)}K MT/yr Bunkered
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>
                ${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NH3 TERMINAL VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                ${(data.ammonia_terminal_valuation_usd / 1e6).toFixed(2)}M
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                @ {data.ammonia_cap_rate_pct}% Capitalization Rate
              </div>
            </div>
          </div>

          <AuditTable title="API 625, IMO IGF Code & EPA RMP Toxic Containment Audit" rows={data.ammonia_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Humanoid Robotics & Autonomous Fleet Gigafactory Campus
// =========================================================================
export function HumanoidRoboticsGigafactoryView({ leaseId, apiBase }: ModelerProps) {
  const [assemblySqft, setAssemblySqft] = useState(420000);
  const [campusRentSqft, setCampusRentSqft] = useState(36.0);
  const [arenaSqft, setArenaSqft] = useState(65000);
  const [arenaRentSqft, setArenaRentSqft] = useState(64.0);
  const [annualUnits, setAnnualUnits] = useState(35000);
  const [unitRoyalty, setUnitRoyalty] = useState(115.0);
  const [emcConcession, setEmcConcession] = useState(1180000);
  const [safetyReserve, setSafetyReserve] = useState(620000);
  const [cellEscrow, setCellEscrow] = useState(460000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/humanoid-robotics-gigafactory-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assembly_campus_sqft: assemblySqft,
          campus_rent_per_sqft_year_usd: campusRentSqft,
          training_arena_sqft: arenaSqft,
          arena_rent_per_sqft_year_usd: arenaRentSqft,
          annual_units_produced: annualUnits,
          per_unit_facility_royalty_usd: unitRoyalty,
          emc_battery_test_concession_annual_usd: emcConcession,
          robotics_safety_floor_reserve_annual_usd: safetyReserve,
          cell_suppression_escrow_annual_usd: cellEscrow,
          gigafactory_cap_rate_pct: capRatePct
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
            🤖 Humanoid Robotics &amp; Autonomous Industrial Fleet Gigafactory Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            High-bay actuator &amp; assembly campus, sim-to-real teleop training arena, per-unit production royalties, EMC chamber &amp; NFPA 855 cell safety escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{
            background: '#4f46e5',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer'
          }}
        >
          {loading ? 'Recalculating...' : 'Re-Run Robotics Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div>
          <label style={labelStyle}>Assembly Campus (SqFt)</label>
          <input type="number" style={inputStyle} value={assemblySqft} onChange={(e) => setAssemblySqft(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Campus Rent ($/SqFt/Yr)</label>
          <input type="number" style={inputStyle} value={campusRentSqft} onChange={(e) => setCampusRentSqft(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Teleop Arena (SqFt)</label>
          <input type="number" style={inputStyle} value={arenaSqft} onChange={(e) => setArenaSqft(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Arena Rent ($/SqFt/Yr)</label>
          <input type="number" style={inputStyle} value={arenaRentSqft} onChange={(e) => setArenaRentSqft(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Annual Units Produced</label>
          <input type="number" style={inputStyle} value={annualUnits} onChange={(e) => setAnnualUnits(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Unit Royalty ($/Unit)</label>
          <input type="number" style={inputStyle} value={unitRoyalty} onChange={(e) => setUnitRoyalty(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>EMC Chamber Fee ($/Yr)</label>
          <input type="number" style={inputStyle} value={emcConcession} onChange={(e) => setEmcConcession(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>ISO 10218 Reserve ($/Yr)</label>
          <input type="number" style={inputStyle} value={safetyReserve} onChange={(e) => setSafetyReserve(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>NFPA 855 Cell Escrow ($/Yr)</label>
          <input type="number" style={inputStyle} value={cellEscrow} onChange={(e) => setCellEscrow(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Gigafactory Cap Rate (%)</label>
          <input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} />
        </div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                ${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Assembly: ${(data.annual_assembly_campus_rent_usd / 1e6).toFixed(2)}M · Arena: ${(data.annual_training_arena_rent_usd / 1e6).toFixed(2)}M
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>UNIT ROYALTIES + EMC</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#4f46e5', marginTop: '4px' }}>
                ${((data.annual_unit_production_royalty_usd + data.emc_battery_test_concession_annual_usd) / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {data.annual_units_produced.toLocaleString()} Autonomous Units/Yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>
                ${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>GIGAFACTORY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                ${(data.gigafactory_valuation_usd / 1e6).toFixed(2)}M
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                @ {data.gigafactory_cap_rate_pct}% Capitalization Rate
              </div>
            </div>
          </div>

          <AuditTable title="ISO 10218-2, NFPA 855 & FCC Anechoic Gigafactory Audit" rows={data.robotics_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Critical Rare-Earth Elements (REE) Magnet & Refining Campus
// =========================================================================
export function RareEarthRefiningView({ leaseId, apiBase }: ModelerProps) {
  const [refineryAcres, setRefineryAcres] = useState(95);
  const [groundRent, setGroundRent] = useState(29000);
  const [reoTons, setReoTons] = useState(12500);
  const [reoRoyalty, setReoRoyalty] = useState(240.0);
  const [sinteringSqft, setSinteringSqft] = useState(110000);
  const [sinteringRent, setSinteringRent] = useState(48.0);
  const [reagentConcession, setReagentConcession] = useState(890000);
  const [normEscrow, setNormEscrow] = useState(780000);
  const [solventReserve, setSolventReserve] = useState(520000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/rare-earth-refining-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refinery_site_acres: refineryAcres,
          ground_rent_per_acre_year_usd: groundRent,
          annual_reo_metric_tons: reoTons,
          reo_royalty_per_mt_usd: reoRoyalty,
          sintering_wing_sqft: sinteringSqft,
          sintering_rent_per_sqft_year_usd: sinteringRent,
          reagent_recovery_concession_annual_usd: reagentConcession,
          norm_tailings_escrow_annual_usd: normEscrow,
          solvent_remediation_reserve_annual_usd: solventReserve,
          ree_cap_rate_pct: capRatePct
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
            ⛏️ Critical Rare-Earth Elements (REE) Magnet Separation &amp; Alloy Refining Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            NdPr/Dy/Tb solvent-extraction separation royalties, sintered NdFeB magnet clean wing, IRA §45X qualification &amp; NRC NORM tailings escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{
            background: '#b45309',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer'
          }}
        >
          {loading ? 'Recalculating...' : 'Re-Run REE Campus Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div>
          <label style={labelStyle}>Refinery Site Acres</label>
          <input type="number" style={inputStyle} value={refineryAcres} onChange={(e) => setRefineryAcres(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Ground Rent ($/Acre/Yr)</label>
          <input type="number" style={inputStyle} value={groundRent} onChange={(e) => setGroundRent(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Separated REO (MT/Yr)</label>
          <input type="number" style={inputStyle} value={reoTons} onChange={(e) => setReoTons(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>REO Royalty ($/MT)</label>
          <input type="number" style={inputStyle} value={reoRoyalty} onChange={(e) => setReoRoyalty(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Sintering Wing (SqFt)</label>
          <input type="number" style={inputStyle} value={sinteringSqft} onChange={(e) => setSinteringSqft(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Sintering Rent ($/SqFt/Yr)</label>
          <input type="number" style={inputStyle} value={sinteringRent} onChange={(e) => setSinteringRent(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Reagent Recovery ($/Yr)</label>
          <input type="number" style={inputStyle} value={reagentConcession} onChange={(e) => setReagentConcession(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>NORM Tailings Escrow ($/Yr)</label>
          <input type="number" style={inputStyle} value={normEscrow} onChange={(e) => setNormEscrow(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Acid/Solvent Reserve ($/Yr)</label>
          <input type="number" style={inputStyle} value={solventReserve} onChange={(e) => setSolventReserve(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>REE Cap Rate (%)</label>
          <input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} />
        </div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                ${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Ground: ${(data.annual_refinery_ground_rent_usd / 1e6).toFixed(2)}M · Sintering: ${(data.annual_sintering_wing_rent_usd / 1e6).toFixed(2)}M
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>REO ROYALTY + ZLD ACID</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>
                ${((data.annual_reo_throughput_royalty_usd + data.reagent_recovery_concession_annual_usd) / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {data.annual_reo_metric_tons.toLocaleString()} MT/yr Separated REO
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>
                ${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>REE CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                ${(data.ree_campus_valuation_usd / 1e6).toFixed(2)}M
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                @ {data.ree_cap_rate_pct}% Capitalization Rate
              </div>
            </div>
          </div>

          <AuditTable title="IRA §45X, DPA Title III & NRC NORM Containment Audit" rows={data.ree_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: LEO Optical Space-Laser Relay & QKD Quantum Gateway Modeler
// =========================================================================
export function OrbitalQkdGatewayView({ leaseId, apiBase }: ModelerProps) {
  const [gatewayAcres, setGatewayAcres] = useState(28);
  const [groundRent, setGroundRent] = useState(31000);
  const [domesCount, setDomesCount] = useState(8);
  const [domeLease, setDomeLease] = useState(385000);
  const [qkdChannels, setQkdChannels] = useState(120);
  const [qkdMrc, setQkdMrc] = useState(2400);
  const [opticalPetabytes, setOpticalPetabytes] = useState(4800);
  const [petabyteTariff, setPetabyteTariff] = useState(420.0);
  const [aoReserve, setAoReserve] = useState(410000);
  const [laserEscrow, setLaserEscrow] = useState(260000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/orbital-qkd-gateway-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gateway_site_acres: gatewayAcres,
          ground_rent_per_acre_year_usd: groundRent,
          optical_domes_count: domesCount,
          dome_lease_annual_usd: domeLease,
          qkd_enterprise_channels: qkdChannels,
          qkd_channel_mrc_usd: qkdMrc,
          annual_optical_petabytes: opticalPetabytes,
          tariff_per_petabyte_usd: petabyteTariff,
          adaptive_optics_reserve_annual_usd: aoReserve,
          laser_clearinghouse_escrow_annual_usd: laserEscrow,
          qkd_cap_rate_pct: capRatePct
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
            🛰️ LEO Optical Space-Laser Relay &amp; Quantum Key Distribution (QKD) Gateway
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            High-altitude adaptive-optics laser telescope domes, ETSI GS QKD 014 quantum key relay channels, petabyte optical backhaul &amp; FAA laser clearinghouse escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{
            background: '#9333ea',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer'
          }}
        >
          {loading ? 'Recalculating...' : 'Re-Run QKD Gateway Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div>
          <label style={labelStyle}>Ridge Site Acres</label>
          <input type="number" style={inputStyle} value={gatewayAcres} onChange={(e) => setGatewayAcres(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Ridge Rent ($/Acre/Yr)</label>
          <input type="number" style={inputStyle} value={groundRent} onChange={(e) => setGroundRent(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Optical Laser Domes</label>
          <input type="number" style={inputStyle} value={domesCount} onChange={(e) => setDomesCount(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Dome Lease ($/Dome/Yr)</label>
          <input type="number" style={inputStyle} value={domeLease} onChange={(e) => setDomeLease(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>QKD Sovereign Channels</label>
          <input type="number" style={inputStyle} value={qkdChannels} onChange={(e) => setQkdChannels(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>QKD Channel MRC ($/Mo)</label>
          <input type="number" style={inputStyle} value={qkdMrc} onChange={(e) => setQkdMrc(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Optical Downlink (PB/Yr)</label>
          <input type="number" style={inputStyle} value={opticalPetabytes} onChange={(e) => setOpticalPetabytes(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Downlink Tariff ($/PB)</label>
          <input type="number" style={inputStyle} value={petabyteTariff} onChange={(e) => setPetabyteTariff(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Adaptive Optics Fund ($/Yr)</label>
          <input type="number" style={inputStyle} value={aoReserve} onChange={(e) => setAoReserve(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>FAA Laser Escrow ($/Yr)</label>
          <input type="number" style={inputStyle} value={laserEscrow} onChange={(e) => setLaserEscrow(Number(e.target.value))} />
        </div>
        <div>
          <label style={labelStyle}>Gateway Cap Rate (%)</label>
          <input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} />
        </div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                ${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Ridge: ${(data.annual_ridge_ground_rent_usd / 1e3).toFixed(0)}K · Domes: ${(data.annual_optical_domes_rent_usd / 1e6).toFixed(2)}M
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>QKD + OPTICAL LASER</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#9333ea', marginTop: '4px' }}>
                ${((data.annual_qkd_channels_revenue_usd + data.annual_optical_downlink_usd) / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {data.qkd_enterprise_channels} QKD Links · {data.annual_optical_petabytes.toLocaleString()} PB/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>
                ${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>QKD GATEWAY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                ${(data.qkd_gateway_valuation_usd / 1e6).toFixed(2)}M
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                @ {data.qkd_cap_rate_pct}% Capitalization Rate
              </div>
            </div>
          </div>

          <AuditTable title="ETSI GS QKD 014, FAA ANSI Z136.6 & Adaptive Optics Audit" rows={data.qkd_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
