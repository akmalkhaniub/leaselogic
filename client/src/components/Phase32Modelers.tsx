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
// Feature 1: Industrial Thermal Energy Storage (TES) Carnot Brick & Steam
// =========================================================================
export function ThermalBrickSteamView({ leaseId, apiBase }: ModelerProps) {
  const [padAcres, setPadAcres] = useState(18);
  const [padRent, setPadRent] = useState(44000);
  const [storageMwhTh, setStorageMwhTh] = useState(1200);
  const [capacityTariff, setCapacityTariff] = useState(2850);
  const [steamMmbtu, setSteamMmbtu] = useState(1850000);
  const [steamRoyalty, setSteamRoyalty] = useState(1.45);
  const [arbitragePool, setArbitragePool] = useState(3200000);
  const [arbitrageSharePct, setArbitrageSharePct] = useState(12.5);
  const [brickReserve, setBrickReserve] = useState(390000);
  const [steamEscrow, setSteamEscrow] = useState(240000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/thermal-brick-steam-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tes_pad_acres: padAcres,
          pad_rent_per_acre_year_usd: padRent,
          thermal_storage_mwh_th: storageMwhTh,
          capacity_tariff_per_mwh_th_year_usd: capacityTariff,
          annual_steam_delivered_mmbtu: steamMmbtu,
          steam_royalty_per_mmbtu_usd: steamRoyalty,
          curtailment_arbitrage_pool_usd: arbitragePool,
          landlord_arbitrage_share_pct: arbitrageSharePct,
          refractory_brick_reserve_annual_usd: brickReserve,
          asme_steam_header_escrow_annual_usd: steamEscrow,
          tes_cap_rate_pct: capRatePct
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
            🌡️ Industrial Thermal Energy Storage (TES) Carnot Brick &amp; Process Steam Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            1,500°C refractory brick thermal batteries, 600 psi zero-carbon process steam royalties, renewable curtailment arbitrage &amp; ASME Section I escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
        >
          {loading ? 'Recalculating...' : 'Re-Run Thermal TES Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>TES Pad Acres</label><input type="number" style={inputStyle} value={padAcres} onChange={(e) => setPadAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Pad Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={padRent} onChange={(e) => setPadRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Storage (MWh-th)</label><input type="number" style={inputStyle} value={storageMwhTh} onChange={(e) => setStorageMwhTh(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Capacity Tariff ($/MWh-th)</label><input type="number" style={inputStyle} value={capacityTariff} onChange={(e) => setCapacityTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Steam Delivered (MMBtu/Yr)</label><input type="number" style={inputStyle} value={steamMmbtu} onChange={(e) => setSteamMmbtu(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Steam Royalty ($/MMBtu)</label><input type="number" step="0.05" style={inputStyle} value={steamRoyalty} onChange={(e) => setSteamRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Arbitrage Pool ($/Yr)</label><input type="number" style={inputStyle} value={arbitragePool} onChange={(e) => setArbitragePool(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Landlord Share (%)</label><input type="number" step="0.5" style={inputStyle} value={arbitrageSharePct} onChange={(e) => setArbitrageSharePct(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Brick Reserve ($/Yr)</label><input type="number" style={inputStyle} value={brickReserve} onChange={(e) => setBrickReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ASME Steam Escrow ($/Yr)</label><input type="number" style={inputStyle} value={steamEscrow} onChange={(e) => setSteamEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>TES Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Pad: ${(data.annual_pad_ground_rent_usd / 1e3).toFixed(0)}K · Arbitrage: ${(data.annual_arbitrage_share_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>STORAGE + STEAM OFFTAKE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#dc2626', marginTop: '4px' }}>${((data.annual_storage_capacity_tariff_usd + data.annual_steam_offtake_royalty_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.thermal_storage_mwh_th.toLocaleString()} MWh-th Brick Array</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>THERMAL CAMPUS VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.tes_campus_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.tes_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="UL 9540, ASME Section I & IRA §48E Thermal Battery Audit" rows={data.tes_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 2: Biochar Carbon Removal (CDR) Pyrolysis & Sequestration Hub
// =========================================================================
export function BiocharCdrHubView({ leaseId, apiBase }: ModelerProps) {
  const [hubAcres, setHubAcres] = useState(42);
  const [siteRent, setSiteRent] = useState(24000);
  const [corcTonnes, setCorcTonnes] = useState(85000);
  const [corcRoyalty, setCorcRoyalty] = useState(18.5);
  const [biocharMt, setBiocharMt] = useState(34000);
  const [handlingFee, setHandlingFee] = useState(28.0);
  const [syngasConcession, setSyngasConcession] = useState(640000);
  const [kilnEscrow, setKilnEscrow] = useState(290000);
  const [mrvReserve, setMrvReserve] = useState(195000);
  const [capRatePct, setCapRatePct] = useState(6.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/biochar-cdr-hub-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hub_site_acres: hubAcres,
          site_rent_per_acre_year_usd: siteRent,
          annual_corc_tonnes_co2: corcTonnes,
          corc_royalty_per_tonne_usd: corcRoyalty,
          annual_biochar_metric_tons: biocharMt,
          biochar_handling_fee_per_mt_usd: handlingFee,
          syngas_cogen_concession_annual_usd: syngasConcession,
          kiln_emissions_escrow_annual_usd: kilnEscrow,
          mrv_fire_reserve_annual_usd: mrvReserve,
          biochar_cap_rate_pct: capRatePct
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
            🌿 Biochar Carbon Removal (CDR) Pyrolysis Kiln &amp; Sequestration Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            1,000-year Puro.earth/Isometric CORC royalties, bulk biochar aggregate handling, syngas ORC co-gen &amp; EBC PAH emissions escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{ background: '#15803d', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
        >
          {loading ? 'Recalculating...' : 'Re-Run Biochar CDR Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Hub Site Acres</label><input type="number" style={inputStyle} value={hubAcres} onChange={(e) => setHubAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ground Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CORC Removals (tCO2/Yr)</label><input type="number" style={inputStyle} value={corcTonnes} onChange={(e) => setCorcTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>CORC Royalty ($/tCO2)</label><input type="number" step="0.5" style={inputStyle} value={corcRoyalty} onChange={(e) => setCorcRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biochar Output (MT/Yr)</label><input type="number" style={inputStyle} value={biocharMt} onChange={(e) => setBiocharMt(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Handling Fee ($/MT)</label><input type="number" style={inputStyle} value={handlingFee} onChange={(e) => setHandlingFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Syngas Co-Gen ($/Yr)</label><input type="number" style={inputStyle} value={syngasConcession} onChange={(e) => setSyngasConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Kiln PAH Escrow ($/Yr)</label><input type="number" style={inputStyle} value={kilnEscrow} onChange={(e) => setKilnEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>MRV &amp; Fire Reserve ($/Yr)</label><input type="number" style={inputStyle} value={mrvReserve} onChange={(e) => setMrvReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hub Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Ground: ${(data.annual_hub_ground_rent_usd / 1e6).toFixed(2)}M · Syngas: ${(data.syngas_cogen_concession_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CORC CDR + BIOCHAR</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${((data.annual_corc_royalty_usd + data.annual_biochar_handling_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.annual_corc_tonnes_co2.toLocaleString()} tCO2 Durable CDR/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BIOCHAR HUB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.biochar_hub_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.biochar_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="Puro.earth / Isometric CORC, EBC & NFPA 664 Pyrolysis Audit" rows={data.biochar_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 3: Electric Regional Aviation (eSTOL) Micro-Airport & MCS Hub
// =========================================================================
export function ElectricAviationHubView({ leaseId, apiBase }: ModelerProps) {
  const [parcelAcres, setParcelAcres] = useState(48);
  const [parcelRent, setParcelRent] = useState(36000);
  const [mcsBays, setMcsBays] = useState(16);
  const [bayLicense, setBayLicense] = useState(145000);
  const [departures, setDepartures] = useState(28000);
  const [departureFee, setDepartureFee] = useState(135.0);
  const [terminalConcession, setTerminalConcession] = useState(1240000);
  const [arffEscrow, setArffEscrow] = useState(430000);
  const [bessReserve, setBessReserve] = useState(310000);
  const [capRatePct, setCapRatePct] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/electric-aviation-hub-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          airport_parcel_acres: parcelAcres,
          parcel_rent_per_acre_year_usd: parcelRent,
          mcs_apron_bays_count: mcsBays,
          annual_bay_license_usd: bayLicense,
          annual_electric_departures: departures,
          landing_charge_fee_per_departure_usd: departureFee,
          terminal_concession_annual_usd: terminalConcession,
          arff_lithium_escrow_annual_usd: arffEscrow,
          apron_bess_reserve_annual_usd: bessReserve,
          aviation_hub_cap_rate_pct: capRatePct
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
            ✈️ Electric Regional Aviation (eSTOL) Micro-Airport &amp; Megawatt Apron Hub
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            1.5 MW SAE AS6968 aircraft charging bays, zero-emission regional departure fees, commuter terminal concessions &amp; FAA Part 139 ARFF lithium escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
        >
          {loading ? 'Recalculating...' : 'Re-Run eSTOL Hub Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Airport Parcel Acres</label><input type="number" style={inputStyle} value={parcelAcres} onChange={(e) => setParcelAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Parcel Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={parcelRent} onChange={(e) => setParcelRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>1.5 MW MCS Apron Bays</label><input type="number" style={inputStyle} value={mcsBays} onChange={(e) => setMcsBays(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Bay License ($/Bay/Yr)</label><input type="number" style={inputStyle} value={bayLicense} onChange={(e) => setBayLicense(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Departures</label><input type="number" style={inputStyle} value={departures} onChange={(e) => setDepartures(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Landing+Charge ($/Dep)</label><input type="number" style={inputStyle} value={departureFee} onChange={(e) => setDepartureFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Terminal Concession ($/Yr)</label><input type="number" style={inputStyle} value={terminalConcession} onChange={(e) => setTerminalConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ARFF Lithium Escrow ($/Yr)</label><input type="number" style={inputStyle} value={arffEscrow} onChange={(e) => setArffEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Apron BESS Reserve ($/Yr)</label><input type="number" style={inputStyle} value={bessReserve} onChange={(e) => setBessReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hub Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Parcel: ${(data.annual_parcel_ground_rent_usd / 1e6).toFixed(2)}M · Terminal: ${(data.terminal_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>MCS BAYS + DEPARTURES</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>${((data.annual_mcs_bay_licenses_usd + data.annual_departure_fees_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.mcs_apron_bays_count} MCS Bays · {data.annual_electric_departures.toLocaleString()} Flights/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>AVIATION HUB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.aviation_hub_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.aviation_hub_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="FAA Part 139, SAE AS6968 MCS & ARFF Lithium Safety Audit" rows={data.aviation_hub_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 4: Automated AI Drug-Discovery Cloud Lab & Robotics Foundry
// =========================================================================
export function AiCloudLabFoundryView({ leaseId, apiBase }: ModelerProps) {
  const [labSqft, setLabSqft] = useState(72000);
  const [labRent, setLabRent] = useState(112.0);
  const [assayRuns, setAssayRuns] = useState(4500000);
  const [royaltyPerRun, setRoyaltyPerRun] = useState(0.65);
  const [analyticalCore, setAnalyticalCore] = useState(1650000);
  const [aiClosetFee, setAiClosetFee] = useState(780000);
  const [calibrationReserve, setCalibrationReserve] = useState(590000);
  const [biosecurityEscrow, setBiosecurityEscrow] = useState(340000);
  const [capRatePct, setCapRatePct] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/ai-cloud-lab-foundry-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cloud_lab_sqft: labSqft,
          lab_rent_per_sqft_year_usd: labRent,
          annual_assay_runs_count: assayRuns,
          royalty_per_assay_run_usd: royaltyPerRun,
          analytical_core_concession_annual_usd: analyticalCore,
          ai_telemetry_closet_annual_usd: aiClosetFee,
          robotics_calibration_reserve_annual_usd: calibrationReserve,
          biosecurity_waste_escrow_annual_usd: biosecurityEscrow,
          cloud_lab_cap_rate_pct: capRatePct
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
            🔬 Automated AI Drug-Discovery Cloud Lab &amp; Wet-Lab Robotics Foundry
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Lights-out API-driven robotic synthesis, per-assay HTS royalties, shared NMR/LC-MS analytical core &amp; NIH/DEA biosecurity screening escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
        >
          {loading ? 'Recalculating...' : 'Re-Run Cloud Lab Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Cloud Lab (SqFt)</label><input type="number" style={inputStyle} value={labSqft} onChange={(e) => setLabSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Lab Rent ($/SqFt/Yr)</label><input type="number" style={inputStyle} value={labRent} onChange={(e) => setLabRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Assay Runs</label><input type="number" style={inputStyle} value={assayRuns} onChange={(e) => setAssayRuns(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Assay Run)</label><input type="number" step="0.05" style={inputStyle} value={royaltyPerRun} onChange={(e) => setRoyaltyPerRun(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NMR/MS Core Fee ($/Yr)</label><input type="number" style={inputStyle} value={analyticalCore} onChange={(e) => setAnalyticalCore(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>AI Telemetry Closet ($/Yr)</label><input type="number" style={inputStyle} value={aiClosetFee} onChange={(e) => setAiClosetFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Robotics Reserve ($/Yr)</label><input type="number" style={inputStyle} value={calibrationReserve} onChange={(e) => setCalibrationReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biosecurity Escrow ($/Yr)</label><input type="number" style={inputStyle} value={biosecurityEscrow} onChange={(e) => setBiosecurityEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Foundry Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Lab: ${(data.annual_cloud_lab_rent_usd / 1e6).toFixed(2)}M · GPU Closet: ${(data.ai_telemetry_closet_annual_usd / 1e3).toFixed(0)}K</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>ASSAY ROYALTIES + CORE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>${((data.annual_assay_throughput_royalty_usd + data.analytical_core_concession_annual_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{(data.annual_assay_runs_count / 1e6).toFixed(2)}M Automated Runs/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>CLOUD LAB VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.cloud_lab_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.cloud_lab_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="BSL-2 Robotics, NIH Biosecurity & Closed-Loop AI Lab Audit" rows={data.cloud_lab_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// Feature 5: Municipal Aquifer Storage & Recovery (ASR) Water Bank
// =========================================================================
export function AquiferWaterBankView({ leaseId, apiBase }: ModelerProps) {
  const [wellfieldAcres, setWellfieldAcres] = useState(64);
  const [siteRent, setSiteRent] = useState(27000);
  const [bankedAf, setBankedAf] = useState(90000);
  const [storageFeeAf, setStorageFeeAf] = useState(48.0);
  const [recoveryAf, setRecoveryAf] = useState(24000);
  const [recoveryTariff, setRecoveryTariff] = useState(165.0);
  const [purificationFee, setPurificationFee] = useState(1120000);
  const [uicEscrow, setUicEscrow] = useState(510000);
  const [roReserve, setRoReserve] = useState(420000);
  const [capRatePct, setCapRatePct] = useState(5.5);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/aquifer-water-bank-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wellfield_site_acres: wellfieldAcres,
          site_rent_per_acre_year_usd: siteRent,
          banked_storage_acre_feet: bankedAf,
          storage_fee_per_af_year_usd: storageFeeAf,
          annual_recovery_acre_feet: recoveryAf,
          recovery_tariff_per_af_usd: recoveryTariff,
          purification_concession_annual_usd: purificationFee,
          uic_water_quality_escrow_annual_usd: uicEscrow,
          ro_pump_reserve_annual_usd: roReserve,
          water_bank_cap_rate_pct: capRatePct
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
            💧 Municipal Aquifer Storage &amp; Recovery (ASR) &amp; Purified Water Bank
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
            Zero-evaporation confined aquifer storage tariffs, drought-firm semiconductor/municipal recovery delivery, RO/UV-AOP purification &amp; EPA UIC Class V escrows.
          </p>
        </div>
        <button
          onClick={runModel}
          disabled={loading}
          style={{ background: '#0e7490', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 16px', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
        >
          {loading ? 'Recalculating...' : 'Re-Run Water Bank Model'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Wellfield Acres</label><input type="number" style={inputStyle} value={wellfieldAcres} onChange={(e) => setWellfieldAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Ground Rent ($/Acre/Yr)</label><input type="number" style={inputStyle} value={siteRent} onChange={(e) => setSiteRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Banked Storage (AF)</label><input type="number" style={inputStyle} value={bankedAf} onChange={(e) => setBankedAf(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Storage Fee ($/AF/Yr)</label><input type="number" style={inputStyle} value={storageFeeAf} onChange={(e) => setStorageFeeAf(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Recovery (AF)</label><input type="number" style={inputStyle} value={recoveryAf} onChange={(e) => setRecoveryAf(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Recovery Tariff ($/AF)</label><input type="number" style={inputStyle} value={recoveryTariff} onChange={(e) => setRecoveryTariff(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>RO/UV-AOP Fee ($/Yr)</label><input type="number" style={inputStyle} value={purificationFee} onChange={(e) => setPurificationFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>UIC Quality Escrow ($/Yr)</label><input type="number" style={inputStyle} value={uicEscrow} onChange={(e) => setUicEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>RO/Pump Reserve ($/Yr)</label><input type="number" style={inputStyle} value={roReserve} onChange={(e) => setRoReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Water Bank Cap Rate (%)</label><input type="number" step="0.25" style={inputStyle} value={capRatePct} onChange={(e) => setCapRatePct(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL GROSS REVENUE</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>${(data.total_landlord_gross_revenue_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Ground: ${(data.annual_wellfield_ground_rent_usd / 1e6).toFixed(2)}M · FAT: ${(data.purification_concession_annual_usd / 1e6).toFixed(2)}M</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>BANK STORAGE + RECOVERY</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0e7490', marginTop: '4px' }}>${((data.annual_banked_storage_tariff_usd + data.annual_recovery_delivery_usd) / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>{data.banked_storage_acre_feet.toLocaleString()} AF Banked · {data.annual_recovery_acre_feet.toLocaleString()} AF/Yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>${(data.net_operating_income_usd / 1e6).toFixed(2)}M/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>Reserves: ${(data.total_operating_reserves_annual_usd / 1e3).toFixed(0)}K/yr</div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>WATER BANK VALUATION</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>${(data.water_bank_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>@ {data.water_bank_cap_rate_pct}% Capitalization Rate</div>
            </div>
          </div>
          <AuditTable title="EPA UIC Class V, SDWA PFAS & FAT Potable Reuse Audit" rows={data.water_bank_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
