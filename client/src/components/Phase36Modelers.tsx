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
// Feature 1: Utility-Scale SOFC Fuel Cell & Reversible H2 Microgrid Campus
// =========================================================================
export function SofcFuelCellCampusView({ leaseId, apiBase }: ModelerProps) {
  const [islandAcres, setIslandAcres] = useState(12);
  const [padRent, setPadRent] = useState(54000);
  const [sofcMw, setSofcMw] = useState(60);
  const [kwTariff, setKwTariff] = useState(18.5);
  const [chpFee, setChpFee] = useState(1280000);
  const [blendingFee, setBlendingFee] = useState(690000);
  const [stackReserve, setStackReserve] = useState(920000);
  const [nfpaEscrow, setNfpaEscrow] = useState(310000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/sofc-fuel-cell-campus-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          power_island_acres: islandAcres,
          pad_rent_per_acre_year_usd: padRent,
          sofc_capacity_mw: sofcMw,
          capacity_tariff_per_kw_month_usd: kwTariff,
          chp_thermal_concession_annual_usd: chpFee,
          fuel_blending_concession_annual_usd: blendingFee,
          sofc_stack_reserve_annual_usd: stackReserve,
          nfpa_853_escrow_annual_usd: nfpaEscrow,
          sofc_cap_rate_pct: capRatePct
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
            ⚡ Utility-Scale Solid-Oxide Fuel Cell (SOFC) &amp; CHP Microgrid Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Behind-the-meter non-combustion baseload SOFC availability tariffs, absorption-chiller CHP waste-heat recovery, ceramic stack reserves &amp; NFPA 853.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run SOFC Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Power Island Acres</label><input type="number" style={inputStyle} value={islandAcres} onChange={(e) => setIslandAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Pad Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={padRent} onChange={(e) => setPadRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>SOFC Capacity (MW)</label><input type="number" style={inputStyle} value={sofcMw} onChange={(e) => setSofcMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Availability ($/kW/Mo)</label><input type="number" step="0.5" style={inputStyle} value={kwTariff} onChange={(e) => setKwTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CHP Waste-Heat ($/Yr)</label><input type="number" style={inputStyle} value={chpFee} onChange={(e) => setChpFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>H2/Biogas Blending ($/Yr)</label><input type="number" style={inputStyle} value={blendingFee} onChange={(e) => setBlendingFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Stack Swap Reserve ($/Yr)</label><input type="number" style={inputStyle} value={stackReserve} onChange={(e) => setStackReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 853 Escrow ($/Yr)</label><input type="number" style={inputStyle} value={nfpaEscrow} onChange={(e) => setNfpaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>SOFC Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Pad: ${(data.annual_power_island_rent_usd / 1e3).toFixed(0)}K · CHP: ${(data.chp_thermal_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SOFC AVAILABILITY</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>${(data.annual_capacity_availability_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.sofc_capacity_mw} MW Behind-the-Meter Baseload</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SOFC CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.sofc_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.sofc_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="SOFC Baseload, NFPA 853 & CHP Waste-Heat Audit" rows={data.sofc_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Underground Thermal Aquifer Storage (UTES) District Network
// =========================================================================
export function UtesDistrictThermalView({ leaseId, apiBase }: ModelerProps) {
  const [plantSqft, setPlantSqft] = useState(38000);
  const [plantRent, setPlantRent] = useState(52.0);
  const [pipeMiles, setPipeMiles] = useState(22.0);
  const [rowTariff, setRowTariff] = useState(68000);
  const [thermalMwh, setThermalMwh] = useState(420000);
  const [mwhTariff, setMwhTariff] = useState(14.5);
  const [wasteHeatFee, setWasteHeatFee] = useState(780000);
  const [pipeReserve, setPipeReserve] = useState(490000);
  const [plumeEscrow, setPlumeEscrow] = useState(280000);
  const [capRatePct, setCapRatePct] = useState(5.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/utes-district-thermal-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thermal_plant_sqft: plantSqft,
          plant_rent_per_sqft_year_usd: plantRent,
          pipe_network_miles: pipeMiles,
          row_tariff_per_mile_year_usd: rowTariff,
          annual_thermal_mwh_delivered: thermalMwh,
          thermal_tariff_per_mwh_usd: mwhTariff,
          waste_heat_intake_concession_annual_usd: wasteHeatFee,
          pipe_heatpump_reserve_annual_usd: pipeReserve,
          thermal_plume_escrow_annual_usd: plumeEscrow,
          utes_cap_rate_pct: capRatePct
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
            🔥 Underground Thermal Aquifer Storage (UTES) 5G District Network
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Seasonal ATES/BTES subsurface thermal banking, 5th-gen ambient pipe ROW, data-center waste-heat absorption &amp; EN 253 leak surveillance.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#ea580c', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run UTES Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Thermal Plant (SqFt)</label><input type="number" style={inputStyle} value={plantSqft} onChange={(e) => setPlantSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plant Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={plantRent} onChange={(e) => setPlantRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Pipe Network (Miles)</label><input type="number" step="0.5" style={inputStyle} value={pipeMiles} onChange={(e) => setPipeMiles(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ROW Tariff ($/Mile/Yr)</label><input type="number" style={inputStyle} value={rowTariff} onChange={(e) => setRowTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Thermal MWh/Yr</label><input type="number" style={inputStyle} value={thermalMwh} onChange={(e) => setThermalMwh(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tariff ($/MWh-th)</label><input type="number" step="0.5" style={inputStyle} value={mwhTariff} onChange={(e) => setMwhTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Waste-Heat Intake ($/Yr)</label><input type="number" style={inputStyle} value={wasteHeatFee} onChange={(e) => setWasteHeatFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Pipe/HP Reserve ($/Yr)</label><input type="number" style={inputStyle} value={pipeReserve} onChange={(e) => setPipeReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plume Escrow ($/Yr)</label><input type="number" style={inputStyle} value={plumeEscrow} onChange={(e) => setPlumeEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>UTES Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Plant: ${(data.annual_thermal_plant_rent_usd / 1e6).toFixed(2)}M · ROW: ${(data.annual_pipe_network_row_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>THERMAL + WASTE HEAT</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#ea580c', marginTop: '4px' }}>${((data.annual_thermal_delivery_usd + data.waste_heat_intake_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_thermal_mwh_delivered.toLocaleString()} MWh-th Delivered</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>UTES DISTRICT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.utes_district_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.utes_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="5GDHC Ambient Loop, EN 253 & Aquifer Plume Audit" rows={data.utes_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Solid-State Battery (SSB) Dry-Electrode Gigafactory Campus
// =========================================================================
export function SolidStateBatteryFabView({ leaseId, apiBase }: ModelerProps) {
  const [dryroomSqft, setDryroomSqft] = useState(360000);
  const [dryroomRent, setDryroomRent] = useState(54.0);
  const [gwhProduced, setGwhProduced] = useState(18.0);
  const [gwhRoyalty, setGwhRoyalty] = useState(320000);
  const [formationSqft, setFormationSqft] = useState(110000);
  const [formationRent, setFormationRent] = useState(32.0);
  const [utilityFee, setUtilityFee] = useState(1450000);
  const [sulfideEscrow, setSulfideEscrow] = useState(890000);
  const [dryroomReserve, setDryroomReserve] = useState(640000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/solid-state-battery-fab-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dryroom_fab_sqft: dryroomSqft,
          dryroom_rent_per_sqft_year_usd: dryroomRent,
          annual_gwh_produced: gwhProduced,
          royalty_per_gwh_usd: gwhRoyalty,
          formation_wing_sqft: formationSqft,
          formation_rent_per_sqft_year_usd: formationRent,
          dryroom_utility_concession_annual_usd: utilityFee,
          sulfide_safety_escrow_annual_usd: sulfideEscrow,
          dryroom_hv_reserve_annual_usd: dryroomReserve,
          ssb_cap_rate_pct: capRatePct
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
            🏭 Automated Solid-State Battery (SSB) Dry-Electrode Gigafactory
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            -50°C dry-room manufacturing lease, GWh cell royalties, H2S sulfide scrubbers, NFPA 855 formation wing &amp; IRA §45X qualification.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#4f46e5', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run SSB Fab Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Dry-Room Fab (SqFt)</label><input type="number" style={inputStyle} value={dryroomSqft} onChange={(e) => setDryroomSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Dry-Room Rent ($/SqFt)</label><input type="number" style={inputStyle} value={dryroomRent} onChange={(e) => setDryroomRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Output (GWh)</label><input type="number" step="0.5" style={inputStyle} value={gwhProduced} onChange={(e) => setGwhProduced(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/GWh)</label><input type="number" style={inputStyle} value={gwhRoyalty} onChange={(e) => setGwhRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Formation Wing (SqFt)</label><input type="number" style={inputStyle} value={formationSqft} onChange={(e) => setFormationSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Formation Rent ($/SqFt)</label><input type="number" style={inputStyle} value={formationRent} onChange={(e) => setFormationRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Dry-Room Utility ($/Yr)</label><input type="number" style={inputStyle} value={utilityFee} onChange={(e) => setUtilityFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>H2S Sulfide Escrow ($/Yr)</label><input type="number" style={inputStyle} value={sulfideEscrow} onChange={(e) => setSulfideEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Desiccant/HV Reserve ($/Yr)</label><input type="number" style={inputStyle} value={dryroomReserve} onChange={(e) => setDryroomReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>SSB Fab Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Dry-Room: ${(data.annual_dryroom_rent_usd / 1e6).toFixed(2)}M · Formation: ${(data.annual_formation_wing_rent_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>GWH ROYALTIES + UTILITY</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#4f46e5', marginTop: '4px' }}>${((data.annual_gwh_output_royalty_usd + data.dryroom_utility_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_gwh_produced} GWh/yr Solid-State Cells</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e6).toFixed(2)}M/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>SSB GIGAFACTORY VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.ssb_gigafactory_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.ssb_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="-50°C Dry-Room, H2S Scrubber & IRA §45X Battery Audit" rows={data.ssb_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Wind-Assisted Short-Sea (Rotor Sail) Ro-Ro Port Terminal
// =========================================================================
export function WindAssistedRoroPortView({ leaseId, apiBase }: ModelerProps) {
  const [terminalAcres, setTerminalAcres] = useState(72);
  const [yardRent, setYardRent] = useState(38000);
  const [vesselCalls, setVesselCalls] = useState(680);
  const [linkspanFee, setLinkspanFee] = useState(4600);
  const [ceuVehicles, setCeuVehicles] = useState(460000);
  const [ceuWharfage, setCeuWharfage] = useState(9.5);
  const [bunkerEvFee, setBunkerEvFee] = useState(1180000);
  const [linkspanReserve, setLinkspanReserve] = useState(520000);
  const [evFireEscrow, setEvFireEscrow] = useState(360000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/wind-assisted-roro-port-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roro_terminal_acres: terminalAcres,
          yard_rent_per_acre_year_usd: yardRent,
          annual_roro_vessel_calls: vesselCalls,
          berth_linkspan_fee_per_call_usd: linkspanFee,
          annual_ceu_vehicles_handled: ceuVehicles,
          wharfage_per_ceu_usd: ceuWharfage,
          green_bunker_ev_concession_annual_usd: bunkerEvFee,
          linkspan_fender_reserve_annual_usd: linkspanReserve,
          ev_roro_fire_escrow_annual_usd: evFireEscrow,
          roro_cap_rate_pct: capRatePct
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
            🚢 Autonomous Wind-Assisted Short-Sea (Rotor Sail) Ro-Ro Port Terminal
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            45m air-draft rotor-sail berths, hydraulic linkspan fees, EV CEU wharfage, green methanol bunkering &amp; IMO EV fire-blanket escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run Ro-Ro Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Terminal Yard Acres</label><input type="number" style={inputStyle} value={terminalAcres} onChange={(e) => setTerminalAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Yard Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={yardRent} onChange={(e) => setYardRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ro-Ro Vessel Calls/Yr</label><input type="number" style={inputStyle} value={vesselCalls} onChange={(e) => setVesselCalls(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Linkspan Fee ($/Call)</label><input type="number" style={inputStyle} value={linkspanFee} onChange={(e) => setLinkspanFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual CEU Vehicles</label><input type="number" style={inputStyle} value={ceuVehicles} onChange={(e) => setCeuVehicles(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wharfage ($/CEU)</label><input type="number" step="0.5" style={inputStyle} value={ceuWharfage} onChange={(e) => setCeuWharfage(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Green Bunker/EV ($/Yr)</label><input type="number" style={inputStyle} value={bunkerEvFee} onChange={(e) => setBunkerEvFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Linkspan Reserve ($/Yr)</label><input type="number" style={inputStyle} value={linkspanReserve} onChange={(e) => setLinkspanReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>EV Fire Escrow ($/Yr)</label><input type="number" style={inputStyle} value={evFireEscrow} onChange={(e) => setEvFireEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Port Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Yard: ${(data.annual_yard_ground_rent_usd / 1e6).toFixed(2)}M · Bunker: ${(data.green_bunker_ev_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>LINKSPANS + CEU WHARFAGE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0369a1', marginTop: '4px' }}>${((data.annual_berth_linkspan_fees_usd + data.annual_ceu_wharfage_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_roro_vessel_calls} Calls · {(data.annual_ceu_vehicles_handled / 1e3).toFixed(0)}K CEUs</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RO-RO PORT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.roro_port_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.roro_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="Rotor-Sail Air Draft, IMO EV Safety & FuelEU Maritime Audit" rows={data.roro_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Automated Modular 3D-Printed Low-Carbon Concrete Plant
// =========================================================================
export function Modular3dConcretePlantView({ leaseId, apiBase }: ModelerProps) {
  const [plantSqft, setPlantSqft] = useState(210000);
  const [plantRent, setPlantRent] = useState(26.0);
  const [housingModules, setHousingModules] = useState(4800);
  const [moduleRoyalty, setModuleRoyalty] = useState(485.0);
  const [batchingFee, setBatchingFee] = useState(940000);
  const [stagingFee, setStagingFee] = useState(620000);
  const [gantryReserve, setGantryReserve] = useState(410000);
  const [oshaEscrow, setOshaEscrow] = useState(275000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/modular-3d-concrete-plant-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          print_plant_sqft: plantSqft,
          plant_rent_per_sqft_year_usd: plantRent,
          annual_housing_modules: housingModules,
          royalty_per_module_usd: moduleRoyalty,
          batching_yard_concession_annual_usd: batchingFee,
          staging_apron_concession_annual_usd: stagingFee,
          gantry_washout_reserve_annual_usd: gantryReserve,
          osha_icces_escrow_annual_usd: oshaEscrow,
          print_plant_cap_rate_pct: capRatePct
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
            🏭 Automated Modular 3D-Printed Low-Carbon Concrete Robotics Plant
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Large-format robotic concrete gantry hall, volumetric housing pod royalties, geopolymer batching yard &amp; ICC-ES AC509 / OSHA silica escrows.
          </p>
        </div>
        <button onClick={runModel} disabled={loading} style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
          {loading ? 'Recalculating...' : 'Re-Run 3D Print Plant'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Print Plant (SqFt)</label><input type="number" style={inputStyle} value={plantSqft} onChange={(e) => setPlantSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plant Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={plantRent} onChange={(e) => setPlantRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Housing Modules/Yr</label><input type="number" style={inputStyle} value={housingModules} onChange={(e) => setHousingModules(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Module)</label><input type="number" style={inputStyle} value={moduleRoyalty} onChange={(e) => setModuleRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Batching Yard ($/Yr)</label><input type="number" style={inputStyle} value={batchingFee} onChange={(e) => setBatchingFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Staging Apron ($/Yr)</label><input type="number" style={inputStyle} value={stagingFee} onChange={(e) => setStagingFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Gantry Reserve ($/Yr)</label><input type="number" style={inputStyle} value={gantryReserve} onChange={(e) => setGantryReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>OSHA/ICC-ES Escrow ($/Yr)</label><input type="number" style={inputStyle} value={oshaEscrow} onChange={(e) => setOshaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plant Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Plant: ${(data.annual_print_plant_rent_usd / 1e6).toFixed(2)}M · Apron: ${(data.staging_apron_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>MODULES + BATCHING</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#475569', marginTop: '4px' }}>${((data.annual_module_throughput_royalty_usd + data.batching_yard_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_housing_modules.toLocaleString()} Volumetric Pods/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>3D PLANT VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.print_plant_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.print_plant_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="ICC-ES AC509, OSHA Silica & Gantry Washout Audit" rows={data.print_plant_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
