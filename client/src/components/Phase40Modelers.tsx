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
                    {item.status}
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
// 1. Utility-Scale Gravity Energy Storage (GES) Tower & Shaft Campus Modeler
// =========================================================================
export function GravityEnergyStorageView({ leaseId, apiBase }: ModelerProps) {
  const [campusAcres, setCampusAcres] = useState(32);
  const [campusRent, setCampusRent] = useState(34000);
  const [capacityMw, setCapacityMw] = useState(250);
  const [tollingPerMwMo, setTollingPerMwMo] = useState(7800);
  const [annexSqft, setAnnexSqft] = useState(48000);
  const [annexRent, setAnnexRent] = useState(28.0);
  const [blackstartUsd, setBlackstartUsd] = useState(820000);
  const [hoistEscrow, setHoistEscrow] = useState(510000);
  const [seismicReserve, setSeismicReserve] = useState(390000);
  const [capRate, setCapRate] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/gravity-energy-storage-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tower_shaft_campus_acres: campusAcres,
          campus_rent_per_acre_year_usd: campusRent,
          storage_capacity_mw: capacityMw,
          tolling_per_mw_month_usd: tollingPerMwMo,
          block_fab_annex_sqft: annexSqft,
          annex_rent_per_sqft_year_usd: annexRent,
          blackstart_ramp_ancillary_annual_usd: blackstartUsd,
          asme_hoist_braking_escrow_annual_usd: hoistEscrow,
          seismic_foundation_reserve_annual_usd: seismicReserve,
          gravity_storage_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ⚡ Gravity Energy Storage (GES) Tower & Shaft Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Zero-degradation 35-year mechanical LDES tolling, circular composite mass-block annex, ASME B30 hoist escrow & seismic foundation reserves.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Gravity Storage'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Campus Ground (Acres)</label><input style={inputStyle} type="number" value={campusAcres} onChange={(e) => setCampusAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Campus Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={campusRent} onChange={(e) => setCampusRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Storage Capacity (MW)</label><input style={inputStyle} type="number" value={capacityMw} onChange={(e) => setCapacityMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tolling ($/MW-Mo)</label><input style={inputStyle} type="number" value={tollingPerMwMo} onChange={(e) => setTollingPerMwMo(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Block-Fab Annex (SqFt)</label><input style={inputStyle} type="number" value={annexSqft} onChange={(e) => setAnnexSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annex Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={annexRent} onChange={(e) => setAnnexRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Black-Start Ancillary ($)</label><input style={inputStyle} type="number" value={blackstartUsd} onChange={(e) => setBlackstartUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ASME Hoist Escrow ($)</label><input style={inputStyle} type="number" value={hoistEscrow} onChange={(e) => setHoistEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Seismic Reserve ($)</label><input style={inputStyle} type="number" value={seismicReserve} onChange={(e) => setSeismicReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Tolling: ${data.annual_gravity_capacity_tolling_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>HOIST & SEISMIC RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>ASME B30 Hoist + Geotechnical</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Annex: ${data.annual_block_fab_annex_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.gravity_storage_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.gravity_storage_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.gravity_storage_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Gravity Storage Mechanical & Geotechnical Compliance Audit" rows={data.gravity_storage_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 2. Green-Hydrogen Underground Salt-Cavern Storage & Pipeline Hub Modeler
// =========================================================================
export function HydrogenSaltCavernView({ leaseId, apiBase }: ModelerProps) {
  const [surfaceAcres, setSurfaceAcres] = useState(44);
  const [surfaceRent, setSurfaceRent] = useState(36000);
  const [workingTonnes, setWorkingTonnes] = useState(18000);
  const [storageRate, setStorageRate] = useState(420);
  const [wheelingTonnes, setWheelingTonnes] = useState(95000);
  const [wheelingFee, setWheelingFee] = useState(38);
  const [hubConcession, setHubConcession] = useState(980000);
  const [phmsaEscrow, setPhmsaEscrow] = useState(640000);
  const [compressorReserve, setCompressorReserve] = useState(460000);
  const [capRate, setCapRate] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/hydrogen-salt-cavern-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surface_plant_acres: surfaceAcres,
          plant_rent_per_acre_year_usd: surfaceRent,
          working_gas_h2_tonnes: workingTonnes,
          storage_rent_per_tonne_year_usd: storageRate,
          annual_wheeling_tonnes: wheelingTonnes,
          wheeling_fee_per_tonne_usd: wheelingFee,
          clean_h2_hub_concession_annual_usd: hubConcession,
          phmsa_api1170_cavern_escrow_annual_usd: phmsaEscrow,
          h2_metallurgy_compressor_reserve_annual_usd: compressorReserve,
          h2_cavern_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🔥 Green-Hydrogen Underground Salt-Cavern Storage & Pipeline Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Seasonal salt-dome H2 working-gas rent, bidirectional pipeline wheeling fees, 45V hub concessions & PHMSA 192 / API RP 1170 integrity escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate H2 Cavern'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Surface Plant (Acres)</label><input style={inputStyle} type="number" value={surfaceAcres} onChange={(e) => setSurfaceAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plant Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={surfaceRent} onChange={(e) => setSurfaceRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Working H2 (Tonnes)</label><input style={inputStyle} type="number" value={workingTonnes} onChange={(e) => setWorkingTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Storage Rent ($/Tonne/Yr)</label><input style={inputStyle} type="number" value={storageRate} onChange={(e) => setStorageRate(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Wheeling (Tonnes)</label><input style={inputStyle} type="number" value={wheelingTonnes} onChange={(e) => setWheelingTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wheeling Fee ($/Tonne)</label><input style={inputStyle} type="number" value={wheelingFee} onChange={(e) => setWheelingFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>45V Hub Concession ($/Yr)</label><input style={inputStyle} type="number" value={hubConcession} onChange={(e) => setHubConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>PHMSA 192 Escrow ($)</label><input style={inputStyle} type="number" value={phmsaEscrow} onChange={(e) => setPhmsaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Metallurgy Reserve ($)</label><input style={inputStyle} type="number" value={compressorReserve} onChange={(e) => setCompressorReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Cavern Rent: ${data.annual_cavern_storage_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>PHMSA & METALLURGY RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>API RP 1170 + Dry-Gas Compressors</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Wheeling: ${data.annual_pipeline_wheeling_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.h2_cavern_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.h2_cavern_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.h2_cavern_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Subsurface H2 Salt-Cavern & PHMSA Compliance Audit" rows={data.h2_cavern_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 3. Automated Diamond-Wafer & UWBG Thermal Substrate Fab Modeler
// =========================================================================
export function DiamondWaferFabView({ leaseId, apiBase }: ModelerProps) {
  const [cleanroomSqft, setCleanroomSqft] = useState(66000);
  const [cleanroomRent, setCleanroomRent] = useState(144.0);
  const [wafers, setWafers] = useState(145000);
  const [waferRoyalty, setWaferRoyalty] = useState(44.0);
  const [wingSqft, setWingSqft] = useState(24000);
  const [wingRent, setWingRent] = useState(112.0);
  const [gasChillerFee, setGasChillerFee] = useState(940000);
  const [nfpaEscrow, setNfpaEscrow] = useState(580000);
  const [magnetronReserve, setMagnetronReserve] = useState(440000);
  const [capRate, setCapRate] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/diamond-wafer-fab-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mpcvd_cleanroom_sqft: cleanroomSqft,
          cleanroom_rent_per_sqft_year_usd: cleanroomRent,
          annual_diamond_wafers: wafers,
          royalty_per_wafer_usd: waferRoyalty,
          plasma_laser_wing_sqft: wingSqft,
          wing_rent_per_sqft_year_usd: wingRent,
          gas_abatement_chiller_annual_usd: gasChillerFee,
          nfpa318_plasma_gas_escrow_annual_usd: nfpaEscrow,
          magnetron_metrology_reserve_annual_usd: magnetronReserve,
          diamond_fab_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            💎 Diamond-Wafer & Ultra-Wide-Bandgap (UWBG) Thermal Substrate Fab
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            ISO-5 MPCVD single-crystal diamond epitaxy cleanrooms, AI thermal-spreader wafer royalties, plasma-laser slicing wing & NFPA 318 gas abatement escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Diamond Fab'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>MPCVD Cleanroom (SqFt)</label><input style={inputStyle} type="number" value={cleanroomSqft} onChange={(e) => setCleanroomSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cleanroom Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={cleanroomRent} onChange={(e) => setCleanroomRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Wafers</label><input style={inputStyle} type="number" value={wafers} onChange={(e) => setWafers(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Wafer)</label><input style={inputStyle} type="number" value={waferRoyalty} onChange={(e) => setWaferRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Plasma/Laser Wing (SqFt)</label><input style={inputStyle} type="number" value={wingSqft} onChange={(e) => setWingSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wing Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={wingRent} onChange={(e) => setWingRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Abatement/Chiller ($/Yr)</label><input style={inputStyle} type="number" value={gasChillerFee} onChange={(e) => setGasChillerFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NFPA 318 Gas Escrow ($)</label><input style={inputStyle} type="number" value={nfpaEscrow} onChange={(e) => setNfpaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Magnetron Reserve ($)</label><input style={inputStyle} type="number" value={magnetronReserve} onChange={(e) => setMagnetronReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Wafer Royalties: ${data.annual_diamond_wafer_royalties_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>PLASMA & METROLOGY RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>NFPA 318 + Magnetron/CMP</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Cleanroom: ${data.annual_mpcvd_cleanroom_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.diamond_fab_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.diamond_fab_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.diamond_fab_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="MPCVD Diamond Epitaxy & NFPA 318 Compliance Audit" rows={data.diamond_fab_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 4. Autonomous Cargo Airship & Heavy-Lift Mooring Port Modeler
// =========================================================================
export function CargoAirshipPortView({ leaseId, apiBase }: ModelerProps) {
  const [apronAcres, setApronAcres] = useState(95);
  const [apronRent, setApronRent] = useState(28000);
  const [sorties, setSorties] = useState(3600);
  const [sortieFee, setSortieFee] = useState(1250);
  const [bays, setBays] = useState(6);
  const [bayRent, setBayRent] = useState(260000);
  const [intermodalUsd, setIntermodalUsd] = useState(820000);
  const [faaEscrow, setFaaEscrow] = useState(480000);
  const [mastReserve, setMastReserve] = useState(350000);
  const [capRate, setCapRate] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/cargo-airship-port-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mooring_apron_acres: apronAcres,
          apron_rent_per_acre_year_usd: apronRent,
          annual_cargo_sorties: sorties,
          fee_per_sortie_usd: sortieFee,
          servicing_bays: bays,
          rent_per_bay_year_usd: bayRent,
          intermodal_customs_telemetry_annual_usd: intermodalUsd,
          faa_airship_helium_escrow_annual_usd: faaEscrow,
          mooring_mast_hydraulic_reserve_annual_usd: mastReserve,
          airship_port_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ✈️ Autonomous Cargo Airship & Heavy-Lift Mooring Port
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Zero-runway heavy-lift airship mooring apron, cargo sortie fees, helium/H2 fuel-cell hangar bays & FAA lifting-gas containment escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Airship Port'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Mooring Apron (Acres)</label><input style={inputStyle} type="number" value={apronAcres} onChange={(e) => setApronAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Apron Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={apronRent} onChange={(e) => setApronRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Cargo Sorties</label><input style={inputStyle} type="number" value={sorties} onChange={(e) => setSorties(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Sortie Fee ($/Sortie)</label><input style={inputStyle} type="number" value={sortieFee} onChange={(e) => setSortieFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Servicing Bays</label><input style={inputStyle} type="number" value={bays} onChange={(e) => setBays(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Rent per Bay ($/Yr)</label><input style={inputStyle} type="number" value={bayRent} onChange={(e) => setBayRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Intermodal Customs ($/Yr)</label><input style={inputStyle} type="number" value={intermodalUsd} onChange={(e) => setIntermodalUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>FAA Helium Escrow ($)</label><input style={inputStyle} type="number" value={faaEscrow} onChange={(e) => setFaaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Mooring Mast Reserve ($)</label><input style={inputStyle} type="number" value={mastReserve} onChange={(e) => setMastReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Sortie Fees: ${data.annual_sortie_mooring_fees_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>AVIATION & MAST RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>FAA Helium + Hydraulic Mast</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Bays: ${data.annual_servicing_bay_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.airship_port_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.airship_port_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.airship_port_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="FAA Airship Airworthiness & Mooring Port Audit" rows={data.airship_port_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 5. Automated Inert-Anode Zero-Carbon Aluminum Smelter Campus Modeler
// =========================================================================
export function GreenAluminumSmelterView({ leaseId, apiBase }: ModelerProps) {
  const [potlineSqft, setPotlineSqft] = useState(340000);
  const [potlineRent, setPotlineRent] = useState(24.0);
  const [tonnes, setTonnes] = useState(240000);
  const [royalty, setRoyalty] = useState(24.5);
  const [aluminaUsd, setAluminaUsd] = useState(1280000);
  const [cbamO2Usd, setCbamO2Usd] = useState(960000);
  const [epaEscrow, setEpaEscrow] = useState(610000);
  const [potlineReserve, setPotlineReserve] = useState(490000);
  const [capRate, setCapRate] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/green-aluminum-smelter-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          potline_casthouse_sqft: potlineSqft,
          facility_rent_per_sqft_year_usd: potlineRent,
          annual_aluminum_tonnes: tonnes,
          royalty_per_tonne_aluminum_usd: royalty,
          alumina_silo_intake_concession_annual_usd: aluminaUsd,
          cbam_o2_offtake_concession_annual_usd: cbamO2Usd,
          epa_fluoride_rectifier_escrow_annual_usd: epaEscrow,
          inert_anode_potline_reserve_annual_usd: potlineReserve,
          green_aluminum_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ♻️ Inert-Anode Zero-Carbon Aluminum Smelter & Casthouse Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Oxygen-emitting inert-anode potlines, EU CBAM low-carbon aluminum tonnage royalties, alumina rail/port intake & EPA Subpart LL rectifier escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Aluminum Smelter'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Potline & Casthouse (SqFt)</label><input style={inputStyle} type="number" value={potlineSqft} onChange={(e) => setPotlineSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Facility Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={potlineRent} onChange={(e) => setPotlineRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Aluminum (Tonnes)</label><input style={inputStyle} type="number" value={tonnes} onChange={(e) => setTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Tonne)</label><input style={inputStyle} type="number" step="0.5" value={royalty} onChange={(e) => setRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Alumina Silo Intake ($/Yr)</label><input style={inputStyle} type="number" value={aluminaUsd} onChange={(e) => setAluminaUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CBAM & O2 Offtake ($/Yr)</label><input style={inputStyle} type="number" value={cbamO2Usd} onChange={(e) => setCbamO2Usd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>EPA Fluoride Escrow ($)</label><input style={inputStyle} type="number" value={epaEscrow} onChange={(e) => setEpaEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Potline Relining Reserve ($)</label><input style={inputStyle} type="number" value={potlineReserve} onChange={(e) => setPotlineReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Aluminum Royalty: ${data.annual_aluminum_tonnage_royalty_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>SCRUBBER & POTLINE RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>EPA Subpart LL + Inert-Anode Relining</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Potline Rent: ${data.annual_potline_casthouse_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.green_aluminum_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.green_aluminum_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.green_aluminum_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Inert-Anode Electrolysis & CBAM Compliance Audit" rows={data.green_aluminum_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
